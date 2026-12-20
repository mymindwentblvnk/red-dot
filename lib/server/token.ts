import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Vec } from '../shared/protocol';

/**
 * A run's state travels between client and server as an HMAC-signed token,
 * so heartbeats need no database writes. The client cannot alter it: any
 * change breaks the signature. Time in the token is always server time.
 */
export type RunToken = {
  v: 1;
  sid: string; // run id
  uid: string | null; // signed-in player at start, if any
  t0: number; // server time the run started
  last: number; // server time of the last accepted heartbeat
  n: number; // accepted heartbeats
  prev: Vec; // where the dot glides from in the current segment
  pos: Vec; // where the dot glides to in the current segment
  ch: string; // sha256 of the claim secret, lets an anonymous run be claimed later
  st: RunStats; // running signals for the cheat review
};

/** Counters gathered over a run; small enough to travel inside the token. */
export type RunStats = {
  seg: number; // segments with drift (the dot moved)
  tight: number; // drift segments with near-perfect tracking
  frozen: number; // samples where the dot glided but the finger stood still
  gliding: number; // samples where the dot glided
};

export const emptyStats = (): RunStats => ({ seg: 0, tight: 0, frozen: 0, gliding: 0 });

function secret(): Buffer {
  const s = process.env.RUN_SIGNING_SECRET;
  if (s && s.length >= 32) return Buffer.from(s, 'utf8');
  if (process.env.NODE_ENV !== 'production') return Buffer.from('dev-only-secret-not-for-production-use', 'utf8');
  throw new Error('RUN_SIGNING_SECRET is not configured');
}

const b64 = (b: Buffer) => b.toString('base64url');

export function signToken(t: RunToken, key: Buffer = secret()): string {
  const body = b64(Buffer.from(JSON.stringify(t), 'utf8'));
  const mac = b64(createHmac('sha256', key).update(body).digest());
  return `${body}.${mac}`;
}

export function verifyToken(raw: unknown, key: Buffer = secret()): RunToken | null {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  const [body, mac] = raw.split('.');
  if (!body || !mac) return null;
  const expected = createHmac('sha256', key).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as RunToken;
    return t.v === 1 ? t : null;
  } catch {
    return null;
  }
}
