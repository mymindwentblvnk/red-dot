import { FieldValue } from '@google-cloud/firestore';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { getUser, isAdmin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';

type Filter = 'suspect' | 'top' | 'recent';

/** Admin only: runs to review. */
export async function GET(req: Request) {
  if (!isAdmin(await getUser(req))) return json({ error: 'forbidden' }, 403);
  const filter = (new URL(req.url).searchParams.get('filter') ?? 'suspect') as Filter;
  const db = getDb();
  const runs = db.collection('runs');
  const q =
    filter === 'top'
      ? runs.orderBy('ms', 'desc')
      : filter === 'recent'
        ? runs.orderBy('at', 'desc')
        : runs.where('suspect', '==', true).orderBy('at', 'desc');
  const snap = await q.limit(100).get();

  const uids = [...new Set(snap.docs.map((d) => d.get('uid')).filter(Boolean))] as string[];
  const players = uids.length ? await db.getAll(...uids.map((u) => db.collection('players').doc(u))) : [];
  const who = new Map(players.map((p) => [p.id, { name: p.get('name') ?? null, emoji: p.get('emoji') ?? null }]));

  return json({
    runs: snap.docs.map((d) => {
      const r = d.data();
      return {
        sid: d.id,
        uid: r.uid ?? null,
        ...(who.get(r.uid) ?? { name: null, emoji: null }),
        ms: r.ms,
        beats: r.beats ?? 0,
        flags: r.flags ?? [],
        verdict: r.verdict ?? null,
        stats: r.stats ?? null,
        cut: r.cut ?? null,
        at: r.at?.toMillis?.() ?? null,
      };
    }),
  });
}

/** Admin only: rule on a run. A cheat no longer counts towards the player's best time. */
export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  if (!isAdmin(await getUser(req))) return json({ error: 'forbidden' }, 403);
  let sid: string, verdict: 'cheat' | 'ok';
  try {
    const body = (await readJson(req)) as { sid?: unknown; verdict?: unknown };
    if (typeof body.sid !== 'string' || !/^[0-9a-f-]{36}$/.test(body.sid)) throw new Error();
    if (body.verdict !== 'cheat' && body.verdict !== 'ok') throw new Error();
    sid = body.sid;
    verdict = body.verdict;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }

  const db = getDb();
  const ref = db.collection('runs').doc(sid);
  const run = await ref.get();
  if (!run.exists) return json({ error: 'not-found' }, 404);
  await ref.update({ verdict, suspect: verdict === 'cheat', reviewedAt: FieldValue.serverTimestamp() });

  // recompute the player's best from runs that are not ruled cheats
  const uid = run.get('uid') as string | null;
  let bestMs: number | null = null;
  if (uid) {
    const top = await db.collection('runs').where('uid', '==', uid).orderBy('ms', 'desc').limit(50).get();
    bestMs = top.docs.find((d) => d.get('verdict') !== 'cheat')?.get('ms') ?? 0;
    await db.collection('players').doc(uid).update({ bestMs, updatedAt: FieldValue.serverTimestamp() });
  }
  return json({ ok: true, bestMs });
}
