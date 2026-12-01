// Types for the part of kaspa-wasm32-sdk v2.1.0 (web/kaspa-core) that KasGames uses.
// Written by hand, not part of the SDK. Check against kaspa.js on an SDK update.

export default function init(options?: { module_or_path?: unknown }): Promise<unknown>;
export function initSync(options: { module: BufferSource | WebAssembly.Module }): unknown;
export function initConsolePanicHook(): void;
export function version(): string;

export interface IOutpoint {
  transactionId: string;
  index: number;
}

export interface IUtxoEntry {
  address?: string;
  outpoint: IOutpoint;
  amount: bigint;
  scriptPublicKey: ScriptPublicKey;
  blockDaaScore: bigint;
  isCoinbase: boolean;
}

export interface IPaymentOutput {
  address: string | Address;
  amount: bigint;
}

export class ScriptPublicKey {
  constructor(version: number, script: string);
  readonly version: number;
  /** Script without the version, hex */
  readonly script: string;
  free(): void;
}

export class Address {
  constructor(address: string);
  static validate(address: string): boolean;
  readonly prefix: string;
  readonly version: string;
  toString(): string;
  free(): void;
}

export class XOnlyPublicKey {
  toString(): string;
  free(): void;
}

export class PublicKey {
  toAddress(network: string): Address;
  toXOnlyPublicKey(): XOnlyPublicKey;
  free(): void;
}

export class PrivateKey {
  constructor(hex: string);
  toAddress(network: string): Address;
  toPublicKey(): PublicKey;
  toString(): string;
  free(): void;
}

export class TransactionOutpoint {
  readonly transactionId: string;
  readonly index: number;
  free(): void;
}

export class TransactionInput {
  readonly previousOutpoint: TransactionOutpoint;
  readonly signatureScript: string;
  free(): void;
}

export class TransactionOutput {
  readonly value: bigint;
  readonly scriptPublicKey: ScriptPublicKey;
  free(): void;
}

export class Transaction {
  /** Builds a transaction from the SDK's "safe JSON" (amounts as strings), e.g. a version-1 covenant spend. */
  static deserializeFromSafeJSON(json: string): Transaction;
  serializeToSafeJSON(): string;
  /** Computes the transaction ID. */
  finalize(): Transaction;
  readonly id: string;
  /** Mass for the fee, set by `updateTransactionMass` */
  readonly storageMass: bigint;
  readonly inputs: TransactionInput[];
  readonly outputs: TransactionOutput[];
  free(): void;
}

export function createTransaction(
  utxoEntrySource: IUtxoEntry[],
  outputs: IPaymentOutput[],
  priorityFee: bigint,
  payload?: string,
  sigOpCount?: number,
): Transaction;
export function calculateTransactionMass(network: string, tx: Transaction, minimumSignatures?: number): bigint;
/** `undefined` if the transaction is heavier than allowed. */
export function calculateTransactionFee(network: string, tx: Transaction, minimumSignatures?: number): bigint | undefined;
export function updateTransactionMass(network: string, tx: Transaction, minimumSignatures?: number): boolean;
export function signTransaction(tx: Transaction, signer: (PrivateKey | string)[], verifySig: boolean): Transaction;
export function payToAddressScript(address: string | Address): ScriptPublicKey;
export function addressFromScriptPublicKey(scriptPublicKey: ScriptPublicKey | string, network: string): Address | undefined;
export function maximumStandardTransactionMass(): bigint;
export function payToScriptHashScript(redeemScript: string): ScriptPublicKey;
export function sha256FromBinary(data: string | Uint8Array): string;
export const SighashType: { readonly All: 0 };
/** Schnorr signature of one input, 65 bytes hex including the sighash type. */
export function createInputSignature(tx: Transaction, inputIndex: number, privateKey: PrivateKey, sighashType?: number): string;

export class ScriptBuilder {
  constructor();
  addData(data: string | Uint8Array): ScriptBuilder;
  toString(): string;
  free(): void;
}

export class Resolver {
  constructor(options?: unknown);
  /** URL of a public node; repeated calls usually return different ones (ADR 0026) */
  getUrl(encoding: 'borsh' | 'json', networkId: string): Promise<string>;
}

export interface RpcEvent {
  type: string;
  // The structure depends on the event and is checked in chainWatcher.ts.
  data: unknown;
}

export interface RpcUtxoEntry {
  address?: unknown;
  outpoint: IOutpoint;
  amount: bigint;
  scriptPublicKey: unknown;
  blockDaaScore: bigint;
  isCoinbase: boolean;
}

export interface RpcFeerateBucket {
  feerate: number;
  estimatedSeconds: number;
}

export class RpcClient {
  constructor(options: { resolver?: Resolver; url?: string; networkId: string });
  readonly url: string | undefined;
  readonly isConnected: boolean;
  connect(options?: unknown): Promise<void>;
  disconnect(): Promise<void>;
  addEventListener(event: string, callback: (event: RpcEvent) => void): void;
  removeEventListener(event: string, callback?: (event: RpcEvent) => void): void;
  getServerInfo(): Promise<{
    serverVersion: string;
    isSynced: boolean;
    hasUtxoIndex: boolean;
    networkId: string;
    virtualDaaScore: bigint;
  }>;
  getUtxosByAddresses(addresses: string[]): Promise<{ entries: RpcUtxoEntry[] }>;
  getFeeEstimate(request: Record<string, never>): Promise<{
    estimate: { priorityBucket: RpcFeerateBucket; normalBuckets: RpcFeerateBucket[]; lowBuckets: RpcFeerateBucket[] };
  }>;
  submitTransaction(request: { transaction: Transaction; allowOrphan?: boolean }): Promise<{ transactionId: string }>;
  subscribeVirtualDaaScoreChanged(): Promise<void>;
  subscribeBlockAdded(): Promise<void>;
  subscribeUtxosChanged(addresses: string[]): Promise<void>;
  unsubscribeUtxosChanged(addresses: string[]): Promise<void>;
}
