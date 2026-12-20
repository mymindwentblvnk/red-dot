import { randomInt } from 'node:crypto';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { signToken, verifyToken } from '@/lib/server/token';
import { checkSegment, nextPath } from '@/lib/server/validate';
import { BEAT_MS, LEG_MS, MAX_GAP_MS, MAX_RUN_MS, MAX_STEP, driftAmplitude } from '@/lib/shared/protocol';

const rnd = () => randomInt(0, 2 ** 40) / 2 ** 40;

export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  let body: { token?: unknown; samples?: unknown };
  try {
    body = (await readJson(req, 48_000)) as typeof body;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  const t = verifyToken(body.token);
  if (!t) return json({ error: 'bad-token' }, 400);

  const now = Date.now();
  const gap = now - t.last;
  if (gap > MAX_GAP_MS) return json({ error: 'timeout' }, 409);
  if (gap < BEAT_MS / 2) return json({ error: 'too-early' }, 409);
  if (now - t.t0 > MAX_RUN_MS) return json({ error: 'too-long' }, 409);

  const seg = checkSegment(body.samples, t.from, t.path, gap, false);
  if (!seg.ok) return json({ error: seg.reason }, 409);

  const from = t.path[t.path.length - 1];
  const path = nextPath(from, now - t.t0 + LEG_MS, driftAmplitude, MAX_STEP, rnd);
  const token = signToken({ ...t, last: now, n: t.n + 1, from, path });
  return json({ token, from, path, elapsed: now - t.t0 });
}
