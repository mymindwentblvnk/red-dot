import { randomInt } from 'node:crypto';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { signToken, verifyToken } from '@/lib/server/token';
import { checkSegment, nextTarget } from '@/lib/server/validate';
import { addSegmentStats, storeTrace } from '@/lib/server/review';
import { BEAT_MS, MAX_GAP_MS, MAX_RUN_MS, MAX_STEP, driftAmplitude } from '@/lib/shared/protocol';

const rnd = () => randomInt(0, 2 ** 40) / 2 ** 40;

export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  let body: { token?: unknown; samples?: unknown };
  try {
    body = (await readJson(req)) as typeof body;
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

  const seg = checkSegment(body.samples, t.prev, t.pos, gap, false);
  storeTrace(t, t.n, now, gap, body.samples, t.prev, t.pos);
  if (!seg.ok) return json({ error: seg.reason }, 409);
  const moved = Math.hypot(t.pos[0] - t.prev[0], t.pos[1] - t.prev[1]) >= 0.08;

  const pos = nextTarget(t.pos, driftAmplitude(now - t.t0 + BEAT_MS), MAX_STEP, rnd);
  const token = signToken({ ...t, last: now, n: t.n + 1, prev: t.pos, pos, st: addSegmentStats(t.st, seg, moved) });
  return json({ token, prev: t.pos, pos, elapsed: now - t.t0 });
}
