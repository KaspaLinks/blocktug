import { afterEach, describe, expect, it, vi } from 'vitest';
import { Broadcaster, NODE_SUBMIT_TIMEOUT_MS, type BroadcastNode } from '../src/chain/broadcast';

/** A simulated node: remembers what arrived in which order and answers after `delay` ms. */
function node(id: string, opts: { delay?: number; reject?: (tx: string) => string | null; hang?: boolean } = {}) {
  const got: string[] = [];
  const make = (tx: string): BroadcastNode => ({
    id,
    submit: () =>
      new Promise<string>((resolve, reject) => {
        got.push(tx);
        if (opts.hang) return;
        setTimeout(() => {
          const err = opts.reject?.(tx);
          if (err) reject(new Error(`${id}: ${err}`));
          else resolve(tx);
        }, opts.delay ?? 10);
      }),
  });
  return { got, make };
}

describe('Sending to several nodes (ADR 0026)', () => {
  afterEach(() => vi.useRealTimers());

  it('counts as accepted as soon as one node accepts', async () => {
    const b = new Broadcaster();
    const slow = node('a', { delay: 200 });
    const fast = node('b', { delay: 5 });
    const t0 = performance.now();
    await expect(b.send([slow.make('t1'), fast.make('t1')], { id: 't1', parents: [] })).resolves.toBe('t1');
    expect(performance.now() - t0).toBeLessThan(150);
    expect(slow.got).toEqual(['t1']);
  });

  it('rejects only when all reject, with the main node\'s error', async () => {
    const b = new Broadcaster();
    const a = node('a', { reject: () => 'orphan' });
    const c = node('c', { reject: () => 'already spent' });
    await expect(b.send([a.make('t1'), c.make('t1')], { id: 't1', parents: [] })).rejects.toThrow('a: orphan');
    const ok = node('d');
    await expect(b.send([a.make('t2'), ok.make('t2')], { id: 't2', parents: [] })).resolves.toBe('t2');
  });

  it('gives a node a child only once its parent is done there', async () => {
    const b = new Broadcaster();
    const fast = node('fast', { delay: 5 });
    const slow = node('slow', { delay: 120 });
    // Parent: fast accepts right away, slow takes long
    await b.send([fast.make('p'), slow.make('p')], { id: 'p', parents: [] });
    expect(slow.got).toEqual(['p']);
    // Child right after: to fast immediately, to slow only after the parent
    const child = b.send([fast.make('c'), slow.make('c')], { id: 'c', parents: ['p'] });
    await new Promise((r) => setTimeout(r, 20));
    expect(fast.got).toEqual(['p', 'c']);
    expect(slow.got).toEqual(['p']);
    await child;
    await new Promise((r) => setTimeout(r, 150));
    expect(slow.got).toEqual(['p', 'c']);
  });

  it('does not wait forever for a hanging node', async () => {
    vi.useFakeTimers();
    const b = new Broadcaster();
    const hung = node('hung', { hang: true });
    const sent = b.send([hung.make('t1')], { id: 't1', parents: [] });
    const check = expect(sent).rejects.toThrow(/did not answer/);
    await vi.advanceTimersByTimeAsync(NODE_SUBMIT_TIMEOUT_MS + 1);
    await check;
  });

  it('no node means no sending', async () => {
    await expect(new Broadcaster().send([], { id: 't', parents: [] })).rejects.toThrow(/No connection/);
  });
});
