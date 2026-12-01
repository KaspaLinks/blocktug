// Engine tests for the KasGames gift lane covenant (covenant/gift_lane_v1.sil, ADR 0040).
//
// Usage: copy this file plus `gift_lane_v1.sil` into `silverscript-lang/tests/` of the
// pinned kaspanet/silverscript checkout (3ed9733, v1.0.0), then:
//
//   cargo test -p silverscript-lang --test gift_lane_v1_tests
//
// The tests run the real TxScriptEngine with covenants enabled, modelled on Kaspa Links'
// escrow tests. Every path runs once valid and several times manipulated. Outputs are
// changed before signing, so the signature stays valid and the script's own checks are
// what rejects the spend.
//
// GIFT_REPORT_SIZES=1 prints script sizes, GIFT_PRINT_TEMPLATE=1 prints the template
// (prefix and suffix around the 32-byte params hash) for app/src/gift/giftLaneArtifact.ts.

mod common;

use common::{bytecode, compile_contract, compiled_template_parts_and_hash, encode_entry_sig_script};
use kaspa_consensus_core::hashing::sighash::{SigHashReusedValuesUnsync, calc_schnorr_signature_hash};
use kaspa_consensus_core::hashing::sighash_type::SIG_HASH_ALL;
use kaspa_consensus_core::mass::{ComputeBudget, Gram};
use kaspa_consensus_core::tx::{
    MutableTransaction, PopulatedTransaction, ScriptPublicKey, Transaction, TransactionId,
    TransactionInput, TransactionOutpoint, TransactionOutput, UtxoEntry, VerifiableTransaction,
};
use kaspa_txscript::caches::Cache;
use kaspa_txscript::covenants::CovenantsContext;
use kaspa_txscript::{
    EngineCtx, EngineFlags, TxScriptEngine, pay_to_script_hash_script,
    pay_to_script_hash_signature_script_with_flags,
};
use kaspa_txscript_errors::TxScriptError;
use secp256k1::{Keypair, Secp256k1, SecretKey};
use sha2::{Digest, Sha256};
use silverscript_abi::ArtifactValue;
use silverscript_lang::compiler::CompileOptions;

const SOURCE: &str = include_str!("gift_lane_v1.sil");

/// One lane of a 10 KAS gift split into 9 lanes.
const LANE: u64 = 110_000_000;
const FLOOR: u64 = 97_000_000;
const MAX_PULL_FEE: u64 = 400_000;
const MAX_RETURN_FEE: u64 = 400_000;
const DEADLINE: u64 = 200_000_000;
const COMPUTE_BUDGET: u16 = 2_000;

fn compute_budget() -> u16 {
    std::env::var("GIFT_COMPUTE_BUDGET").ok().and_then(|v| v.parse().ok()).unwrap_or(COMPUTE_BUDGET)
}

fn hex_encode(bytes: &[u8]) -> String { bytes.iter().map(|b| format!("{b:02x}")).collect() }

fn digest32(data: &[u8]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(data);
    hasher.finalize().into()
}

/// 8 bytes little-endian with a free sign bit, so `OpBin2Num` reads a non-negative number.
fn u64le(value: u64) -> [u8; 8] {
    assert!(value < 1 << 55, "value must fit with a free sign bit");
    value.to_le_bytes()
}

fn fixed_keypair(seed: u8) -> Keypair {
    let secp = Secp256k1::new();
    let secret = SecretKey::from_slice(&[seed; 32]).expect("valid secret key");
    Keypair::from_secret_key(&secp, &secret)
}

/// A payout target (stands in for a P2PK or P2SH address).
fn payout_spk(tag: u8) -> ScriptPublicKey {
    ScriptPublicKey::new(0, vec![0x51, 0x60 + tag].into())
}

/// The script public key as the script sees it: 2-byte version, then the script.
fn serialized_spk(spk: &ScriptPublicKey) -> Vec<u8> {
    let mut out = vec![0u8, 0u8];
    out.extend_from_slice(spk.script().as_ref());
    out
}

struct Params {
    player_pk: [u8; 32],
    floor: u64,
    sender: ScriptPublicKey,
}

fn params_preimage(p: &Params) -> Vec<u8> {
    let mut preimage = Vec::new();
    preimage.extend_from_slice(&p.player_pk);
    preimage.extend_from_slice(&u64le(p.floor));
    preimage.extend_from_slice(&u64le(MAX_PULL_FEE));
    preimage.extend_from_slice(&u64le(MAX_RETURN_FEE));
    preimage.extend_from_slice(&u64le(DEADLINE));
    preimage.extend_from_slice(&digest32(&serialized_spk(&p.sender)));
    preimage
}

