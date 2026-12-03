import { IS_MAINNET, MAX_PULLS_PER_ROUND } from '../config';
import { kaspa } from '../kaspa/sdk';
import { toHex } from '../lib/format';
import { buildPullLog } from './pullLog';
import type { LastResult, RoundMode } from './game';
import { REFLEX_PENALTY_MS, REFLEX_TRIES, type ReflexResult } from './reflexRound';

const STORAGE_KEY = 'kasgames-round-reports';
const MAX_REPORT_AGE = 24 * 60 * 60 * 1000;

interface RoundReport {
  mode: 'tug' | 'gallery' | 'reflex' | 'blockhunt';
  startDaa: string;
  transactions: { id: string; blockMs: number | null }[];
  ranking?: { name: string; nonce: string; counted: number[] };
}

/** The game a ranked round commits to: Tug of War, Shooting Gallery, Reflex (ADR 0041) or Block Hunt (ADR 0042). */
export type RankedGame = RoundMode | 'reflex';

export function newRoundRanking(mode: RankedGame, name: string) {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const game = mode === 'gallery' || mode === 'reflex' || mode === 'blockhunt' ? mode : 'tug';
  const material = JSON.stringify(['KasGames leaderboard v1', game, name, nonce]);
  // Only the commitment goes into the transaction. The nickname is published by the score report.
  return { name, nonce, commitment: kaspa.sha256FromBinary(toHex(material)).toLowerCase().slice(0, 32) };
}

interface PendingReport {
  queuedAt: number;
  report: RoundReport;
  nextAttemptAt?: number;
  attempts?: number;
}

interface RoundRankRequest {
  mode: RoundReport['mode'];
  roundId: string;
  sessionHash: string;
  name: string;
  score: number;
}

export interface RoundRank {
  rank: number;
  score: number;
  verified: boolean;
}
export type RoundRankState = RoundRank | 'checking' | 'unavailable';

export interface CommunityStats {
  rounds: number;
  transactions: number;
  minerFeesSompi: string;
  averageBlockMs: number | null;
  blockSamples: number;
  since: string | null;
}

function readQueue(): PendingReport[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    if (Array.isArray(stored)) {
      return stored.filter((entry) => entry?.queuedAt >= Date.now() - MAX_REPORT_AGE && typeof entry?.report?.startDaa === 'string');
    }
  } catch {
    // The game can play without a persistent reporting queue.
  }
  return [];
}

let memoryQueue: PendingReport[] = [];

function readReports(): PendingReport[] {
  const pending = new Map<string, PendingReport>();
  for (const entry of [...readQueue(), ...memoryQueue]) {
    if (entry.queuedAt + MAX_REPORT_AGE >= Date.now()) pending.set(reportKey(entry.report), entry);
  }
  return [...pending.values()];
}

function reportKey(report: RoundReport): string {
  return `${report.mode}:${report.startDaa}:${report.ranking?.nonce ?? ''}`;
}

function nextRetry(entry: PendingReport): number {
  return entry.nextAttemptAt ?? entry.queuedAt;
}

