// BlockTug Spike – prüft die Annahmen aus CONTEXT.md auf Testnet-10.
// Nur für Testnet. Kein Produktionscode.
import * as kaspa from './kaspa/kaspa.js';

const VERSION = 'spike-0.1.2';
const NET = 'testnet-10';
const SOMPI = 100_000_000n;
const MAX_MASS_SPLIT = 90_000n;          // Sicherheitsabstand zu maximumStandardTransactionMass (100 000)
const PAYLOAD_HEX = hex('BT1:z:spike');  // jeder Zug trägt dieses Payload
const BT1_HEX = hex('BT1:');
const KEY_STORE = 'bt-spike-key';
const RET_STORE = 'bt-spike-ret';
const SWEEP_STORE = 'bt-spike-last-sweep';

// Zeigt nach einem Neuladen, wohin die letzte Auszahlung ging (sonst wirkt das leere Wallet wie ein Verlust).
function showLastSweep() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(SWEEP_STORE) || 'null'); } catch { /* egal */ }
  const el = document.getElementById('lastSweep');
  if (!s || !el) return;
  el.hidden = false;
  el.textContent = `Letzte Auszahlung: ${s.kas} tKAS am ${new Date(s.at).toLocaleString('de-DE')} an ${s.to}. Zum erneuten Testen von dort wieder tKAS an die Adresse oben schicken.`;
}

const $ = (id) => document.getElementById(id);
const S = {
  rpc: null, connected: false, url: '', info: null,
  daa: 0n, pk: null, address: '', spk: null,
  utxos: [], balance: 0n,
  pending: new Map(),        // txid -> Meta
  blockWatch: null,          // Statistik während Test 1
  daaWatch: null,
  feeZug: 0n, massZug: 0n, feeRate: 100,
  lanes: [],
  busy: false,
  report: { version: VERSION, network: NET, started: new Date().toISOString() },
};

// ---------- Hilfsfunktionen ----------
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
  const line = `${new Date().toLocaleTimeString('de-DE')}  ${msg}\n`;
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
  $('gConn').textContent = S.connected ? (S.info?.isSynced === false ? 'nicht synchron' : 'verbunden') : (S.connecting ? 'verbinde …' : 'getrennt');
  $('gDaa').textContent = S.daa ? S.daa.toLocaleString('de-DE') : '–';
  $('gBal').textContent = S.address ? `${kas(S.balance)} tKAS` : '–';
  let open = 0; for (const p of S.pending.values()) if (p.tSubmit && !p.tBlock && !p.error) open++;
  $('gPend').textContent = String(open);
}

async function guard(btn, fn) {
  if (S.busy) return;
  S.busy = true; document.querySelectorAll('main button').forEach((b) => (b.disabled = true));
  try { await fn(); } catch (err) { log(`Fehler: ${err?.message || err}`); console.error(err); }
  finally { S.busy = false; document.querySelectorAll('main button').forEach((b) => (b.disabled = false)); saveReport(); gauges(); }
}
function needConn() { if (!S.connected) throw new Error('Keine Verbindung zum Node.'); }
function needFunds(min) { if (S.balance < min) throw new Error(`Zu wenig Guthaben: mindestens ${kas(min)} tKAS nötig.`); }

// ---------- Wallet ----------
function loadKey() {
  let k = null;
  try { k = localStorage.getItem(KEY_STORE); } catch { /* Speicher nicht verfügbar */ }
  if (!k || !/^[0-9a-f]{64}$/.test(k)) { k = randomHex(32); try { localStorage.setItem(KEY_STORE, k); } catch { /* egal */ } }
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
  } catch (e) { $('qr').textContent = 'QR nicht verfügbar'; }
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