fn compile_lane(params_hash: [u8; 32]) -> silverscript_abi::SilAbiArtifact {
    compile_contract(SOURCE, &[ArtifactValue::Bytes(params_hash.to_vec())], CompileOptions::default())
        .expect("gift_lane_v1.sil compiles")
}

fn param_args(p: &Params) -> Vec<ArtifactValue> {
    vec![
        ArtifactValue::Bytes(p.player_pk.to_vec()),
        ArtifactValue::Bytes(u64le(p.floor).to_vec()),
        ArtifactValue::Bytes(u64le(MAX_PULL_FEE).to_vec()),
        ArtifactValue::Bytes(u64le(MAX_RETURN_FEE).to_vec()),
        ArtifactValue::Bytes(u64le(DEADLINE).to_vec()),
        ArtifactValue::Bytes(digest32(&serialized_spk(&p.sender)).to_vec()),
    ]
}

#[derive(Clone, Copy, PartialEq, Debug)]
enum Mutation {
    None,
    /// Signed by a key other than the gift's player key.
    WrongSigner,
    /// The pull sends the coin to another script.
    PullElsewhere,
    /// The pull takes one sompi more than the allowed fee.
    PullFeeTooHigh,
    /// The pull leaves less than the floor in the lane.
    PullBelowFloor,
    /// A second output next to the allowed one.
    ExtraOutput,
    /// A second input in the same transaction.
    ExtraInput,
    /// The return goes to another address.
    ReturnElsewhere,
    /// The return goes to another address that the witness claims is the sender.
    ForgedSender,
    /// The return keeps more than the allowed fee.
    ReturnFeeTooHigh,
    /// The keyless return before the deadline.
    TooEarly,
    /// Witness parameters that do not match the funded lane.
    ForgedParams,
}

fn run(mode: &str, mutation: Mutation) -> Result<(), TxScriptError> {
    run_with_report(mode, mutation, false)
}

