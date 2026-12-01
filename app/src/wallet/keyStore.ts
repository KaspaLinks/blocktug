// ADR 0005: the session wallet's key is stored in IndexedDB together with the return address,
// encrypted with a non-extractable WebCrypto key (AES-GCM).
// ADR 0014: after the payout the record stays for 30 days so late deposits still go back.

const DB_NAME = 'blocktug';
const DB_VERSION = 1;
const META = 'meta';
const SESSIONS = 'sessions';
const WRAP_KEY_ID = 'wrapKey';

export type SessionStatus = 'deposit' | 'active' | 'payout' | 'closed' | 'gift';

/**
 * A gift this browser funded (ADR 0040). The deposit of the session went into gift lanes at `laneAddress`.
 * The player key is derived from the session key, so the link can be rebuilt and the gift taken back.
 */
export interface StoredGift {
  /** The active game to resume once this separate deposit is finished. */
  playSessionId?: string;
  laneAddress?: string;
  floor?: string;
  maxPullFee?: string;
  maxReturnFee?: string;
  deadline?: string;
  senderName?: string;
}

export interface PayoutRecord {
  txIds: string[];
  /** Sompi as a decimal string (IndexedDB does not store BigInt reliably in all browsers). */
  amount: string;
  to: string;
  at: number;
}

export interface PendingSplit {
  txId: string;
  pullFee: string;
  refund: string;
  /** A signed gift split can be submitted again after a reload without creating another transaction. */
  signedTx?: string;
}

export interface StoredSession {
  id: string;
  network: string;
  address: string;
  returnAddress: string;
  iv: Uint8Array;
  cipher: ArrayBuffer;
  createdAt: number;
  status: SessionStatus;
  closedAt?: number;
  payout?: PayoutRecord;
  /** Stored before sending, so an interrupted setup stays verifiable. */
  pendingSplit?: PendingSplit;
  /** Player name when the session was created or after the last rename (ADR 0023). Missing in older sessions. */
  playerName?: string;
  /** Set when the session funds a gift instead of the player's own rounds (ADR 0040). */
  gift?: StoredGift;
}

let dbPromise: Promise<IDBDatabase> | null = null;
/** The open connection, so one closed by the browser is not used any further */
let currentDb: IDBDatabase | null = null;

function forget(db: IDBDatabase): void {
  if (currentDb === db) {
    currentDb = null;
    dbPromise = null;
  }
  try {
    db.close();
  } catch {
    // already closed
  }
}

/** Errors that mean: the connection is closed or is being closed. */
function isClosedError(err: unknown): boolean {
  if (err instanceof DOMException && err.name === 'InvalidStateError') return true;
  const msg = err instanceof Error ? err.message : String(err);
  return /clos|abort/i.test(msg);
}

/**
 * Runs a database action. iOS Safari closes the connection when the page has been in the background
 * (e.g. when switching to the wallet app): "The database connection is closing." Then reopen once and
 * retry. All actions here are built so that a retry does not create anything twice.
 */
async function withDb<T>(action: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openStore();
  try {
    return await action(db);
  } catch (err) {
    if (!isClosedError(err)) throw err;
    forget(db);
    return action(await openStore());
  }
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB error'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB error'));
  });
}

export function openStore(): Promise<IDBDatabase> {
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
      if (!db.objectStoreNames.contains(SESSIONS)) db.createObjectStore(SESSIONS, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // If the browser closes the connection by itself, reopen on the next access
      db.onclose = () => forget(db);
      db.onversionchange = () => forget(db);
      currentDb = db;
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('IndexedDB could not be opened.'));
    req.onblocked = () => reject(new Error('IndexedDB is blocked (another tab?).'));
  }).catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

/** Tests only: close the connection and forget it. */
export async function closeStore(): Promise<void> {
  if (!dbPromise) return;
  const db = await dbPromise.catch(() => null);
  db?.close();
  dbPromise = null;
  currentDb = null;
}

async function wrapKey(): Promise<CryptoKey> {
  const existing = await withDb((db) => request(db.transaction(META, 'readonly').objectStore(META).get(WRAP_KEY_ID)));
  if (existing instanceof CryptoKey) return existing;
  // extractable: false – the key cannot be read out of the browser, only used.
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  await withDb(async (db) => {
    const tx = db.transaction(META, 'readwrite');
    tx.objectStore(META).put(key, WRAP_KEY_ID);
    await done(tx);
  });
  return key;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function randomId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createStoredSession(input: {
  privateKeyHex: string;
  address: string;
  returnAddress: string;
  network: string;
  playerName?: string;
  gift?: StoredGift;
}): Promise<StoredSession> {
  const key = await wrapKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  // The address is additional data: a record cannot be decrypted with someone else's key.
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(input.address) },
    key,
    encoder.encode(input.privateKeyHex),
  );
  const session: StoredSession = {
    id: randomId(),
    network: input.network,
    address: input.address,
    returnAddress: input.returnAddress,
    iv,
    cipher,
    createdAt: Date.now(),
    status: 'deposit',
    ...(input.playerName ? { playerName: input.playerName } : {}),
    ...(input.gift ? { gift: input.gift } : {}),
  };
  // put with a fixed ID: a retry overwrites the same record
  await withDb(async (db) => {
    const tx = db.transaction(SESSIONS, 'readwrite');
    tx.objectStore(SESSIONS).put(session);
    await done(tx);
  });
  return session;
}

export async function decryptPrivateKey(session: StoredSession): Promise<string> {
  const key = await wrapKey();
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: session.iv as Uint8Array<ArrayBuffer>, additionalData: encoder.encode(session.address) },
    key,
    session.cipher,
  );
  return decoder.decode(plain);
}

export async function listStoredSessions(network: string): Promise<StoredSession[]> {
  const all = (await withDb((db) => request(db.transaction(SESSIONS, 'readonly').objectStore(SESSIONS).getAll()))) as StoredSession[];
  return all.filter((s) => s.network === network).sort((a, b) => a.createdAt - b.createdAt);
}

export async function updateStoredSession(id: string, patch: Partial<Omit<StoredSession, 'id'>>): Promise<StoredSession> {
  return withDb(async (db) => {
    const tx = db.transaction(SESSIONS, 'readwrite');
    const store = tx.objectStore(SESSIONS);
    const current = (await request(store.get(id))) as StoredSession | undefined;
    if (!current) throw new Error('Session not found.');
    const next = { ...current, ...patch, id };
    store.put(next);
    await done(tx);
    return next;
  });
}

export async function deleteStoredSession(id: string): Promise<void> {
  await withDb(async (db) => {
    const tx = db.transaction(SESSIONS, 'readwrite');
    tx.objectStore(SESSIONS).delete(id);
    await done(tx);
  });
}

/** Asks the browser not to delete the data when storage runs low. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