// ---------- Verbindung ----------
async function connect() {
  const rpc = new kaspa.RpcClient({ resolver: new kaspa.Resolver(), networkId: NET });
  S.rpc = rpc;
  rpc.addEventListener('connect', () => onConnect().catch((e) => log(`Fehler nach Verbindung: ${e?.message || e}`)));
  rpc.addEventListener('disconnect', () => { S.connected = false; gauges(); log('Verbindung getrennt. Die SDK versucht es erneut.'); });
  rpc.addEventListener('block-added', onBlock);
  rpc.addEventListener('virtual-daa-score-changed', onDaa);
  rpc.addEventListener('utxos-changed', onUtxos);
  const t0 = now();
  S.connecting = true; gauges();
  log('Suche öffentlichen Testnet-10-Node über den Resolver …');
  setTimeout(() => {
    if (!S.connected) log('Nach 15 s noch keine Verbindung. Internet prüfen; ein Werbe- oder Tracking-Blocker kann wss-Verbindungen blockieren. Die SDK versucht es weiter.');
  }, 15000);
  try {
    await rpc.connect();
    S.report.connectMs = r0(now() - t0);
  } catch (err) {
    log(`Verbindung fehlgeschlagen: ${err?.message || err}`);
    S.report.connectError = String(err?.message || err);
    saveReport();
  }
}

async function onConnect() {
  S.connected = true; S.connecting = false; S.url = S.rpc.url || '';
  const info = await S.rpc.getServerInfo();
  S.info = info; S.daa = BigInt(info.virtualDaaScore);
  S.report.node = { url: S.url, serverVersion: info.serverVersion, isSynced: info.isSynced, hasUtxoIndex: info.hasUtxoIndex, networkId: info.networkId };
  log(`Verbunden mit ${S.url} (Version ${info.serverVersion}, synchron: ${info.isSynced ? 'ja' : 'nein'}, UTXO-Index: ${info.hasUtxoIndex ? 'ja' : 'nein'})`);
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
    if (sn && !/^0+$/.test(sn)) continue; // Coinbase und andere Subnetze ignorieren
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
  // Wird ein Zug angenommen, sind auch alle Vorgänger in seiner Kette angenommen.
  let p = id && S.pending.get(id);
  while (p && !p.tAccept) { p.tAccept = t; p = p.parent ? S.pending.get(p.parent) : null; }
}

function onUtxos(e) {
  const t = now();
  // added: Outputs neuer Transaktionen; removed: ausgegebene Outputs, deren Erzeuger also ebenfalls angenommen ist
  for (const a of e.data?.added || []) markAccepted(a.outpoint?.transactionId, t);
  for (const r of e.data?.removed || []) markAccepted(r.outpoint?.transactionId, t);
  clearTimeout(S._ut); S._ut = setTimeout(() => refreshUtxos().catch(() => {}), 700);
}

// ---------- Transaktionen ----------
async function computeFee() {
  const dummy = outEntry('0'.repeat(64), 0, SOMPI);
  const tx = kaspa.createTransaction([dummy], [{ address: S.address, amount: SOMPI - 200_000n }], 0n, PAYLOAD_HEX, 1);
  const mass = kaspa.calculateTransactionMass(NET, tx, 1);
  const minFee = kaspa.calculateTransactionFee(NET, tx, 1);
  let rate = 100, est = null;
  try {
    est = await S.rpc.getFeeEstimate({});
    rate = Number(est?.estimate?.priorityBucket?.feerate ?? 100);
  } catch (err) { log(`Gebührenschätzung nicht verfügbar: ${err?.message || err}`); }
  const prio = BigInt(Math.ceil(rate * Number(mass)));
  const mode = $('feeMode').value;
  S.massZug = mass; S.feeRate = rate;
  S.feeZug = mode === 'min' ? minFee : (prio > minFee ? prio : minFee);
  return { mass, minFee, prio, rate, est, mode };
}

function buildZug(entry) {
  const out = BigInt(entry.amount) - S.feeZug;
  if (out < 20_000_000n) throw new Error('UTXO zu klein für einen weiteren Zug (unter 0,2 tKAS).');
  const tx = kaspa.createTransaction([entry], [{ address: S.address, amount: out }], 0n, PAYLOAD_HEX, 1);
  kaspa.updateTransactionMass(NET, tx, 1);
  kaspa.signTransaction(tx, [S.pk], false);
  return { tx, out };
}

