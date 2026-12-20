import { json, readJson, rejectBots } from '@/lib/server/http';
import { signToken, verifyToken } from '@/lib/server/token';
import { checkBeat } from '@/lib/server/validate';

export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  let body: { token?: unknown };
  try {
    body = (await readJson(req)) as typeof body;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  const t = verifyToken(body.token);
  if (!t) return json({ error: 'bad-token' }, 400);

  const now = Date.now();
  const reason = checkBeat(t, now, false);
  if (reason) return json({ error: reason }, 409);

  const token = signToken({ ...t, last: now, n: t.n + 1 });
  return json({ token, elapsed: now - t.t0 });
}
