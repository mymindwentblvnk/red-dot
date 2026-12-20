import { randomUUID } from 'node:crypto';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { signToken } from '@/lib/server/token';
import { kidOf, parsePub } from '@/lib/server/offline-core';
import { OFFLINE_TOKENS, OFFLINE_TOKEN_TTL_MS } from '@/lib/shared/protocol';

/**
 * Hands out start permits for offline runs, bound to the device's public key.
 * No database access: a permit is only an HMAC-signed token.
 */
export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  let body: { pub?: unknown; count?: unknown };
  try {
    body = (await readJson(req)) as typeof body;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  const pub = parsePub(body.pub);
  if (!pub) return json({ error: 'bad-key' }, 400);
  const count = Math.min(OFFLINE_TOKENS, Math.max(1, Math.floor(Number(body.count) || 1)));
  const kid = kidOf(pub);
  const iat = Date.now();
  const tokens = Array.from({ length: count }, () => {
    const id = randomUUID();
    return { id, iat, token: signToken({ v: 2, id, iat, exp: iat + OFFLINE_TOKEN_TTL_MS, kid }) };
  });
  return json({ tokens });
}
