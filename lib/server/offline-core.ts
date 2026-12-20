/**
 * Offline runs. The app collects start permits (HMAC tokens, see token.ts)
 * while online, plays a run without the server and signs the result with a
 * key that never leaves the device (WebCrypto, non-extractable). Pure parts
 * here, kept free of server-only imports for tests.
 *
 * This keeps casual tampering out (edited values, replays, invented times).
 * It cannot stop someone who controls their own device: the clock and the
 * device key can be abused by a script. What bounds the damage: a permit
 * counts once, and a run can never be longer than the time since its permit
 * was issued.
 */
import { createHash, createPublicKey, verify } from 'node:crypto';
import { CLOCK_SLACK_MS, MAX_RUN_MS, OFFLINE_UPLOAD_WINDOW_MS } from '../shared/protocol';
import type { OfflineToken } from './token';

export type PubJwk = { kty: 'EC'; crv: 'P-256'; x: string; y: string };

export function parsePub(raw: unknown): PubJwk | null {
  const p = raw as Partial<PubJwk> | null;
  if (!p || p.kty !== 'EC' || p.crv !== 'P-256') return null;
  if (typeof p.x !== 'string' || typeof p.y !== 'string' || p.x.length > 64 || p.y.length > 64) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(p.x) || !/^[A-Za-z0-9_-]+$/.test(p.y)) return null;
  return { kty: 'EC', crv: 'P-256', x: p.x, y: p.y };
}

/** Thumbprint of a device key; the permit carries it so it only works with that key. */
export const kidOf = (p: PubJwk) => createHash('sha256').update(`${p.x}|${p.y}`).digest('base64url');

/** The exact text the device signs for a finished run. */
export const runPayload = (id: string, ms: number, startedAt: number, endedAt: number) =>
  `reddot-offline-v1|${id}|${ms}|${startedAt}|${endedAt}`;

/** ECDSA P-256 / SHA-256; WebCrypto signatures are the raw r||s form. */
export function verifySignature(pub: PubJwk, payload: string, sig: unknown): boolean {
  if (typeof sig !== 'string' || sig.length > 200) return false;
  try {
    const key = createPublicKey({ key: pub, format: 'jwk' });
    return verify('sha256', Buffer.from(payload), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url'));
  } catch {
    return false;
  }
}

export type OfflineRun = { ms: number; startedAt: number; endedAt: number };

/** Plausibility of a signed run against its permit. Returns why not, or null. Times in ms since epoch. */
export function checkOfflineRun(t: Pick<OfflineToken, 'iat' | 'exp'>, r: OfflineRun, now: number): string | null {
  const { ms, startedAt, endedAt } = r;
  if (![ms, startedAt, endedAt].every((n) => Number.isFinite(n))) return 'bad-run';
  if (!Number.isInteger(ms) || ms < 0 || ms > MAX_RUN_MS) return 'bad-run';
  if (now - t.iat > OFFLINE_UPLOAD_WINDOW_MS) return 'expired';
  // the run cannot be longer than the time since the permit was issued
  if (ms > now - t.iat + 5_000) return 'implausible';
  // the device clock must tell the same story as the run length
  if (Math.abs(endedAt - startedAt - ms) > 5_000) return 'implausible';
  if (startedAt < t.iat - CLOCK_SLACK_MS || startedAt > t.exp + CLOCK_SLACK_MS) return 'implausible';
  if (endedAt > now + CLOCK_SLACK_MS) return 'implausible';
  return null;
}