fn run_with_report(mode: &str, mutation: Mutation, report: bool) -> Result<(), TxScriptError> {
    let player = fixed_keypair(0x21);
    let impostor = fixed_keypair(0x33);
    let params = Params { player_pk: player.x_only_public_key().0.serialize(), floor: FLOOR, sender: payout_spk(1) };
    let params_hash = digest32(&params_preimage(&params));
    let artifact = compile_lane(params_hash);
    let redeem_script = bytecode(&artifact);
    let lane_spk = pay_to_script_hash_script(&redeem_script);

    // The input value: a fresh lane, or one that is already close to its floor.
    let input_value = if mutation == Mutation::PullBelowFloor { FLOOR + 100 } else { LANE };

    let mut outputs = match mode {
        "pull" => {
            let value = match mutation {
                Mutation::PullFeeTooHigh => input_value - MAX_PULL_FEE - 1,
                Mutation::PullBelowFloor => FLOOR - 1,
                _ => input_value - 200_000,
            };
            let target = if mutation == Mutation::PullElsewhere { payout_spk(2) } else { lane_spk.clone() };
            vec![TransactionOutput { value, script_public_key: target, covenant: None }]
        }
        "giveBack" | "expire" => {
            let value = if mutation == Mutation::ReturnFeeTooHigh { input_value - MAX_RETURN_FEE - 1 } else { input_value - 200_000 };
            let target = match mutation {
                Mutation::ReturnElsewhere | Mutation::ForgedSender => payout_spk(2),
                _ => params.sender.clone(),
            };
            vec![TransactionOutput { value, script_public_key: target, covenant: None }]
        }
        other => panic!("unknown mode {other}"),
    };
    if mutation == Mutation::ExtraOutput {
        outputs[0].value -= 1_000;
        outputs.push(TransactionOutput { value: 1_000, script_public_key: payout_spk(3), covenant: None });
    }

    let lock_time: u64 = match (mode, mutation) {
        ("expire", Mutation::TooEarly) => DEADLINE - 1,
        ("expire", _) => DEADLINE,
        _ => 0,
    };

    let mut inputs = vec![TransactionInput::new_with_compute_budget(
        TransactionOutpoint { transaction_id: TransactionId::from_bytes([7u8; 32]), index: 0 },
        vec![],
        0,
        compute_budget(),
    )];
    let mut entries = vec![UtxoEntry::new(input_value, lane_spk.clone(), 0, false, None)];
    if mutation == Mutation::ExtraInput {
        inputs.push(TransactionInput::new_with_compute_budget(
            TransactionOutpoint { transaction_id: TransactionId::from_bytes([8u8; 32]), index: 0 },
            vec![],
            0,
            COMPUTE_BUDGET,
        ));
        entries.push(UtxoEntry::new(50_000_000, payout_spk(4), 0, false, None));
        outputs[0].value += 50_000_000;
    }
    let tx = Transaction::new(1, inputs, outputs, lock_time, Default::default(), 0, vec![]);
    let mut tx = MutableTransaction::with_entries(tx, entries.clone());

    let reused = SigHashReusedValuesUnsync::new();
    let sig_hash = calc_schnorr_signature_hash(&tx.as_verifiable(), 0, SIG_HASH_ALL, &reused);
    let message = secp256k1::Message::from_digest_slice(sig_hash.as_bytes().as_slice()).expect("32 bytes");
    let signer = if mutation == Mutation::WrongSigner { &impostor } else { &player };
    let mut signature = signer.sign_schnorr(message).as_ref().to_vec();
    signature.push(SIG_HASH_ALL.to_u8());

    let mut witness_params = Params { player_pk: params.player_pk, floor: params.floor, sender: params.sender.clone() };
    if mutation == Mutation::ForgedParams {
        witness_params.floor = 1;
    }
    if mutation == Mutation::ForgedSender {
        witness_params.sender = payout_spk(2);
    }
    let mut witness: Vec<ArtifactValue> = Vec::new();
    if mode != "expire" {
        witness.push(ArtifactValue::Bytes(signature));
    }
    witness.extend(param_args(&witness_params));
    if mode != "pull" {
        witness.push(ArtifactValue::Bytes(serialized_spk(&witness_params.sender)));
    }

    // Consensus prices a signature check at mass_per_sig_op = 1000 grams (10 compute budget units).
    let flags = EngineFlags { covenants_enabled: true, sigop_script_units: Gram(1000).into() };
    let inner = encode_entry_sig_script(&artifact, mode, &witness).expect("witness encodes");
    let redeem_len = redeem_script.len();
    let inner_len = inner.len();
    tx.tx.inputs[0].signature_script =
        pay_to_script_hash_signature_script_with_flags(redeem_script, inner, flags).expect("p2sh sigscript builds");
    if report {
        println!(
            "{mode}: redeem {redeem_len} B, witness {inner_len} B, signature script {} B, budget {}",
            tx.tx.inputs[0].signature_script.len(),
            compute_budget()
        );
    }

    let sig_cache = Cache::new(10_000);
    let populated = PopulatedTransaction::new(&tx.tx, entries.clone());
    let cov_ctx = CovenantsContext::from_tx(&populated).expect("covenants context");
    let ctx = EngineCtx::new(&sig_cache).with_reused(&reused).with_covenants_ctx(&cov_ctx);
    // Enforce the committed compute budget the way consensus does.
    let limit = populated.tx().inputs[0].compute_commit.allowed_script_units();
    let mut vm = TxScriptEngine::from_transaction_input_with_script_units_limit(
        &populated, &populated.tx().inputs[0], 0, &entries[0], ctx, flags, limit,
    );
    let result = vm.execute();
    if report {
        let used = vm.used_script_units();
        println!("{mode}: used {used:?}, needs compute budget {:?}", ComputeBudget::checked_covering_script_units(used));
    }
    result
}

// ---------------------------------------------------------------- valid spends

#[test]
fn pull_puts_the_coin_back_into_the_lane() {
    run("pull", Mutation::None).expect("a pull back into the same lane is accepted");
}

#[test]
fn give_back_pays_the_sender() {
    run("giveBack", Mutation::None).expect("the player key can give the lane back to the sender");
}

#[test]
fn expire_pays_the_sender_without_a_key_after_the_deadline() {
    run("expire", Mutation::None).expect("anyone can return the lane to the sender after the deadline");
}

// ---------------------------------------------------------------- pulls cannot take the money

#[test]
fn pull_rejects_another_script() {
    run("pull", Mutation::PullElsewhere).expect_err("a pull must not move the coin out of the lane");
}

#[test]
fn pull_rejects_a_fee_above_the_maximum() {
    run("pull", Mutation::PullFeeTooHigh).expect_err("a pull must not take more than the maximum fee");
}

#[test]
fn pull_rejects_going_below_the_floor() {
    run("pull", Mutation::PullBelowFloor).expect_err("a pull must not spend the lane below its floor");
}

#[test]
fn pull_rejects_an_extra_output() {
    run("pull", Mutation::ExtraOutput).expect_err("a pull must not split off a second output");
}

#[test]
fn pull_rejects_an_extra_input() {
    run("pull", Mutation::ExtraInput).expect_err("a pull must spend exactly one coin");
}

