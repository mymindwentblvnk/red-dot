import { FieldValue } from '@google-cloud/firestore';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { getUser } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import type { PlayerDoc } from '@/lib/server/players';

export const LOG_MAX_CHARS = 150_000;

/**
 * A player sends their on-device diagnostic log (Menu > Protokoll) to the
 * admin. One document per player, `logs/{uid}`: a new send replaces the old
 * one, so this cannot grow without bound. Signed-in players only.
 */
export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  const user = await getUser(req);
  if (!user) return json({ error: 'unauthenticated' }, 401);
  let text: unknown;
  try {
    text = ((await readJson(req, LOG_MAX_CHARS * 2)) as { text?: unknown }).text;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  if (typeof text !== 'string' || text.length < 10) return json({ error: 'bad-request' }, 400);
  const db = getDb();
  const p = (await db.collection('players').doc(user.uid).get()).data() as PlayerDoc | undefined;
  await db.collection('logs').doc(user.uid).set({
    text: text.slice(0, LOG_MAX_CHARS),
    name: p?.name ?? null,
    emoji: p?.emoji ?? null,
    createdAt: FieldValue.serverTimestamp(),
  });
  return json({ ok: true });
}