async function submit(tx, meta = {}) {
  const id = tx.id;
  const p = { kind: meta.kind || 'zug', lane: meta.lane || null, parent: meta.parent || null, tSent: now() };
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

// Wartet, bis alle gesendeten Transaktionen angenommen sind, und lädt dann die UTXOs neu.
async function settle(timeoutMs = 15000) {
  const open = [...S.pending.entries()].filter(([, p]) => p.tSubmit && !p.tAccept && !p.error).map(([id]) => id);
  if (open.length) { log(`Warte auf Annahme von ${open.length} Transaktion(en) …`); await waitFor(open, 'tAccept', timeoutMs); }
  await refreshUtxos();
}

function largestUtxo() {
  if (!S.utxos.length) throw new Error('Keine bestätigten UTXOs. Erst einzahlen oder kurz warten.');
  return [...S.utxos].sort((a, b) => (BigInt(b.amount) > BigInt(a.amount) ? 1 : -1))[0];
}

// ---------- Test 1: Netz & Blöcke ----------
async function test1() {
  needConn();
  badge('b1', 'run', 'läuft');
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
  // Gleichmäßigkeit: DAA-Zuwachs je volle Sekunde (aus den DAA-Benachrichtigungen)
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
    ['Blöcke empfangen', `${res.blocks} in ${res.seconds} s`],
    ['Blöcke pro Sekunde', res.blocksPerSec],
    ['Davon mit Transaktions-IDs', res.shareWithTxIds == null ? '–' : `${Math.round(res.shareWithTxIds * 100)} %`],
    ['Blöcke mit Nutzer-Transaktionen', res.blocksWithUserTx],
    ['Transaktionen mit Payload', res.payloadTxs],
    ['Verzögerung Block → hier (p50/p95)', `${res.notifyDelayMsP50 ?? '–'} / ${res.notifyDelayMsP95 ?? '–'} ms`],
    ['DAA-Score pro Sekunde', res.virtualDaaPerSec],
    ['Dauer von 300 DAA-Scores', res.secondsFor300Daa == null ? '–' : `${res.secondsFor300Daa} s`],
    ['DAA pro Sekunde (min/max)', `${res.daaPerSecondMin ?? '–'} / ${res.daaPerSecondMax ?? '–'}`],
  ]);
  const ok = res.blocksPerSec >= 8 && (res.shareWithTxIds ?? 0) > 0.95;
  badge('b1', ok ? 'ok' : 'bad', ok ? 'passt' : 'prüfen');
  log(`Test 1 fertig: ${res.blocksPerSec} Blöcke/s, ${res.virtualDaaPerSec} DAA/s.`);
}

// ---------- Test 2: Signieren ----------
async function test2() {
  badge('b2', 'run', 'läuft');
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
    ['Zeit pro Zug (Mittel)', `${res.avgMs} ms`],
    ['p50 / p95 / max', `${res.p50Ms} / ${res.p95Ms} / ${res.maxMs} ms`],
    ['Längste Pause der Oberfläche', `${res.maxFrameGapMs} ms`],
    ['Kerne / RAM', `${res.cores ?? '–'} / ${res.deviceMemoryGB ?? '–'} GB`],
  ]);
  const ok = res.p95Ms < 30;
  badge('b2', ok ? 'ok' : 'bad', ok ? 'passt' : 'zu langsam');
  log(`Test 2 fertig: ${res.avgMs} ms pro Zug.`);
}

