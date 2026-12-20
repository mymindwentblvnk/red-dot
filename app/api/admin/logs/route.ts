import { json, readJson, rejectBots } from '@/lib/server/http';
import { getUser, isAdmin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';

/** Admin only: the diagnostic logs players have sent, newest first. */
export async function GET(req: Request) {
  if (!isAdmin(await getUser(req))) return json({ error: 'forbidden' }, 403);
  const snap = await getDb().collection('logs').orderBy('createdAt', 'desc').limit(50).get();
  return json({
    logs: snap.docs.map((d) => ({
      uid: d.id,
      name: (d.get('name') as string | null) ?? null,
      emoji: (d.get('emoji') as string | null) ?? null,
      at: d.get('createdAt')?.toMillis?.() ?? 0,
      text: (d.get('text') as string) ?? '',
    })),
  });
}

/** Admin only: deletes one log. */
export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  if (!isAdmin(await getUser(req))) return json({ error: 'forbidden' }, 403);
  let uid: string;
  try {
    const body = (await readJson(req)) as { uid?: unknown; action?: unknown };
    if (typeof body.uid !== 'string' || !/^[A-Za-z0-9]{1,128}$/.test(body.uid) || body.action !== 'delete') throw new Error();
    uid = body.uid;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  await getDb().collection('logs').doc(uid).delete();
  return json({ ok: true });
}
