import { randomBytes, randomUUID } from 'node:crypto';
import { json, rejectBots } from '@/lib/server/http';
import { getUser } from '@/lib/server/auth';
import { emptyStats, signToken } from '@/lib/server/token';
import { hashSecret } from '@/lib/server/players';

export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  const user = await getUser(req);
  const now = Date.now();
  const claimSecret = randomBytes(24).toString('base64url');
  const token = signToken({
    v: 1,
    sid: randomUUID(),
    uid: user?.uid ?? null,
    t0: now,
    last: now,
    n: 0,
    prev: [0, 0],
    pos: [0, 0],
    ch: hashSecret(claimSecret),
    st: emptyStats(),
  });
  return json({ token, claimSecret, prev: [0, 0], pos: [0, 0] });
}