#[test]
fn pull_rejects_a_foreign_signature() {
    run("pull", Mutation::WrongSigner).expect_err("only the gift's player key can pull");
}

// ---------------------------------------------------------------- returns only go to the sender

#[test]
fn give_back_rejects_another_address() {
    run("giveBack", Mutation::ReturnElsewhere).expect_err("a give-back must pay the sender");
}

#[test]
fn give_back_rejects_a_forged_sender() {
    run("giveBack", Mutation::ForgedSender).expect_err("the witness cannot swap in another sender");
}

#[test]
fn give_back_rejects_a_fee_above_the_maximum() {
    run("giveBack", Mutation::ReturnFeeTooHigh).expect_err("a give-back must not burn the lane as fee");
}

#[test]
fn give_back_rejects_an_extra_output() {
    run("giveBack", Mutation::ExtraOutput).expect_err("a give-back pays the sender alone");
}

#[test]
fn give_back_rejects_a_foreign_signature() {
    run("giveBack", Mutation::WrongSigner).expect_err("only the gift's key can give back early");
}

#[test]
fn expire_rejects_a_spend_before_the_deadline() {
    run("expire", Mutation::TooEarly).expect_err("the keyless return only works from the deadline on");
}

#[test]
fn expire_rejects_another_address() {
    run("expire", Mutation::ReturnElsewhere).expect_err("the keyless return must pay the sender");
}

#[test]
fn expire_rejects_a_forged_sender() {
    run("expire", Mutation::ForgedSender).expect_err("the witness cannot swap in another sender");
}

#[test]
fn expire_rejects_a_fee_above_the_maximum() {
    run("expire", Mutation::ReturnFeeTooHigh).expect_err("the keyless return must not burn the lane as fee");
}

#[test]
fn expire_rejects_an_extra_output() {
    run("expire", Mutation::ExtraOutput).expect_err("the keyless return pays the sender alone");
}

#[test]
fn expire_rejects_an_extra_input() {
    run("expire", Mutation::ExtraInput).expect_err("the keyless return spends exactly one coin");
}

#[test]
fn every_path_rejects_forged_parameters() {
    for mode in ["pull", "giveBack", "expire"] {
        run(mode, Mutation::ForgedParams).expect_err("parameters must match the funded lane");
    }
}

// ---------------------------------------------------------------- sizes and template for the app

#[test]
fn reports_sizes_and_template() {
    let report = std::env::var("GIFT_REPORT_SIZES").is_ok();
    for mode in ["pull", "giveBack", "expire"] {
        run_with_report(mode, Mutation::None, report).expect("valid spend");
    }
    if std::env::var("GIFT_PRINT_TEMPLATE").is_ok() {
        let artifact = compile_lane([0u8; 32]);
        let (prefix, suffix, hash) = compiled_template_parts_and_hash(&artifact);
        println!("TEMPLATE_PREFIX {}", hex_encode(&prefix));
        println!("TEMPLATE_SUFFIX {}", hex_encode(&suffix));
        println!("TEMPLATE_HASH {}", hex_encode(&hash));
        println!("ARTIFACT {}", serde_json::to_string(&artifact).unwrap_or_default());
    }
}

/// Writes the expected bytes for the app's TypeScript builder (app/test/giftLane.test.ts):
/// GIFT_WRITE_VECTORS=<path> cargo test -p silverscript-lang --test gift_lane_v1_tests writes_vectors
#[test]
fn writes_vectors() {
    let Ok(path) = std::env::var("GIFT_WRITE_VECTORS") else { return };
    let player = fixed_keypair(0x21);
    let params = Params { player_pk: player.x_only_public_key().0.serialize(), floor: FLOOR, sender: payout_spk(1) };
    let params_hash = digest32(&params_preimage(&params));
    let artifact = compile_lane(params_hash);
    let redeem_script = bytecode(&artifact);
    let placeholder = {
        let mut s = vec![0xaa; 64];
        s.push(SIG_HASH_ALL.to_u8());
        s
    };
    let flags = EngineFlags { covenants_enabled: true, sigop_script_units: Gram(1000).into() };
    let mut modes = serde_json::Map::new();
    for mode in ["pull", "giveBack", "expire"] {
        let mut witness: Vec<ArtifactValue> = Vec::new();
        if mode != "expire" {
            witness.push(ArtifactValue::Bytes(placeholder.clone()));
        }
        witness.extend(param_args(&params));
        if mode != "pull" {
            witness.push(ArtifactValue::Bytes(serialized_spk(&params.sender)));
        }
        let inner = encode_entry_sig_script(&artifact, mode, &witness).expect("witness encodes");
        let full = pay_to_script_hash_signature_script_with_flags(redeem_script.clone(), inner.clone(), flags).expect("p2sh");
        modes.insert(mode.to_owned(), serde_json::json!({ "witnessHex": hex_encode(&inner), "signatureScriptHex": hex_encode(&full) }));
    }
    let vectors = serde_json::json!({
        "playerPublicKey": hex_encode(&params.player_pk),
        "floor": FLOOR.to_string(),
        "maxPullFee": MAX_PULL_FEE.to_string(),
        "maxReturnFee": MAX_RETURN_FEE.to_string(),
        "deadline": DEADLINE.to_string(),
        "senderScriptPublicKey": hex_encode(&serialized_spk(&params.sender)),
        "paramsHash": hex_encode(&params_hash),
        "redeemScriptHex": hex_encode(&redeem_script),
        "placeholderSignature": hex_encode(&placeholder),
        "modes": modes,
    });
    std::fs::write(path, serde_json::to_string_pretty(&vectors).unwrap()).expect("write vectors");
}

