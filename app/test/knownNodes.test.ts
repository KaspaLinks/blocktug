import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { knownNodeUrls, nodeCandidates, rememberNode } from '../src/chain/knownNodes';
import { stubLocalStorage } from './memoryStorage';

describe('Known nodes as a fallback (ADR 0030)', () => {
  beforeEach(() => stubLocalStorage());
  afterEach(() => vi.unstubAllGlobals());

  it('knows nodes for both networks, with the right path', () => {
    expect(knownNodeUrls('mainnet').every((u) => /^wss:\/\/[a-z0-9.-]+\/kaspa\/mainnet\/wrpc\/borsh$/.test(u))).toBe(true);
    expect(knownNodeUrls('testnet-10').every((u) => u.includes('/kaspa/testnet-10/'))).toBe(true);
    expect(knownNodeUrls('testnet-10').length).toBeGreaterThanOrEqual(4);
  });

  it('takes recently working ones first and leaves out excluded ones', () => {
    const [a, b] = knownNodeUrls('mainnet') as [string, string];
    rememberNode(b, 'mainnet');
    rememberNode(a, 'mainnet');
    const list = nodeCandidates([], 'mainnet');
    expect(list.slice(0, 2)).toEqual([a, b]);
    expect(new Set(list).size).toBe(list.length);
    expect(nodeCandidates([a], 'mainnet')).not.toContain(a);
  });

  it('only remembers wss addresses of the right network', () => {
    rememberNode('ws://evil.example/kaspa/mainnet/wrpc/borsh', 'mainnet');
    rememberNode('wss://x.example/kaspa/testnet-10/wrpc/borsh', 'testnet-10');
    expect(nodeCandidates([], 'mainnet')).not.toContain('ws://evil.example/kaspa/mainnet/wrpc/borsh');
    expect(nodeCandidates([], 'mainnet')).not.toContain('wss://x.example/kaspa/testnet-10/wrpc/borsh');
  });
});
