import { FieldValue } from '@google-cloud/firestore';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { getUser, isAdmin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { rebuildBoard } from '@/lib/server/board';
import { deleteAuthAccount, deletePlayerData } from '@/lib/server/delete-user';

/** Admin only: every player, including hidden ones, plus totals. */
export async function GET(req: Request) {
  if (!isAdmin(await getUser(req))) return json({ error: 'forbidden' }, 403);
  const db = getDb();
  const [snap, players, runs] = await Promise.all([
    db.collection('players').orderBy('bestMs', 'desc').limit(300).get(),
    db.collection('players').count().get(),
    db.collection('runs').count().get(),
  ]);
  return json({
    totals: { players: players.data().count, runs: runs.data().count },
    players: snap.docs.map((d) => {
      const p = d.data();
      return {
        uid: d.id,
        name: (p.name as string) ?? null,
        emoji: (p.emoji as string) ?? null,
        bestMs: (p.bestMs as number) ?? 0,
        runs: (p.runs as number) ?? 0,
        offlineRuns: (p.offlineRuns as number) ?? 0,
        banned: p.banned === true,
      };
    }),
  });
}

type Action = 'ban' | 'unban' | 'reset-name' | 'reset-best' | 'delete';

/** Admin only: acts on one player. */
export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  if (!isAdmin(await getUser(req))) return json({ error: 'forbidden' }, 403);
  const admin = await getUser(req);
  let uid: string, action: Action;
  try {
    const body = (await readJson(req)) as { uid?: unknown; action?: unknown };
    if (typeof body.uid !== 'string' || !/^[A-Za-z0-9]{1,128}$/.test(body.uid)) throw new Error();
    if (!['ban', 'unban', 'reset-name', 'reset-best', 'delete'].includes(body.action as string)) throw new Error();
    uid = body.uid;
    action = body.action as Action;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }

  const db = getDb();
  const ref = db.collection('players').doc(uid);

  if (action === 'delete') {
    // the admin cannot delete themselves by accident
    if (uid === admin?.uid) return json({ error: 'self' }, 400);
    if (!(await ref.get()).exists) return json({ error: 'not-found' }, 404);
    const removed = await deletePlayerData(db, uid);
    await rebuildBoard(db);
    // the sign-in account last: when that is not allowed, the data is gone all the same
    const account = await deleteAuthAccount(uid);
    return json({ ok: true, account, removed });
  }

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw Object.assign(new Error('not-found'), { status: 404 });
    const at = FieldValue.serverTimestamp();
    if (action === 'ban') tx.update(ref, { banned: true, bannedAt: at });
    if (action === 'unban') tx.update(ref, { banned: false, bannedAt: null });
    if (action === 'reset-best') tx.update(ref, { bestMs: 0, updatedAt: at });
    if (action === 'reset-name') {
      // the player has to pick a new name and emoji on their next visit
      const name = snap.get('name') as string | undefined;
      if (name) tx.delete(db.collection('names').doc(name.toLocaleLowerCase('de')));
      tx.update(ref, { name: FieldValue.delete(), emoji: FieldValue.delete(), updatedAt: at });
    }
  }).catch((e) => {
    if ((e as { status?: number }).status === 404) return 'not-found';
    throw e;
  });
  // someone just outside the top 100 may move up, so rebuild instead of patching
  await rebuildBoard(db);
  return json({ ok: true });
}