// ---------- Test 3: Kosten & erster Zug ----------
async function test3() {
  needConn(); badge('b3', 'run', 'läuft');
  await settle(); needFunds(SOMPI / 2n);
  const f = await computeFee();
  const e = plainEntry(largestUtxo());
  const { tx } = buildZug(e);
  S.lanes = []; // dieser Test kann eine Spur ausgeben
  const id = await submit(tx, { kind: 'single' });
  log(`Zug gesendet: ${id}`);
  await waitFor([id], 'tBlock', 20000);
  await waitFor([id], 'tAccept', 20000);
  const p = S.pending.get(id);
  const res = {
    massZug: f.mass, minFeeSompi: f.minFee, priorityFeerate: f.rate, feeModeUsed: f.mode, feeZugSompi: S.feeZug, feeZugKas: kas(S.feeZug),
    fee300ZuegeKas: kas(S.feeZug * 300n),
    feeBuckets: f.est?.estimate ? { priority: f.est.estimate.priorityBucket?.feerate, normal: f.est.estimate.normalBuckets?.[0]?.feerate, low: f.est.estimate.lowBuckets?.[0]?.feerate } : null,
    txid: id, submitMs: r0(p.tSubmit - p.tSent), blockMs: p.tBlock ? r0(p.tBlock - p.tSent) : null, acceptMs: p.tAccept ? r0(p.tAccept - p.tSent) : null, error: p.error || null,
  };
  S.report.t3_cost = res;
  table('r3', [
    ['Mass pro Zug', `${res.massZug} g`],
    ['Gebühr pro Zug', `${res.feeZugKas} tKAS (${res.feeZugSompi} Sompi)`],
    ['Gebühr für 300 Züge (volle Runde)', `${res.fee300ZuegeKas} tKAS`],
    ['Feerate Priorität laut Node', `${res.priorityFeerate} Sompi/g`],
    ['Senden → vom Node angenommen', `${res.submitMs} ms`],
    ['Senden → im Block', res.blockMs == null ? 'nicht gesehen' : `${res.blockMs} ms`],
    ['Senden → angenommen (UTXO)', res.acceptMs == null ? 'nicht gesehen' : `${res.acceptMs} ms`],
  ]);
  badge('b3', res.blockMs != null ? 'ok' : 'bad', res.blockMs != null ? 'passt' : 'prüfen');
  log(`Test 3 fertig: Block nach ${res.blockMs} ms, angenommen nach ${res.acceptMs} ms.`);
}

// ---------- Test 4: Kette ----------
async function test4() {
  needConn(); badge('b4', 'run', 'läuft');
  await settle(); needFunds(SOMPI / 2n);
  if (!S.feeZug) await computeFee();
  let cur = plainEntry(largestUtxo());
  S.lanes = []; // dieser Test kann eine Spur ausgeben
  const ids = []; let error = null;
  for (let i = 0; i < 10; i++) {
    try {
      const { tx, out } = buildZug(cur);
      const id = await submit(tx, { kind: 'chain', parent: cur.outpoint.transactionId });
      ids.push(id); cur = outEntry(id, 0, out);
    } catch (err) { error = String(err?.message || err); log(`Kette abgebrochen bei Zug ${i + 1}: ${error}`); break; }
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
    totalMs: r0(totalMs), zuegePerSec: totalMs ? +((inBlock / totalMs) * 1000).toFixed(2) : null,
    distinctBlockDaa: new Set(ps.filter((p) => p.blockDaa).map((p) => p.blockDaa.toString())).size,
  };
  S.report.t4_chain = res;
  table('r4', [
    ['Gesendet / im Block', `${res.sent} / ${res.inBlock}`],
    ['Alle 10 beim Node abgegeben nach', `${res.submitAllMs} ms`],
    ['Abstand zwischen Kettengliedern (p50 / max)', `${res.hopMsP50 ?? '–'} / ${res.hopMsMax ?? '–'} ms`],
    ['Letzter Zug im Block nach', res.totalMs == null ? '–' : `${res.totalMs} ms`],
    ['Erreichte Züge pro Sekunde', res.zuegePerSec ?? '–'],
    ['Fehler', res.error || 'keine'],
  ]);
  badge('b4', res.inBlock === 10 ? 'ok' : 'bad', res.inBlock === 10 ? 'gemessen' : 'prüfen');
  log(`Test 4 fertig: ${res.inBlock}/10 im Block, ${res.zuegePerSec} Züge/s.`);
}

