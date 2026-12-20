'use client';
/**
 * Offline play. While online the app collects a few start permits from the
 * server; without a connection a run starts with one of them, is timed on the
 * device and signed with a key that never leaves it (WebCrypto, kept in
 * IndexedDB, not extractable). The signed run waits in a queue and is uploaded
 * as soon as there is a connection. See lib/server/offline-core.ts for what
 * this does and does not protect.
 */
import { api } from './api';
import { OFFLINE_TOKENS, OFFLINE_TOKEN_TTL_MS } from '../shared/protocol';
import { dlog } from './debuglog';

const POOL = 'reddot.offtokens.v1';
const PENDING = 'reddot.offruns.v1';
/** Permits older than this are replaced when the app is online, so they stay fresh. */
const REFRESH_AFTER_MS = 24 * 60 * 60 * 1000;

export type Permit = { token: string; id: string; iat: number };
export type PendingRun = { token: string; id: string; ms: number; startedAt: number; endedAt: number; sig: string; secret: string };

const read = <T>(key: string): T[] => {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
const write = (key: string, v: unknown[]) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full or blocked */
  }
};

/* ---------- the device key ---------- */

type DeviceKey = { priv: CryptoKey; pub: { kty: string; crv: string; x: string; y: string } };
let keyPromise: Promise<DeviceKey | null> | null = null;

const idb = <T>(run: (store: IDBObjectStore) => IDBRequest<T>, mode: IDBTransactionMode): Promise<T> =>
  new Promise((resolve, reject) => {
    const open = indexedDB.open('reddot', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('keys');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = run(open.result.transaction('keys', mode).objectStore('keys'));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    };
  });

/** The device's signing key; created on first use. Null where WebCrypto or IndexedDB is missing. */
export function deviceKey(): Promise<DeviceKey | null> {
  keyPromise ??= (async () => {
    try {
      if (!globalThis.crypto?.subtle || !globalThis.indexedDB) return null;
      const stored = (await idb((s) => s.get('device'), 'readonly')) as DeviceKey | undefined;
      if (stored?.priv && stored.pub) return stored;
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify']);
      const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
      const key: DeviceKey = { priv: pair.privateKey, pub: { kty: jwk.kty!, crv: jwk.crv!, x: jwk.x!, y: jwk.y! } };
      await idb((s) => s.put(key, 'device'), 'readwrite');
      return key;
    } catch (e) {
      dlog('device key failed', (e as Error).name);
      keyPromise = null;
      return null;
    }
  })();
  return keyPromise;
}

const b64url = (buf: ArrayBuffer) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/* ---------- permits ---------- */

const valid = (p: Permit, now = Date.now()) => now - p.iat < OFFLINE_TOKEN_TTL_MS && p.iat <= now + 15 * 60 * 1000;

export const permitCount = () => read<Permit>(POOL).filter((p) => valid(p)).length;

/** Takes the newest valid permit, or null. Used when a run has to start without the server. */
/** Puts an unused permit back (e.g. the run was too short to count). */
export function returnPermit(p: Permit): void {
  const pool = read<Permit>(POOL).filter((x) => valid(x) && x.id !== p.id);
  write(POOL, [...pool, p].slice(-OFFLINE_TOKENS));
}

export function takePermit(): Permit | null {
  const pool = read<Permit>(POOL).filter((p) => valid(p));
  const p = pool.sort((a, b) => a.iat - b.iat).pop() ?? null;
  write(POOL, pool);
  return p;
}

let refilling = false;
let lastTry = 0;

/** Tops the permits up to OFFLINE_TOKENS and replaces old ones. Quietly does nothing offline. */
export async function refillPermits(): Promise<void> {
  if (refilling || navigator.onLine === false) return;
  const now = Date.now();
  let pool = read<Permit>(POOL).filter((p) => valid(p, now));
  const fresh = pool.filter((p) => now - p.iat < REFRESH_AFTER_MS);
  const need = OFFLINE_TOKENS - fresh.length;
  if (need <= 0) return;
  // not more than every 5 minutes, unless there are none left
  if (now - lastTry < (fresh.length ? 5 * 60_000 : 30_000)) return;
  lastTry = now;
  refilling = true;
  try {
    const key = await deviceKey();
    if (!key) return;
    const { tokens } = await api.offlineTokens(key.pub, need);
    pool = [...fresh, ...tokens.map(({ token, id, iat }) => ({ token, id, iat }))].slice(-OFFLINE_TOKENS);
    write(POOL, pool);
    dlog('permits refilled', { now: pool.length });
  } catch (e) {
    dlog('permits failed', { status: (e as { status?: number }).status });
  } finally {
    refilling = false;
  }
}

/* ---------- finished runs ---------- */

const payload = (id: string, ms: number, a: number, b: number) => `reddot-offline-v1|${id}|${ms}|${a}|${b}`;

/** Signs a finished offline run and puts it in the upload queue. Returns the claim secret for anonymous play. */
export async function queueRun(p: Permit, ms: number, startedAt: number, endedAt: number): Promise<void> {
  const key = await deviceKey();
  if (!key) throw new Error('no-key');
  const sig = b64url(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.priv, new TextEncoder().encode(payload(p.id, ms, startedAt, endedAt))));
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const secret = b64url(bytes.buffer);
  write(PENDING, [...read<PendingRun>(PENDING), { token: p.token, id: p.id, ms, startedAt, endedAt, sig, secret }]);
  dlog('offline run queued', { ms });
}

export const pendingCount = () => read<PendingRun>(PENDING).length;

export type Uploaded = { id: string; ms: number; secret: string };
let flushing = false;

/** Uploads queued runs, oldest first. Stops at the first connection problem; drops runs the server refuses for good. */
export async function flushPending(): Promise<Uploaded[]> {
  if (flushing || navigator.onLine === false) return [];
  flushing = true;
  const done: Uploaded[] = [];
  try {
    const key = await deviceKey();
    for (const run of read<PendingRun>(PENDING)) {
      if (!key) break;
      try {
        await api.offlineRun({ token: run.token, pub: key.pub, ms: run.ms, startedAt: run.startedAt, endedAt: run.endedAt, sig: run.sig, claimSecret: run.secret });
        done.push({ id: run.id, ms: run.ms, secret: run.secret });
      } catch (e) {
        const status = (e as { status?: number }).status;
        const why = (e as Error).message;
        dlog('offline upload failed', { status, why });
        // no answer, server trouble or too many requests: try again later
        if (status === undefined || status >= 500 || status === 429 || status === 408) break;
        // 409: it is already stored. Anything else 4xx will never work: drop it.
      }
      write(PENDING, read<PendingRun>(PENDING).filter((r) => r.id !== run.id));
    }
  } finally {
    flushing = false;
  }
  return done;
}
