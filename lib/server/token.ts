import { createHmac, timingSafeEqual } from 'node:crypto';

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
  ch: string; // sha256 of the claim secret, lets an anonymous run be claimed later
};

/**
 * A start permit for a run played without a connection. The app collects a few
 * while online. The run id is `id`; `kid` ties the permit to the device key
 * that signs the finished run (see offline-core.ts).
 */
export type OfflineToken = {
  v: 2;
  id: string; // becomes the run id, so a permit counts once
  iat: number; // server time of issue
  exp: number; // the app discards the permit after this
  kid: string; // thumbprint of the device's public key
};

function secret(): Buffer {
  const s = process.env.RUN_SIGNING_SECRET;
  if (s && s.length >= 32) return Buffer.from(s, 'utf8');
  if (process.env.NODE_ENV !== 'production') return Buffer.from('dev-only-secret-not-for-production-use', 'utf8');
  throw new Error('RUN_SIGNING_SECRET is not configured');
}

const b64 = (b: Buffer) => b.toString('base64url');

export function signToken(t: RunToken | OfflineToken, key: Buffer = secret()): string {
  const body = b64(Buffer.from(JSON.stringify(t), 'utf8'));
  const mac = b64(createHmac('sha256', key).update(body).digest());
  return `${body}.${mac}`;
}

function unseal(raw: unknown, key: Buffer): { v?: number } | null {
  if (typeof raw !== 'string' || raw.length > 2048) return null;
  const [body, mac] = raw.split('.');
  if (!body || !mac) return null;
  const expected = createHmac('sha256', key).update(body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { v?: number };
  } catch {
    return null;
  }
}

export function verifyToken(raw: unknown, key: Buffer = secret()): RunToken | null {
  const t = unseal(raw, key);
  return t?.v === 1 ? (t as RunToken) : null;
}

export function verifyOfflineToken(raw: unknown, key: Buffer = secret()): OfflineToken | null {
  const t = unseal(raw, key);
  return t?.v === 2 ? (t as OfflineToken) : null;
}