// ---------- Test 5: Spuren ----------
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
  // Die Storage Mass hängt von den Output-Beträgen ab, und die hängen von der Gebühr ab.
  // Deshalb iterieren, bis die Gebühr zur endgültigen Transaktion passt (plus 1 % Reserve).
  let fee = 0n, each = 0n, tx = null;
  for (let it = 0; it < 5; it++) {
    each = (amount - fee) / BigInt(n);
    tx = kaspa.createTransaction([entry], Array.from({ length: n }, () => ({ address: S.address, amount: each })), 0n, '', 1);
    const mass = kaspa.calculateTransactionMass(NET, tx, 1);
    if (mass > kaspa.maximumStandardTransactionMass()) throw new Error(`Aufteilen in ${n} wäre zu schwer (${mass} g).`);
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
  if (!S.feeZug) await computeFee();
  const e = plainEntry(largestUtxo());
  const plan = planSplit(e, Number($('maxLanes').value) || 40);
  if (!plan) throw new Error('Guthaben zu klein zum Aufteilen.');
  const r = await splitInto(e, plan.n, 'split');
  log(`Aufteilen in ${plan.n} Spuren gesendet (${r.id}), Gebühr ${kas(r.fee)} tKAS.`);
  await waitFor([r.id], 'tBlock', 20000);
  S.lanes = Array.from({ length: plan.n }, (_, i) => makeLane(i, outEntry(r.id, i, r.each)));
  S.report.t5_split = { ...(S.report.t5_split || {}), lanes: plan.n, laneKas: kas(r.each), splitMass: r.mass, splitFeeKas: kas(r.fee), totalSplitFeeKas: kas(r.fee) };
  table('r5', [['Spuren', plan.n], ['Betrag pro Spur', `${kas(r.each)} tKAS`], ['Mass / Gebühr Aufteilen', `${r.mass} g / ${kas(r.fee)} tKAS`]]);
}

async function doDouble() {
  needConn();
  if (!S.lanes.length) throw new Error('Erst aufteilen.');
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
  table('r5', [['Spuren', S.lanes.length], ['Betrag pro Spur', `${kas(S.lanes[0].entry.amount)} tKAS`], ['Gebühr Verdoppeln', `${kas(fees)} tKAS`]]);
  log(`Spuren verdoppelt: jetzt ${S.lanes.length}.`);
}

