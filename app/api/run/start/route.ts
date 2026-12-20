import { randomBytes, randomUUID } from 'node:crypto';
import { json, rejectBots } from '@/lib/server/http';
import { getUser } from '@/lib/server/auth';
import { signToken } from '@/lib/server/token';
import { hashSecret } from '@/lib/server/players';
import { LEGS, type Vec } from '@/lib/shared/protocol';

// the dot rests in the centre until the first heartbeat (drift starts later anyway)
const START_PATH: Vec[] = Array.from({ length: LEGS }, () => [0, 0]);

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
    from: [0, 0],
    path: START_PATH,
    ch: hashSecret(claimSecret),
  });
  return json({ token, claimSecret, from: [0, 0], path: START_PATH });
}
