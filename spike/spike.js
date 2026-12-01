// KasGames spike – checks the assumptions from CONTEXT.md on Testnet-10.
// Testnet only. Not production code.
import * as kaspa from './kaspa/kaspa.js';

const VERSION = 'spike-0.1.3';
const NET = 'testnet-10';
const SOMPI = 100_000_000n;
const MAX_MASS_SPLIT = 90_000n;          // safety margin to maximumStandardTransactionMass (100,000)
const PAYLOAD_HEX = hex('BT1:z:spike');  // every pull carries this payload
const BT1_HEX = hex('BT1:');
const KEY_STORE = 'bt-spike-key';
const RET_STORE = 'bt-spike-ret';
const SWEEP_STORE = 'bt-spike-last-sweep';

// After a reload, shows where the last payout went (otherwise the empty wallet looks like a loss).
function showLastSweep() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(SWEEP_STORE) || 'null'); } catch { /* never mind */ }
  const el = document.getElementById('lastSweep');
  if (!s || !el) return;
  el.hidden = false;
  el.textContent = `Last payout: ${s.kas} tKAS on ${new Date(s.at).toLocaleString('en-GB')} to ${s.to}. To test again, send tKAS from there back to the address above.`;
}

const $ = (id) => document.getElementById(id);
const S = {
  rpc: null, connected: false, url: '', info: null,
  daa: 0n, pk: null, address: '', spk: null,
  utxos: [], balance: 0n,
  pending: new Map(),        // txid -> meta
  blockWatch: null,          // statistics during test 1
  daaWatch: null,
  feePull: 0n, massPull: 0n, feeRate: 100,
  lanes: [],
  busy: false,
  report: { version: VERSION, network: NET, started: new Date().toISOString() },
};