async function test5() {
  needConn();
  if (!S.lanes.length) throw new Error('Erst „Aufteilen“ drücken.');
  if (!S.feeZug) await computeFee();
  badge('b5', 'run', 'läuft');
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
        const { tx, out } = buildZug(lane.entry);
        const next = outEntry(tx.id, 0, out);
        lane.entry = next;
        lane.inflight++;
        ids.push(tx.id);
        // Pro Spur strikt nacheinander abgeben, sonst käme ein Kind vor seinem Elternteil beim Node an.
        lane.queue = lane.queue
          .then(() => submit(tx, { kind: 'burst', lane, parent }))
          .then(() => { lane.good = next; })
          .catch((err) => {
            errors++; lane.dead = true; lane.inflight = 0;
            lane.entry = lane.good || lane.start; // auf den letzten sicher abgegebenen Output zurücksetzen
            log(`Spur ${lane.i}: ${err?.message || err}`);
          });
      } catch (err) { errors++; lane.dead = true; log(`Spur ${lane.i}: ${err?.message || err}`); }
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
  // Wertung nach ADR 0012: alle bestätigten Züge im Fenster [Start, Ende + 20 DAA), gedeckelt auf 10 pro Sekunde Burst-Dauer.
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
    distinctDaa: perDaa.size, maxZuegeSameDaa: perDaa.size ? Math.max(...perDaa.values()) : 0,
    countableOldRule0006: countableOld,
    feeSpentKas: kas(S.feeZug * BigInt(ps.filter((p) => p.tSubmit).length)),
  };
  S.report.t5_burst = [...(S.report.t5_burst || []), res];
  // Nach dem Burst: Spuren mit Fehler starten beim nächsten Mal vom letzten sicher abgegebenen Output.
  S.lanes.forEach((l) => { l.dead = false; l.inflight = 0; l.start = l.entry; l.good = null; });
  table('r5', [
    ['Spuren / Kettentiefe', `${res.lanes} / ${res.depth}`],
    ['Gesendet / im Block', `${res.sent} / ${res.inBlock}`],
    ['Ausgelassen (keine freie Spur)', res.skippedTicks],
    ['Fehler', res.errors],
    ['Im Block pro Sekunde', res.inBlockPerSec],
    ['Zählbar nach ADR 0012 pro Sekunde', res.countablePerSec],
    ['Davon erst im Nachlauf / danach verloren', `${res.inGrace} / ${res.afterGrace}`],
    ['Verschiedene DAA-Scores / max. Züge in einem', `${res.distinctDaa} / ${res.maxZuegeSameDaa}`],
    ['Senden → Block (p50 / p95 / max)', `${res.latencyMsP50 ?? '–'} / ${res.latencyMsP95 ?? '–'} / ${res.latencyMsMax ?? '–'} ms`],
    ['Gebühren dieses Bursts', `${res.feeSpentKas} tKAS`],
  ]);
  const ok = res.countablePerSec >= 8;
  badge('b5', ok ? 'ok' : 'bad', ok ? `${res.countablePerSec}/s` : `${res.countablePerSec}/s`);
  log(`Test 5 fertig: ${res.inBlockPerSec} Züge/s im Block, ${res.countablePerSec}/s zählbar.`);
}

// ---------- Test 6: Auszahlung ----------
async function test6() {
  needConn(); badge('b6', 'run', 'läuft');
  const to = $('ret').value.trim();
  if (!to.startsWith('kaspatest:') || !kaspa.Address.validate(to)) throw new Error('Bitte eine gültige kaspatest:-Adresse angeben.');
  try { localStorage.setItem(RET_STORE, to); } catch { /* egal */ }
  await settle(20000);
  if (!S.utxos.length) throw new Error('Nichts auszuzahlen.');
  const entries = [...S.utxos].sort((a, b) => (BigInt(b.amount) > BigInt(a.amount) ? 1 : -1)).slice(0, 60).map(plainEntry);
  const total = entries.reduce((a, e) => a + BigInt(e.amount), 0n);
  const draft = kaspa.createTransaction(entries, [{ address: to, amount: total - 5_000_000n }], 0n, '', 1);
  const minFee = kaspa.calculateTransactionFee(NET, draft, 1);
  if (minFee == null) throw new Error('Auszahlung zu groß für eine Transaktion.');
  const tx = kaspa.createTransaction(entries, [{ address: to, amount: total - minFee }], 0n, '', 1);
  kaspa.updateTransactionMass(NET, tx, 1);
  kaspa.signTransaction(tx, [S.pk], false);
  const id = await submit(tx, { kind: 'sweep' });
  await waitFor([id], 'tBlock', 20000);
  const p = S.pending.get(id);
  try { localStorage.setItem(SWEEP_STORE, JSON.stringify({ txid: id, to, kas: kas(total - minFee), at: new Date().toISOString() })); } catch { /* egal */ }
  showLastSweep();
  const res = { inputs: entries.length, totalKas: kas(total), feeKas: kas(minFee), mass: kaspa.calculateTransactionMass(NET, tx, 1), txid: id, blockMs: p.tBlock ? r0(p.tBlock - p.tSent) : null, rest: S.utxos.length > 60 ? 'mehr als 60 UTXOs, bitte erneut auszahlen' : null };
  S.report.t6_sweep = res;
  S.lanes = [];
  table('r6', [['Inputs', res.inputs], ['Ausgezahlt', `${kas(total - minFee)} tKAS`], ['Gebühr', `${res.feeKas} tKAS`], ['Im Block nach', res.blockMs == null ? 'nicht gesehen' : `${res.blockMs} ms`], ['Hinweis', res.rest || '–']]);
  badge('b6', res.blockMs != null ? 'ok' : 'bad', res.blockMs != null ? 'passt' : 'prüfen');
  log(`Auszahlung gesendet: ${id}`);
  setTimeout(() => refreshUtxos().catch(() => {}), 2500);
}