/// Runs transactions that the app built and signed (app/test/giftLane.test.ts, GIFT_WRITE_SIGNED=1)
/// through the consensus engine, so the SDK's signature hash is checked too:
/// GIFT_SIGNED=<path to gift_lane_v1_signed.json> cargo test ... app_signed_spends_pass_the_engine
#[test]
fn app_signed_spends_pass_the_engine() {
    let Ok(path) = std::env::var("GIFT_SIGNED") else { return };
    let rows: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    let decode = |v: &serde_json::Value| -> Vec<u8> {
        let s = v.as_str().unwrap();
        (0..s.len()).step_by(2).map(|i| u8::from_str_radix(&s[i..i + 2], 16).unwrap()).collect()
    };
    let player = fixed_keypair(0x21);
    let params = Params { player_pk: player.x_only_public_key().0.serialize(), floor: FLOOR, sender: payout_spk(1) };
    let redeem_script = bytecode(&compile_lane(digest32(&params_preimage(&params))));
    let lane_spk = pay_to_script_hash_script(&redeem_script);
    let amount: u64 = rows["inputAmount"].as_str().unwrap().parse().unwrap();
    for mode in ["pull", "giveBack"] {
        let row = &rows[mode];
        assert_eq!(row["version"].as_u64(), Some(1));
        let spk_bytes = decode(&row["outputScriptPublicKey"]);
        let output_spk = ScriptPublicKey::new(u16::from_be_bytes([spk_bytes[0], spk_bytes[1]]), spk_bytes[2..].to_vec().into());
        if mode == "pull" {
            assert_eq!(output_spk, lane_spk, "the pull goes back into the lane");
        } else {
            assert_eq!(output_spk, params.sender, "the give-back pays the sender");
        }
        let value: u64 = row["outputValue"].as_str().unwrap().parse().unwrap();
        let budget = row["computeBudget"].as_u64().unwrap() as u16;
        let input = TransactionInput::new_with_compute_budget(
            TransactionOutpoint { transaction_id: TransactionId::from_bytes([7u8; 32]), index: 0 },
            decode(&row["signatureScriptHex"]),
            0,
            budget,
        );
        let lock_time: u64 = row["lockTime"].as_str().unwrap().parse().unwrap();
        let tx = Transaction::new(
            1,
            vec![input],
            vec![TransactionOutput { value, script_public_key: output_spk, covenant: None }],
            lock_time,
            Default::default(),
            0,
            decode(&row["payloadHex"]),
        );
        let entry = UtxoEntry::new(amount, lane_spk.clone(), 0, false, None);
        let reused = SigHashReusedValuesUnsync::new();
        let sig_cache = Cache::new(10_000);
        let populated = PopulatedTransaction::new(&tx, vec![entry.clone()]);
        let cov_ctx = CovenantsContext::from_tx(&populated).expect("covenants context");
        let ctx = EngineCtx::new(&sig_cache).with_reused(&reused).with_covenants_ctx(&cov_ctx);
        let flags = EngineFlags { covenants_enabled: true, sigop_script_units: Gram(1000).into() };
        let limit = populated.tx().inputs[0].compute_commit.allowed_script_units();
        let mut vm = TxScriptEngine::from_transaction_input_with_script_units_limit(&populated, &populated.tx().inputs[0], 0, &entry, ctx, flags, limit);
        vm.execute().unwrap_or_else(|e| panic!("{mode} signed by the app fails in the engine: {e:?}"));
    }
}
