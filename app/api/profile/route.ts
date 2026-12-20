import { FieldValue } from '@google-cloud/firestore';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { getUser, isAdmin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import type { PlayerDoc } from '@/lib/server/players';
import { boardRef, updateBoard } from '@/lib/server/board';
import { AVATARS, cleanName } from '@/lib/shared/protocol';

export async function GET(req: Request) {
  const user = await getUser(req);
  if (!user) return json({ error: 'unauthenticated' }, 401);
  const db = getDb();
  const p = (await db.collection('players').doc(user.uid).get()).data() as PlayerDoc | undefined;
  let rank: number | null = null;
  if (p?.bestMs) {
    const higher = await db.collection('players').where('bestMs', '>', p.bestMs).count().get();
    rank = higher.data().count + 1;
  }
  return json({
    name: p?.name ?? null,
    emoji: p?.emoji ?? null,
    bestMs: p?.bestMs ?? 0,
    runs: p?.runs ?? 0,
    totalMs: p?.totalMs ?? 0,
    rank,
    admin: isAdmin(user),
  });
}

/** Sets name and emoji. Names are unique, case-insensitively. */
export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  const user = await getUser(req);
  if (!user) return json({ error: 'unauthenticated' }, 401);
  let name: string | null, emoji: unknown;
  try {
    const body = (await readJson(req)) as { name?: unknown; emoji?: unknown };
    name = cleanName(body.name);
    emoji = body.emoji;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  if (!name) return json({ error: 'bad-name' }, 400);
  if (typeof emoji !== 'string' || !(AVATARS as readonly string[]).includes(emoji)) {
    return json({ error: 'bad-emoji' }, 400);
  }

  const db = getDb();
  const key = name.toLocaleLowerCase('de');
  try {
    await db.runTransaction(async (tx) => {
      const playerRef = db.collection('players').doc(user.uid);
      const nameRef = db.collection('names').doc(key);
      const [playerSnap, nameSnap, boardSnap] = await tx.getAll(playerRef, nameRef, boardRef(db));
      if (nameSnap.exists && nameSnap.get('uid') !== user.uid) throw new Error('name-taken');
      const old = playerSnap.get('name') as string | undefined;
      const oldKey = old?.toLocaleLowerCase('de');
      if (oldKey && oldKey !== key) tx.delete(db.collection('names').doc(oldKey));
      tx.set(nameRef, { uid: user.uid });
      tx.set(
        playerRef,
        {
          name,
          emoji,
          ...(playerSnap.exists ? {} : { bestMs: 0, runs: 0, totalMs: 0, createdAt: FieldValue.serverTimestamp() }),
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true },
      );
      // a new name or emoji shows on the leaderboard right away
      const p = playerSnap.data() as PlayerDoc | undefined;
      updateBoard(tx, db, boardSnap, { uid: user.uid, ...p, name, emoji: emoji as string });
    });
  } catch (e) {
    if ((e as Error).message === 'name-taken') return json({ error: 'name-taken' }, 409);
    throw e;
  }
  return json({ name, emoji });
}