// ---------- Start ----------
async function main() {
  $('ver').textContent = `${VERSION} · kaspa-wasm32-sdk v2.1.0`;
  S.report.env = { userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency ?? null, deviceMemoryGB: navigator.deviceMemory ?? null, screen: `${screen.width}x${screen.height}@${devicePixelRatio}` };
  log('Lade Kaspa-SDK (ca. 4,5 MB) …');
  const t0 = now();
  await kaspa.default('./kaspa/kaspa_bg.wasm');
  try { kaspa.initConsolePanicHook(); } catch { /* optional */ }
  S.report.sdkLoadMs = r0(now() - t0);
  log(`SDK geladen in ${S.report.sdkLoadMs} ms.`);
  loadKey();
  try { const r = localStorage.getItem(RET_STORE); if (r) $('ret').value = r; } catch { /* egal */ }
  showLastSweep();

  $('run1').onclick = () => guard($('run1'), test1);
  $('run2').onclick = () => guard($('run2'), test2);
  $('run3').onclick = () => guard($('run3'), test3);
  $('run4').onclick = () => guard($('run4'), test4);
  $('split').onclick = () => guard($('split'), doSplit);
  $('double').onclick = () => guard($('double'), doDouble);
  $('run5').onclick = () => guard($('run5'), test5);
  $('run6').onclick = () => guard($('run6'), test6);
  $('refresh').onclick = () => guard($('refresh'), async () => { needConn(); await refreshUtxos(); log(`Guthaben: ${kas(S.balance)} tKAS in ${S.utxos.length} UTXO(s).`); });
  $('copyAddr').onclick = async () => { try { await navigator.clipboard.writeText(S.address); log('Adresse kopiert.'); } catch { log('Kopieren nicht erlaubt. Bitte Adresse markieren.'); } };
  $('showKey').onclick = () => { const b = $('keyBox'); b.hidden = !b.hidden; b.textContent = b.hidden ? '' : S.pk.toString(); };
  $('newKey').onclick = () => guard($('newKey'), async () => {
    if (S.balance > 0n) throw new Error('Erst auszahlen, sonst ist das Guthaben weg.');
    const k = randomHex(32); try { localStorage.setItem(KEY_STORE, k); } catch { /* egal */ }
    if (S.connected) { try { await S.rpc.unsubscribeUtxosChanged([S.address]); } catch { /* egal */ } }
    setKey(k);
    if (S.connected) { await S.rpc.subscribeUtxosChanged([S.address]); await refreshUtxos(); }
    log('Neues Session-Wallet erzeugt.');
  });
  $('copyRep').onclick = async () => {
    saveReport();
    try { await navigator.clipboard.writeText($('report').value); $('copyMsg').textContent = 'Kopiert.'; }
    catch { $('report').select(); $('copyMsg').textContent = 'Bitte manuell kopieren (Text ist markiert).'; }
  };
  setInterval(gauges, 1000);
  saveReport();
  if (location.hash === '#debug') window.__spike = { S, kaspa, planSplit, buildZug, outEntry, computeFee, onBlock, onUtxos, onConnect, refreshUtxos, test3, test4, doSplit, doDouble, test5, test6 };
  await connect();
}

main().catch((err) => { log(`Start fehlgeschlagen: ${err?.message || err}`); console.error(err); });
