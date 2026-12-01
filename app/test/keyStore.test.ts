import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  createStoredSession,
  decryptPrivateKey,
  deleteStoredSession,
  listStoredSessions,
  openStore,
  updateStoredSession,
} from '../src/wallet/keyStore';

const key = 'ab'.repeat(32);

describe('Key store (ADR 0005)', () => {
  it('stores encrypted and decrypts again', async () => {
    const s = await createStoredSession({ privateKeyHex: key, address: 'kaspatest:a', returnAddress: 'kaspatest:r', network: 'testnet-10' });
    expect(s.status).toBe('deposit');
    expect(new TextDecoder().decode(s.cipher)).not.toContain(key);
    const [loaded] = await listStoredSessions('testnet-10');
    expect(loaded?.id).toBe(s.id);
    expect(await decryptPrivateKey(loaded!)).toBe(key);
  });

  it('remembers the session\'s player name (ADR 0023)', async () => {
    const s = await createStoredSession({ privateKeyHex: key, address: 'kaspatest:n', returnAddress: 'kaspatest:r', network: 'name-net', playerName: 'Satoshi' });
    expect(s.playerName).toBe('Satoshi');
    await updateStoredSession(s.id, { playerName: 'Kev' });
    expect((await listStoredSessions('name-net'))[0]?.playerName).toBe('Kev');
    const old = await createStoredSession({ privateKeyHex: key, address: 'kaspatest:o', returnAddress: 'kaspatest:r', network: 'name-net-2' });
    expect('playerName' in old).toBe(false);
  });

  it('reopens the database when the browser has closed the connection (iOS Safari in the background)', async () => {
    const db = await openStore();
    db.close(); // like Safari: the connection is closed, but the app still holds it
    let name = '';
    try {
      db.transaction('sessions', 'readonly');
    } catch (err) {
      name = (err as DOMException).name;
    }
    expect(name).toBe('InvalidStateError'); // Safari: "The database connection is closing."
    const s = await createStoredSession({ privateKeyHex: key, address: 'kaspatest:z', returnAddress: 'kaspatest:r', network: 'reopen-net', playerName: 'Red Kev' });
    expect(await decryptPrivateKey(s)).toBe(key);
    (await openStore()).close();
    await updateStoredSession(s.id, { status: 'active' });
    (await openStore()).close();
    const [loaded] = await listStoredSessions('reopen-net');
    expect(loaded).toMatchObject({ id: s.id, status: 'active', playerName: 'Red Kev' });
    expect(await listStoredSessions('reopen-net')).toHaveLength(1);
  });

  it('binds the key to the address', async () => {
    const s = await createStoredSession({ privateKeyHex: key, address: 'kaspatest:b', returnAddress: 'kaspatest:r', network: 'testnet-10' });
    await expect(decryptPrivateKey({ ...s, address: 'kaspatest:fremd' })).rejects.toThrow();
  });

  it('the storage key is not extractable', async () => {
    const req = indexedDB.open('blocktug', 1);
    const db = await new Promise<IDBDatabase>((resolve) => (req.onsuccess = () => resolve(req.result)));
    const get = db.transaction('meta').objectStore('meta').get('wrapKey');
    const wrap = await new Promise<CryptoKey>((resolve) => (get.onsuccess = () => resolve(get.result)));
    expect(wrap.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', wrap)).rejects.toThrow();
  });

  it('updates, separates by network and deletes', async () => {
    const s = await createStoredSession({ privateKeyHex: key, address: 'kaspatest:c', returnAddress: 'kaspatest:r', network: 'testnet-10' });
    await updateStoredSession(s.id, { status: 'closed', closedAt: 5 });
    expect((await listStoredSessions('testnet-10')).find((x) => x.id === s.id)?.status).toBe('closed');
    expect(await listStoredSessions('mainnet')).toEqual([]);
    await deleteStoredSession(s.id);
    expect((await listStoredSessions('testnet-10')).some((x) => x.id === s.id)).toBe(false);
  });
});