function storeReports(reports: PendingReport[]): void {
  memoryQueue = reports;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(reports));
  } catch {
    // Keep reports from this tab in memory if storage is unavailable.
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
let wakeAt = 0;
let rateLimitedUntil = 0;
let sending = false;

export function resumeRoundReports(): void {
  if (!IS_MAINNET || sending) return;
  const pending = readReports();
  if (!pending.length) return;
  const scheduledFor = Math.max(Date.now(), rateLimitedUntil, Math.min(...pending.map(nextRetry)));
  if (timer !== null && wakeAt <= scheduledFor) return;
  if (timer !== null) clearTimeout(timer);
  wakeAt = scheduledFor;
  timer = setTimeout(() => {
    timer = null;
    void flushReport();
  }, scheduledFor - Date.now());
}

async function flushReport(): Promise<void> {
  const [entry] = readReports()
    .filter((pending) => nextRetry(pending) <= Date.now())
    .sort((a, b) => nextRetry(a) - nextRetry(b));
  if (!entry || sending) return;
  sending = true;
  let delay = 30_000;
  let remove = false;
  try {
    const response = await fetch('/api/kasgames/rounds', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(entry.report),
      keepalive: true,
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 200 || response.status === 400) {
      remove = true;
    } else if (response.status === 202) {
      delay = [3000, 6000, 12_000][entry.attempts ?? 0] ?? delay;
    } else if (response.status === 429 || response.status === 503) {
      const retryAfter = response.headers.get('Retry-After');
      if (retryAfter && /^\d+$/.test(retryAfter)) delay = Math.max(1000, Number(retryAfter) * 1000);
      if (response.status === 429) rateLimitedUntil = Date.now() + delay;
    }
  } catch {
    // Retry an unavailable indexer without affecting the game.
  } finally {
    sending = false;
    const remaining = readReports().filter(({ report }) => reportKey(report) !== reportKey(entry.report));
    if (!remove && entry.queuedAt + MAX_REPORT_AGE >= Date.now()) {
      remaining.push({ ...entry, attempts: (entry.attempts ?? 0) + 1, nextAttemptAt: Date.now() + delay });
    }
    storeReports(remaining);
    resumeRoundReports();
  }
}

export function reportMainnetRound(result: LastResult, address: string, ranking?: ReturnType<typeof newRoundRanking>): RoundRankRequest | undefined {
  if (!IS_MAINNET) return;
  const entries = buildPullLog(result).transactions.filter((entry) => entry.submitted).slice(0, MAX_PULLS_PER_ROUND);
  const transactions = entries.map((entry) => ({
    id: entry.txId,
    blockMs: entry.blockMs !== null && entry.blockMs <= 120_000 ? Math.round(entry.blockMs) : null,
  }));
  if (!transactions.length) return;
  const report: RoundReport = {
    mode: result.mode === 'gallery' || result.mode === 'blockhunt' ? result.mode : 'tug',
    startDaa: result.window.start.toString(),
    transactions,
  };
  if (ranking && !result.interrupted) {
    const counted = entries.flatMap((entry, index) => entry.status === 'counted' || entry.status === 'grace' ? [index] : []);
    report.ranking = { name: ranking.name, nonce: ranking.nonce, counted };
  }
  return queueReport(report, address, result.hunt?.score.points ?? result.gallery?.score.points ?? result.score.counted, ranking);
}

function queueReport(report: RoundReport, address: string, score: number, ranking?: ReturnType<typeof newRoundRanking>): RoundRankRequest | undefined {
  storeReports([...readReports(), { queuedAt: Date.now(), report }].slice(-24));
  resumeRoundReports();
  if (!report.ranking || !ranking) return;
  const sessionHash = kaspa.sha256FromBinary(toHex(`kasgames:session:${address}`)).toLowerCase();
  const roundId = kaspa.sha256FromBinary(toHex(`${sessionHash}:${ranking.commitment}:${report.mode}`)).toLowerCase();
  return { mode: report.mode, roundId, sessionHash, name: ranking.name, score };
}

export async function fetchRoundRank(request: RoundRankRequest): Promise<RoundRank | null> {
  try {
    const response = await fetch('/api/kasgames/leaderboards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return null;
    const result = await response.json() as RoundRank;
    return Number.isSafeInteger(result.rank) && result.rank > 0 &&
      Number.isSafeInteger(result.score) && result.score >= 0 &&
      typeof result.verified === 'boolean' ? result : null;
  } catch {
    return null;
  }
}

/**
 * Reflex (ADR 0041): every valid tap is one transaction. The ranking lists all of them;
 * Kaspa Links reads each reaction from its payload and counts the missing tries as 1,000 ms.
 */
export function reportReflexRound(result: ReflexResult, startDaa: bigint, address: string, ranking?: ReturnType<typeof newRoundRanking>): RoundRankRequest | undefined {
  if (!IS_MAINNET) return;
  const taps = result.tries.flatMap(({ txId, error, reactionMs, blockMs }) => {
    if (txId === null || reactionMs === null || error !== null) return [];
    return [{ id: txId, blockMs: blockMs !== null && blockMs <= 120_000 ? Math.round(blockMs) : null, reactionMs }];
  }).slice(0, REFLEX_TRIES);
  const transactions = taps.map(({ id, blockMs }) => ({ id, blockMs }));
  if (!transactions.length) return;
  const report: RoundReport = { mode: 'reflex', startDaa: startDaa.toString(), transactions };
  if (ranking) report.ranking = { name: ranking.name, nonce: ranking.nonce, counted: transactions.map((_, index) => index) };
  const sum = taps.reduce((total, tap) => total + tap.reactionMs, 0);
  const score = Math.round((sum + (REFLEX_TRIES - taps.length) * REFLEX_PENALTY_MS) / REFLEX_TRIES);
  return queueReport(report, address, score, ranking);
}

export async function fetchCommunityStats(): Promise<CommunityStats | null> {
  try {
    const response = await fetch('/api/kasgames/stats', { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return null;
    const stats = await response.json() as CommunityStats;
    if (!Number.isSafeInteger(stats.rounds) || stats.rounds < 0 ||
      !Number.isSafeInteger(stats.transactions) || stats.transactions < 0 ||
      !Number.isSafeInteger(stats.blockSamples) || stats.blockSamples < 0 ||
      typeof stats.minerFeesSompi !== 'string' || !/^\d+$/.test(stats.minerFeesSompi) ||
      (stats.averageBlockMs !== null && !Number.isFinite(stats.averageBlockMs)) ||
      (stats.since !== null && !Number.isFinite(Date.parse(stats.since)))) return null;
    return stats;
  } catch {
    return null;
  }
}