// ---------- Helpers ----------
function hex(str) { return Array.from(new TextEncoder().encode(str), (b) => b.toString(16).padStart(2, '0')).join(''); }
function randomHex(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join(''); }
function kas(sompi) { const v = BigInt(sompi); const s = v < 0n ? '-' : ''; const a = v < 0n ? -v : v; return `${s}${a / SOMPI}.${(a % SOMPI).toString().padStart(8, '0').slice(0, 5)}`; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();
const r0 = (x) => (x == null || Number.isNaN(x) ? null : Math.round(x));
function pct(arr, p) { if (!arr.length) return null; const s = [...arr].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]; }
function avg(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null; }
function esc(v) { return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function log(msg) {
  const el = $('log');
  const line = `${new Date().toLocaleTimeString('en-GB')}  ${msg}\n`;
  el.textContent = (line + el.textContent).slice(0, 20000);
  console.log('[spike]', msg);
}
function table(id, rows) {
  $(id).innerHTML = rows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${esc(v ?? '–')}</td></tr>`).join('');
}
function badge(id, kind, text) { const b = $(id); b.className = 'badge ' + kind; b.textContent = text; }
function progress(id, f) { $(id).style.width = `${Math.max(0, Math.min(1, f)) * 100}%`; }
function bigintJSON(obj) { return JSON.stringify(obj, (k, v) => (typeof v === 'bigint' ? v.toString() : v), 2); }
function saveReport() { S.report.updated = new Date().toISOString(); $('report').value = bigintJSON(S.report); }

function gauges() {
  $('gConn').textContent = S.connected ? (S.info?.isSynced === false ? 'not synced' : 'connected') : (S.connecting ? 'connecting …' : 'disconnected');
  $('gDaa').textContent = S.daa ? S.daa.toLocaleString('en-US') : '–';
  $('gBal').textContent = S.address ? `${kas(S.balance)} tKAS` : '–';
  let open = 0; for (const p of S.pending.values()) if (p.tSubmit && !p.tBlock && !p.error) open++;
  $('gPend').textContent = String(open);
}

async function guard(btn, fn) {
  if (S.busy) return;
  S.busy = true; document.querySelectorAll('main button').forEach((b) => (b.disabled = true));
  try { await fn(); } catch (err) { log(`Error: ${err?.message || err}`); console.error(err); }
  finally { S.busy = false; document.querySelectorAll('main button').forEach((b) => (b.disabled = false)); saveReport(); gauges(); }
}
function needConn() { if (!S.connected) throw new Error('No connection to the node.'); }
function needFunds(min) { if (S.balance < min) throw new Error(`Not enough balance: at least ${kas(min)} tKAS needed.`); }

// ---------- Wallet ----------
function loadKey() {
  let k = null;
  try { k = localStorage.getItem(KEY_STORE); } catch { /* storage not available */ }
  if (!k || !/^[0-9a-f]{64}$/.test(k)) { k = randomHex(32); try { localStorage.setItem(KEY_STORE, k); } catch { /* never mind */ } }
  setKey(k);
}
function setKey(k) {
  S.pk = new kaspa.PrivateKey(k);
  S.address = S.pk.toAddress(NET).toString();
  S.spk = kaspa.payToAddressScript(S.address);
  $('addr').textContent = S.address;
  $('expl').href = `https://explorer-tn10.kaspa.org/addresses/${encodeURIComponent(S.address)}`;
  try {
    const qr = qrcode(0, 'M'); qr.addData(S.address); qr.make();
    $('qr').innerHTML = qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  } catch (e) { $('qr').textContent = 'QR not available'; }
  S.balance = 0n; S.utxos = []; S.lanes = [];
  gauges();
}

async function refreshUtxos() {
  if (!S.connected) return;
  const { entries } = await S.rpc.getUtxosByAddresses([S.address]);
  S.utxos = entries;
  S.balance = entries.reduce((a, e) => a + BigInt(e.amount), 0n);
  gauges();
}

function outEntry(txid, index, amount) {
  return { address: S.address, outpoint: { transactionId: txid, index }, amount: BigInt(amount), scriptPublicKey: S.spk, blockDaaScore: S.daa, isCoinbase: false };
}
function plainEntry(e) {
  return outEntry(e.outpoint.transactionId, e.outpoint.index, e.amount);
}

// ---------- Connection ----------
async function connect() {
  const rpc = new kaspa.RpcClient({ resolver: new kaspa.Resolver(), networkId: NET });
  S.rpc = rpc;
  rpc.addEventListener('connect', () => onConnect().catch((e) => log(`Error after connecting: ${e?.message || e}`)));
  rpc.addEventListener('disconnect', () => { S.connected = false; gauges(); log('Disconnected. The SDK is trying again.'); });
  rpc.addEventListener('block-added', onBlock);
  rpc.addEventListener('virtual-daa-score-changed', onDaa);
  rpc.addEventListener('utxos-changed', onUtxos);
  const t0 = now();
  S.connecting = true; gauges();
  log('Looking for a public Testnet-10 node through the resolver …');
  setTimeout(() => {
    if (!S.connected) log('Still no connection after 15 s. Check your internet; an ad or tracking blocker can block wss connections. The SDK keeps trying.');
  }, 15000);
  try {
    await rpc.connect();
    S.report.connectMs = r0(now() - t0);
  } catch (err) {
    log(`Connection failed: ${err?.message || err}`);
    S.report.connectError = String(err?.message || err);
    saveReport();
  }
}

async function onConnect() {
  S.connected = true; S.connecting = false; S.url = S.rpc.url || '';
  const info = await S.rpc.getServerInfo();
  S.info = info; S.daa = BigInt(info.virtualDaaScore);
  S.report.node = { url: S.url, serverVersion: info.serverVersion, isSynced: info.isSynced, hasUtxoIndex: info.hasUtxoIndex, networkId: info.networkId };
  log(`Connected to ${S.url} (version ${info.serverVersion}, synced: ${info.isSynced ? 'yes' : 'no'}, UTXO index: ${info.hasUtxoIndex ? 'yes' : 'no'})`);
  await S.rpc.subscribeVirtualDaaScoreChanged();
  await S.rpc.subscribeBlockAdded();
  await S.rpc.subscribeUtxosChanged([S.address]);
  await refreshUtxos();
  saveReport();
}

function onDaa(e) {
  const d = BigInt(e.data?.virtualDaaScore ?? e.data ?? 0);
  if (d) S.daa = d;
  if (S.daaWatch) S.daaWatch.push([now(), Number(d)]);
  if (!S._g || now() - S._g > 250) { S._g = now(); gauges(); }
}

function onBlock(e) {
  const b = e.data?.block; if (!b) return;
  const t = now(); const wall = Date.now();
  const h = b.header || {};
  const daa = BigInt(h.daaScore ?? 0);
  let ids = b.verboseData?.transactionIds;
  const hasIds = Array.isArray(ids);
  if (!hasIds) ids = (b.transactions || []).map((x) => x.verboseData?.transactionId).filter(Boolean);
  const txs = b.transactions || [];
  let payloadTxs = 0, bt1Txs = 0;
  for (const x of txs) {
    const p = typeof x.payload === 'string' ? x.payload : '';
    const sn = String(x.subnetworkId ?? '');
    if (sn && !/^0+$/.test(sn)) continue; // ignore coinbase and other subnetworks
    if (p) payloadTxs++;
    if (p.startsWith(BT1_HEX)) {
      bt1Txs++;
      if (!hasIds && !ids.length) { try { ids.push(new kaspa.Transaction(x).id); } catch { /* ignorieren */ } }
    }
  }
  if (S.blockWatch) {
    const w = S.blockWatch;
    w.blocks++; if (hasIds) w.withIds++;
    w.txs += txs.length; if (txs.length > 1) w.withUserTx++;
    w.payloadTxs += payloadTxs; w.bt1 += bt1Txs;
    const ts = Number(h.timestamp ?? 0); if (ts) w.delays.push(wall - ts);
    w.daas.add(daa.toString());
  }
  for (const id of ids) {
    const p = S.pending.get(id);
    if (p && !p.tBlock) { p.tBlock = t; p.blockDaa = daa; if (p.lane) p.lane.inflight = Math.max(0, p.lane.inflight - 1); }
  }
}

function markAccepted(id, t) {
  // When a pull is accepted, all its predecessors in its chain are accepted too.
  let p = id && S.pending.get(id);
  while (p && !p.tAccept) { p.tAccept = t; p = p.parent ? S.pending.get(p.parent) : null; }
}

function onUtxos(e) {
  const t = now();
  // added: outputs of new transactions; removed: spent outputs, whose creator is therefore accepted as well
  for (const a of e.data?.added || []) markAccepted(a.outpoint?.transactionId, t);
  for (const r of e.data?.removed || []) markAccepted(r.outpoint?.transactionId, t);
  clearTimeout(S._ut); S._ut = setTimeout(() => refreshUtxos().catch(() => {}), 700);
}

// ---------- Transactions ----------
async function computeFee() {
  const dummy = outEntry('0'.repeat(64), 0, SOMPI);
  const tx = kaspa.createTransaction([dummy], [{ address: S.address, amount: SOMPI - 200_000n }], 0n, PAYLOAD_HEX, 1);
  const mass = kaspa.calculateTransactionMass(NET, tx, 1);
  const minFee = kaspa.calculateTransactionFee(NET, tx, 1);
  let rate = 100, est = null;
  try {
    est = await S.rpc.getFeeEstimate({});
    rate = Number(est?.estimate?.priorityBucket?.feerate ?? 100);
  } catch (err) { log(`Fee estimate not available: ${err?.message || err}`); }
  const prio = BigInt(Math.ceil(rate * Number(mass)));
  const mode = $('feeMode').value;
  S.massPull = mass; S.feeRate = rate;
  S.feePull = mode === 'min' ? minFee : (prio > minFee ? prio : minFee);
  return { mass, minFee, prio, rate, est, mode };
}

function buildPull(entry) {
  const out = BigInt(entry.amount) - S.feePull;
  if (out < 20_000_000n) throw new Error('UTXO too small for another pull (below 0.2 tKAS).');
  const tx = kaspa.createTransaction([entry], [{ address: S.address, amount: out }], 0n, PAYLOAD_HEX, 1);
  kaspa.updateTransactionMass(NET, tx, 1);
  kaspa.signTransaction(tx, [S.pk], false);
  return { tx, out };
}

async function submit(tx, meta = {}) {
  const id = tx.id;
  const p = { kind: meta.kind || 'pull', lane: meta.lane || null, parent: meta.parent || null, tSent: now() };
  S.pending.set(id, p);
  try {
    await S.rpc.submitTransaction({ transaction: tx, allowOrphan: false });
    p.tSubmit = now();
  } catch (err) {
    p.error = String(err?.message || err);
    throw err;
  }
  return id;
}

async function waitFor(ids, field, timeoutMs) {
  const t0 = now();
  while (now() - t0 < timeoutMs) {
    if (ids.every((id) => { const p = S.pending.get(id); return !p || p.error || p[field]; })) return true;
    await sleep(50);
  }
  return false;
}

// Waits until all sent transactions are accepted, then reloads the UTXOs.
async function settle(timeoutMs = 15000) {
  const open = [...S.pending.entries()].filter(([, p]) => p.tSubmit && !p.tAccept && !p.error).map(([id]) => id);
  if (open.length) { log(`Waiting for ${open.length} transaction(s) to be accepted …`); await waitFor(open, 'tAccept', timeoutMs); }
  await refreshUtxos();
}

function largestUtxo() {
  if (!S.utxos.length) throw new Error('No confirmed UTXOs. Deposit first or wait a moment.');
  return [...S.utxos].sort((a, b) => (BigInt(b.amount) > BigInt(a.amount) ? 1 : -1))[0];
}

// ---------- Test 1: network & blocks ----------
async function test1() {
  needConn();
  badge('b1', 'run', 'running');
  const dur = 30000;
  S.blockWatch = { blocks: 0, withIds: 0, txs: 0, withUserTx: 0, payloadTxs: 0, bt1: 0, delays: [], daas: new Set() };
  S.daaWatch = [];
  const t0 = now(); const d0 = S.daa;
  while (now() - t0 < dur) { progress('p1', (now() - t0) / dur); await sleep(200); }
  progress('p1', 1);
  const w = S.blockWatch; S.blockWatch = null;
  const dw = S.daaWatch; S.daaWatch = null;
  const secs = (now() - t0) / 1000;
  const daaDelta = Number(S.daa - d0);
  const daaRate = daaDelta / secs;
  // evenness: DAA increase per full second (from the DAA notifications)
  const perSec = [];
  if (dw.length > 1) {
    const at = (t) => { let v = null; for (const [ts, d] of dw) { if (ts <= t) v = d; else break; } return v; };
    for (let s = 1; s <= Math.floor(secs); s++) {
      const a = at(t0 + (s - 1) * 1000), b2 = at(t0 + s * 1000);
      if (a != null && b2 != null) perSec.push(b2 - a);
    }
  }
  const res = {
    seconds: Math.round(secs), blocks: w.blocks, blocksPerSec: +(w.blocks / secs).toFixed(2),
    blocksWithTxIds: w.withIds, shareWithTxIds: w.blocks ? +(w.withIds / w.blocks).toFixed(3) : null,
    blocksWithUserTx: w.withUserTx, payloadTxs: w.payloadTxs, bt1Txs: w.bt1,
    notifyDelayMsP50: r0(pct(w.delays, 50)), notifyDelayMsP95: r0(pct(w.delays, 95)),
    uniqueDaaInBlocks: w.daas.size,
    virtualDaaDelta: daaDelta, virtualDaaPerSec: +daaRate.toFixed(2),
    secondsFor300Daa: daaRate ? +(300 / daaRate).toFixed(2) : null,
    daaPerSecondMin: perSec.length ? Math.min(...perSec) : null, daaPerSecondMax: perSec.length ? Math.max(...perSec) : null,
  };
  S.report.t1_network = res;
  table('r1', [
    ['Blocks received', `${res.blocks} in ${res.seconds} s`],
    ['Blocks per second', res.blocksPerSec],
    ['Of these with transaction IDs', res.shareWithTxIds == null ? '–' : `${Math.round(res.shareWithTxIds * 100)} %`],
    ['Blocks with user transactions', res.blocksWithUserTx],
    ['Transactions with payload', res.payloadTxs],
    ['Delay block → here (p50/p95)', `${res.notifyDelayMsP50 ?? '–'} / ${res.notifyDelayMsP95 ?? '–'} ms`],
    ['DAA score per second', res.virtualDaaPerSec],
    ['Duration of 300 DAA scores', res.secondsFor300Daa == null ? '–' : `${res.secondsFor300Daa} s`],
    ['DAA per second (min/max)', `${res.daaPerSecondMin ?? '–'} / ${res.daaPerSecondMax ?? '–'}`],
  ]);
  const ok = res.blocksPerSec >= 8 && (res.shareWithTxIds ?? 0) > 0.95;
  badge('b1', ok ? 'ok' : 'bad', ok ? 'fine' : 'check');
  log(`Test 1 done: ${res.blocksPerSec} blocks/s, ${res.virtualDaaPerSec} DAA/s.`);
}

// ---------- Test 2: signing ----------
async function test2() {
  badge('b2', 'run', 'running');
  const n = 100; const times = []; let maxGap = 0; let last = now();
  const fee = 170_000n;
  const raf = () => new Promise((r) => requestAnimationFrame(() => { const t = now(); maxGap = Math.max(maxGap, t - last); last = t; r(); }));
  await raf(); last = now();
  for (let i = 0; i < n; i++) {
    const e = outEntry(randomHex(32), 0, 2n * SOMPI);
    const t0 = now();
    const tx = kaspa.createTransaction([e], [{ address: S.address, amount: 2n * SOMPI - fee }], 0n, PAYLOAD_HEX, 1);
    kaspa.updateTransactionMass(NET, tx, 1);
    kaspa.signTransaction(tx, [S.pk], false);
    void tx.id;
    times.push(now() - t0);
    if (i % 10 === 9) await raf();
  }
  const res = {
    n, avgMs: +avg(times).toFixed(2), p50Ms: +pct(times, 50).toFixed(2), p95Ms: +pct(times, 95).toFixed(2), maxMs: +Math.max(...times).toFixed(2),
    maxFrameGapMs: r0(maxGap), cores: navigator.hardwareConcurrency ?? null, deviceMemoryGB: navigator.deviceMemory ?? null,
  };
  S.report.t2_signing = res;
  table('r2', [
    ['Time per pull (mean)', `${res.avgMs} ms`],
    ['p50 / p95 / max', `${res.p50Ms} / ${res.p95Ms} / ${res.maxMs} ms`],
    ['Longest UI pause', `${res.maxFrameGapMs} ms`],
    ['Cores / RAM', `${res.cores ?? '–'} / ${res.deviceMemoryGB ?? '–'} GB`],
  ]);
  const ok = res.p95Ms < 30;
  badge('b2', ok ? 'ok' : 'bad', ok ? 'fine' : 'too slow');
  log(`Test 2 done: ${res.avgMs} ms per pull.`);
}

// ---------- Test 3: cost & first pull ----------
async function test3() {
  needConn(); badge('b3', 'run', 'running');
  await settle(); needFunds(SOMPI / 2n);
  const f = await computeFee();
  const e = plainEntry(largestUtxo());
  const { tx } = buildPull(e);
  S.lanes = []; // this test may spend a lane
  const id = await submit(tx, { kind: 'single' });
  log(`Pull sent: ${id}`);
  await waitFor([id], 'tBlock', 20000);
  await waitFor([id], 'tAccept', 20000);
  const p = S.pending.get(id);
  const res = {
    massPull: f.mass, minFeeSompi: f.minFee, priorityFeerate: f.rate, feeModeUsed: f.mode, feePullSompi: S.feePull, feePullKas: kas(S.feePull),
    fee300PullsKas: kas(S.feePull * 300n),
    feeBuckets: f.est?.estimate ? { priority: f.est.estimate.priorityBucket?.feerate, normal: f.est.estimate.normalBuckets?.[0]?.feerate, low: f.est.estimate.lowBuckets?.[0]?.feerate } : null,
    txid: id, submitMs: r0(p.tSubmit - p.tSent), blockMs: p.tBlock ? r0(p.tBlock - p.tSent) : null, acceptMs: p.tAccept ? r0(p.tAccept - p.tSent) : null, error: p.error || null,
  };
  S.report.t3_cost = res;
  table('r3', [
    ['Mass per pull', `${res.massPull} g`],
    ['Fee per pull', `${res.feePullKas} tKAS (${res.feePullSompi} sompi)`],
    ['Fee for 300 pulls (full round)', `${res.fee300PullsKas} tKAS`],
    ['Priority fee rate according to the node', `${res.priorityFeerate} sompi/g`],
    ['Send → accepted by the node', `${res.submitMs} ms`],
    ['Send → in a block', res.blockMs == null ? 'not seen' : `${res.blockMs} ms`],
    ['Send → accepted (UTXO)', res.acceptMs == null ? 'not seen' : `${res.acceptMs} ms`],
  ]);
  badge('b3', res.blockMs != null ? 'ok' : 'bad', res.blockMs != null ? 'fine' : 'check');
  log(`Test 3 done: block after ${res.blockMs} ms, accepted after ${res.acceptMs} ms.`);
}

// ---------- Test 4: chain ----------
async function test4() {
  needConn(); badge('b4', 'run', 'running');
  await settle(); needFunds(SOMPI / 2n);
  if (!S.feePull) await computeFee();
  let cur = plainEntry(largestUtxo());
  S.lanes = []; // this test may spend a lane
  const ids = []; let error = null;
  for (let i = 0; i < 10; i++) {
    try {
      const { tx, out } = buildPull(cur);
      const id = await submit(tx, { kind: 'chain', parent: cur.outpoint.transactionId });
      ids.push(id); cur = outEntry(id, 0, out);
    } catch (err) { error = String(err?.message || err); log(`Chain broken off at pull ${i + 1}: ${error}`); break; }
  }
  await waitFor(ids, 'tBlock', 40000);
  const ps = ids.map((id) => S.pending.get(id));
  const t0 = ps[0]?.tSent ?? now();
  const blockAt = ps.map((p) => (p.tBlock ? p.tBlock - t0 : null));
  const hops = []; for (let i = 1; i < ps.length; i++) if (ps[i].tBlock && ps[i - 1].tBlock) hops.push(ps[i].tBlock - ps[i - 1].tBlock);
  const inBlock = ps.filter((p) => p.tBlock).length;
  const lastBlock = Math.max(...ps.map((p) => p.tBlock || 0));
  const totalMs = inBlock ? lastBlock - t0 : null;
  const res = {
    sent: ids.length, inBlock, error,
    submitAllMs: r0(Math.max(...ps.map((p) => p.tSubmit || 0)) - t0),
    blockAtMs: blockAt.map(r0), hopMsP50: r0(pct(hops, 50)), hopMsMax: r0(hops.length ? Math.max(...hops) : null),
    totalMs: r0(totalMs), pullsPerSec: totalMs ? +((inBlock / totalMs) * 1000).toFixed(2) : null,
    distinctBlockDaa: new Set(ps.filter((p) => p.blockDaa).map((p) => p.blockDaa.toString())).size,
  };
  S.report.t4_chain = res;
  table('r4', [
    ['Sent / in a block', `${res.sent} / ${res.inBlock}`],
    ['All 10 handed to the node after', `${res.submitAllMs} ms`],
    ['Gap between chain links (p50 / max)', `${res.hopMsP50 ?? '–'} / ${res.hopMsMax ?? '–'} ms`],
    ['Last pull in a block after', res.totalMs == null ? '–' : `${res.totalMs} ms`],
    ['Pulls per second reached', res.pullsPerSec ?? '–'],
    ['Errors', res.error || 'none'],
  ]);
  badge('b4', res.inBlock === 10 ? 'ok' : 'bad', res.inBlock === 10 ? 'measured' : 'check');
  log(`Test 4 done: ${res.inBlock}/10 in a block, ${res.pullsPerSec} pulls/s.`);
}

// ---------- Test 5: lanes ----------
function makeLane(i, entry) { return { i, entry, start: entry, good: null, inflight: 0, dead: false, queue: Promise.resolve() }; }

function planSplit(entry, maxN = 40) {
  const amount = BigInt(entry.amount);
  let best = null;
  for (let n = 2; n <= maxN; n++) {
    const each = (amount - 2_000_000n) / BigInt(n);
    if (each < 25_000_000n) break;
    const outs = Array.from({ length: n }, () => ({ address: S.address, amount: each }));
    const tx = kaspa.createTransaction([entry], outs, 0n, '', 1);
    const mass = kaspa.calculateTransactionMass(NET, tx, 1);
    if (mass > MAX_MASS_SPLIT) break;
    best = { n, mass };
  }
  return best;
}

async function splitInto(entry, n, kind) {
  const amount = BigInt(entry.amount);
  // The storage mass depends on the output amounts, and those depend on the fee.
  // So iterate until the fee fits the final transaction (plus a 1 % reserve).
  let fee = 0n, each = 0n, tx = null;
  for (let it = 0; it < 5; it++) {
    each = (amount - fee) / BigInt(n);
    tx = kaspa.createTransaction([entry], Array.from({ length: n }, () => ({ address: S.address, amount: each })), 0n, '', 1);
    const mass = kaspa.calculateTransactionMass(NET, tx, 1);
    if (mass > kaspa.maximumStandardTransactionMass()) throw new Error(`Splitting into ${n} would be too heavy (${mass} g).`);
    const minFee = kaspa.calculateTransactionFee(NET, tx, 1);
    const rateFee = BigInt(Math.ceil(S.feeRate * Number(mass)));
    const need = rateFee > minFee ? rateFee : minFee;
    if (need <= fee) break;
    fee = need + need / 100n;
  }
  kaspa.updateTransactionMass(NET, tx, 1);
  kaspa.signTransaction(tx, [S.pk], false);
  const id = await submit(tx, { kind, parent: entry.outpoint.transactionId });
  return { id, each, fee: amount - each * BigInt(n), mass: kaspa.calculateTransactionMass(NET, tx, 1) };
}

async function doSplit() {
  needConn(); await settle(); needFunds(SOMPI);
  if (!S.feePull) await computeFee();
  const e = plainEntry(largestUtxo());
  const plan = planSplit(e, Number($('maxLanes').value) || 40);
  if (!plan) throw new Error('Balance too small to split.');
  const r = await splitInto(e, plan.n, 'split');
  log(`Split into ${plan.n} lanes sent (${r.id}), fee ${kas(r.fee)} tKAS.`);
  await waitFor([r.id], 'tBlock', 20000);
  S.lanes = Array.from({ length: plan.n }, (_, i) => makeLane(i, outEntry(r.id, i, r.each)));
  S.report.t5_split = { ...(S.report.t5_split || {}), lanes: plan.n, laneKas: kas(r.each), splitMass: r.mass, splitFeeKas: kas(r.fee), totalSplitFeeKas: kas(r.fee) };
  table('r5', [['Lanes', plan.n], ['Amount per lane', `${kas(r.each)} tKAS`], ['Mass / fee of the split', `${r.mass} g / ${kas(r.fee)} tKAS`]]);
}

async function doDouble() {
  needConn();
  if (!S.lanes.length) throw new Error('Split first.');
  const next = []; let fees = 0n;
  const ids = [];
  for (const l of S.lanes) {
    if (BigInt(l.entry.amount) < 60_000_000n) { next.push(l.entry); continue; }
    const r = await splitInto(l.entry, 2, 'split2');
    ids.push(r.id); fees += r.fee;
    next.push(outEntry(r.id, 0, r.each), outEntry(r.id, 1, r.each));
  }
  await waitFor(ids, 'tBlock', 30000);
  S.lanes = next.map((entry, i) => makeLane(i, entry));
  const s = S.report.t5_split || {};
  S.report.t5_split = { ...s, lanes: S.lanes.length, doubled: true, doubleFeeKas: kas(fees) };
  table('r5', [['Lanes', S.lanes.length], ['Amount per lane', `${kas(S.lanes[0].entry.amount)} tKAS`], ['Fee for doubling', `${kas(fees)} tKAS`]]);
  log(`Lanes doubled: now ${S.lanes.length}.`);
}

async function test5() {
  needConn();
  if (!S.lanes.length) throw new Error('Press "Split" first.');
  if (!S.feePull) await computeFee();
  badge('b5', 'run', 'running');
  const depth = Number($('depth').value);
  const dur = 10000, tick = 100;
  const ids = []; let skipped = 0, errors = 0, rr = 0;
  const daaStart = S.daa;
  const t0 = now();
  for (let k = 0; now() - t0 < dur; k++) {
    let lane = null;
    for (let j = 0; j < S.lanes.length; j++) { const l = S.lanes[(rr + j) % S.lanes.length]; if (l.inflight < depth && !l.dead) { lane = l; rr = (rr + j + 1) % S.lanes.length; break; } }
    if (!lane) skipped++;
    else {
      try {
        const parent = lane.entry.outpoint.transactionId;
        const { tx, out } = buildPull(lane.entry);
        const next = outEntry(tx.id, 0, out);
        lane.entry = next;
        lane.inflight++;
        ids.push(tx.id);
        // Per lane, hand pulls over strictly one after another, or a child would reach the node before its parent.
        lane.queue = lane.queue
          .then(() => submit(tx, { kind: 'burst', lane, parent }))
          .then(() => { lane.good = next; })
          .catch((err) => {
            errors++; lane.dead = true; lane.inflight = 0;
            lane.entry = lane.good || lane.start; // reset to the last output that was safely handed over
            log(`Lane ${lane.i}: ${err?.message || err}`);
          });
      } catch (err) { errors++; lane.dead = true; log(`Lane ${lane.i}: ${err?.message || err}`); }
    }
    progress('p5', (now() - t0) / dur);
    const wait = t0 + (k + 1) * tick - now();
    if (wait > 0) await sleep(wait);
  }
  progress('p5', 1);
  const secs = (now() - t0) / 1000;
  await Promise.all(S.lanes.map((l) => l.queue));
  await waitFor(ids, 'tBlock', 30000);
  const ps = ids.map((id) => S.pending.get(id)).filter(Boolean);
  const inBlock = ps.filter((p) => p.tBlock);
  const lat = inBlock.map((p) => p.tBlock - p.tSent);
  // Scoring per ADR 0012: all confirmed pulls in the window [start, end + 20 DAA), capped at 10 per second of burst duration.
  const daaWindowEnd = daaStart + BigInt(Math.round(secs * 10));
  const graceEnd = daaWindowEnd + 20n;
  const inWindow = inBlock.filter((p) => p.blockDaa >= daaStart && p.blockDaa < graceEnd);
  const cap = Math.round(secs * 10);
  const countable = Math.min(cap, inWindow.length);
  const inGrace = inWindow.filter((p) => p.blockDaa >= daaWindowEnd).length;
  const afterGrace = inBlock.filter((p) => p.blockDaa >= graceEnd).length;
  const perDaa = new Map(); for (const p of inBlock) { const k = p.blockDaa.toString(); perDaa.set(k, (perDaa.get(k) || 0) + 1); }
  const countableOld = new Set(inBlock.filter((p) => p.blockDaa >= daaStart && p.blockDaa < daaWindowEnd).map((p) => p.blockDaa.toString())).size;
  const res = {
    lanes: S.lanes.length, depth, seconds: +secs.toFixed(1), ticks: Math.round(secs * 1000 / tick),
    sent: ids.length, submitted: ps.filter((p) => p.tSubmit).length, inBlock: inBlock.length, errors, skippedTicks: skipped,
    latencyMsP50: r0(pct(lat, 50)), latencyMsP95: r0(pct(lat, 95)), latencyMsMax: r0(lat.length ? Math.max(...lat) : null),
    inBlockPerSec: +(inBlock.length / secs).toFixed(2),
    countable, countablePerSec: +(countable / secs).toFixed(2), inGrace, afterGrace,
    distinctDaa: perDaa.size, maxPullsSameDaa: perDaa.size ? Math.max(...perDaa.values()) : 0,
    countableOldRule0006: countableOld,
    feeSpentKas: kas(S.feePull * BigInt(ps.filter((p) => p.tSubmit).length)),
  };
  S.report.t5_burst = [...(S.report.t5_burst || []), res];
  // After the burst: lanes with an error start next time from the last output that was safely handed over.
  S.lanes.forEach((l) => { l.dead = false; l.inflight = 0; l.start = l.entry; l.good = null; });
  table('r5', [
    ['Lanes / chain depth', `${res.lanes} / ${res.depth}`],
    ['Sent / in a block', `${res.sent} / ${res.inBlock}`],
    ['Skipped (no free lane)', res.skippedTicks],
    ['Errors', res.errors],
    ['In a block per second', res.inBlockPerSec],
    ['Countable per ADR 0012 per second', res.countablePerSec],
    ['Of these only in the grace period / lost after it', `${res.inGrace} / ${res.afterGrace}`],
    ['Distinct DAA scores / max. pulls in one', `${res.distinctDaa} / ${res.maxPullsSameDaa}`],
    ['Send → block (p50 / p95 / max)', `${res.latencyMsP50 ?? '–'} / ${res.latencyMsP95 ?? '–'} / ${res.latencyMsMax ?? '–'} ms`],
    ['Fees of this burst', `${res.feeSpentKas} tKAS`],
  ]);
  const ok = res.countablePerSec >= 8;
  badge('b5', ok ? 'ok' : 'bad', ok ? `${res.countablePerSec}/s` : `${res.countablePerSec}/s`);
  log(`Test 5 done: ${res.inBlockPerSec} pulls/s in a block, ${res.countablePerSec}/s countable.`);
}

// ---------- Test 6: payout ----------
async function test6() {
  needConn(); badge('b6', 'run', 'running');
  const to = $('ret').value.trim();
  if (!to.startsWith('kaspatest:') || !kaspa.Address.validate(to)) throw new Error('Please enter a valid kaspatest: address.');
  try { localStorage.setItem(RET_STORE, to); } catch { /* never mind */ }
  await settle(20000);
  if (!S.utxos.length) throw new Error('Nothing to pay out.');
  const entries = [...S.utxos].sort((a, b) => (BigInt(b.amount) > BigInt(a.amount) ? 1 : -1)).slice(0, 60).map(plainEntry);
  const total = entries.reduce((a, e) => a + BigInt(e.amount), 0n);
  const draft = kaspa.createTransaction(entries, [{ address: to, amount: total - 5_000_000n }], 0n, '', 1);
  const minFee = kaspa.calculateTransactionFee(NET, draft, 1);
  if (minFee == null) throw new Error('Payout too large for one transaction.');
  const tx = kaspa.createTransaction(entries, [{ address: to, amount: total - minFee }], 0n, '', 1);
  kaspa.updateTransactionMass(NET, tx, 1);
  kaspa.signTransaction(tx, [S.pk], false);
  const id = await submit(tx, { kind: 'sweep' });
  await waitFor([id], 'tBlock', 20000);
  const p = S.pending.get(id);
  try { localStorage.setItem(SWEEP_STORE, JSON.stringify({ txid: id, to, kas: kas(total - minFee), at: new Date().toISOString() })); } catch { /* never mind */ }
  showLastSweep();
  const res = { inputs: entries.length, totalKas: kas(total), feeKas: kas(minFee), mass: kaspa.calculateTransactionMass(NET, tx, 1), txid: id, blockMs: p.tBlock ? r0(p.tBlock - p.tSent) : null, rest: S.utxos.length > 60 ? 'more than 60 UTXOs, please pay out again' : null };
  S.report.t6_sweep = res;
  S.lanes = [];
  table('r6', [['Inputs', res.inputs], ['Paid out', `${kas(total - minFee)} tKAS`], ['Fee', `${res.feeKas} tKAS`], ['In a block after', res.blockMs == null ? 'not seen' : `${res.blockMs} ms`], ['Note', res.rest || '–']]);
  badge('b6', res.blockMs != null ? 'ok' : 'bad', res.blockMs != null ? 'fine' : 'check');
  log(`Payout sent: ${id}`);
  setTimeout(() => refreshUtxos().catch(() => {}), 2500);
}

// ---------- Start ----------
async function main() {
  $('ver').textContent = `${VERSION} · kaspa-wasm32-sdk v2.1.0`;
  S.report.env = { userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency ?? null, deviceMemoryGB: navigator.deviceMemory ?? null, screen: `${screen.width}x${screen.height}@${devicePixelRatio}` };
  log('Loading the Kaspa SDK (about 4.5 MB) …');
  const t0 = now();
  await kaspa.default('./kaspa/kaspa_bg.wasm');
  try { kaspa.initConsolePanicHook(); } catch { /* optional */ }
  S.report.sdkLoadMs = r0(now() - t0);
  log(`SDK loaded in ${S.report.sdkLoadMs} ms.`);
  loadKey();
  try { const r = localStorage.getItem(RET_STORE); if (r) $('ret').value = r; } catch { /* never mind */ }
  showLastSweep();

  $('run1').onclick = () => guard($('run1'), test1);
  $('run2').onclick = () => guard($('run2'), test2);
  $('run3').onclick = () => guard($('run3'), test3);
  $('run4').onclick = () => guard($('run4'), test4);
  $('split').onclick = () => guard($('split'), doSplit);
  $('double').onclick = () => guard($('double'), doDouble);
  $('run5').onclick = () => guard($('run5'), test5);
  $('run6').onclick = () => guard($('run6'), test6);
  $('refresh').onclick = () => guard($('refresh'), async () => { needConn(); await refreshUtxos(); log(`Balance: ${kas(S.balance)} tKAS in ${S.utxos.length} UTXO(s).`); });
  $('copyAddr').onclick = async () => { try { await navigator.clipboard.writeText(S.address); log('Address copied.'); } catch { log('Copying not allowed. Please select the address.'); } };
  $('showKey').onclick = () => { const b = $('keyBox'); b.hidden = !b.hidden; b.textContent = b.hidden ? '' : S.pk.toString(); };
  $('newKey').onclick = () => guard($('newKey'), async () => {
    if (S.balance > 0n) throw new Error('Pay out first, or the balance is gone.');
    const k = randomHex(32); try { localStorage.setItem(KEY_STORE, k); } catch { /* never mind */ }
    if (S.connected) { try { await S.rpc.unsubscribeUtxosChanged([S.address]); } catch { /* never mind */ } }
    setKey(k);
    if (S.connected) { await S.rpc.subscribeUtxosChanged([S.address]); await refreshUtxos(); }
    log('New session wallet created.');
  });
  $('copyRep').onclick = async () => {
    saveReport();
    try { await navigator.clipboard.writeText($('report').value); $('copyMsg').textContent = 'Copied.'; }
    catch { $('report').select(); $('copyMsg').textContent = 'Please copy manually (the text is selected).'; }
  };
  setInterval(gauges, 1000);
  saveReport();
  if (location.hash === '#debug') window.__spike = { S, kaspa, planSplit, buildPull, outEntry, computeFee, onBlock, onUtxos, onConnect, refreshUtxos, test3, test4, doSplit, doDouble, test5, test6 };
  await connect();
}

main().catch((err) => { log(`Start failed: ${err?.message || err}`); console.error(err); });
