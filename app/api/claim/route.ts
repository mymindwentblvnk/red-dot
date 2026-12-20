import { json, readJson, rejectBots } from '@/lib/server/http';
import { getUser } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { addRuns, hashSecret, type PlayerDoc } from '@/lib/server/players';

/** Moves runs played without an account to the signed-in player. */
export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  const user = await getUser(req);
  if (!user) return json({ error: 'unauthenticated' }, 401);
  let items: { sid: string; secret: string }[];
  try {
    const body = (await readJson(req, 32_000)) as { runs?: unknown };
    if (!Array.isArray(body.runs) || body.runs.length > 100) throw new Error();
    items = body.runs.filter(
      (r): r is { sid: string; secret: string } =>
        typeof r?.sid === 'string' && /^[0-9a-f-]{36}$/.test(r.sid) && typeof r?.secret === 'string' && r.secret.length < 100,
    );
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  if (items.length === 0) return json({ claimed: [] });

  const db = getDb();
  const claimed: string[] = [];
  await db.runTransaction(async (tx) => {
    claimed.length = 0;
    const refs = items.map((i) => db.collection('runs').doc(i.sid));
    const playerRef = db.collection('players').doc(user.uid);
    const [playerSnap, ...snaps] = await tx.getAll(playerRef, ...refs);
    const msList: number[] = [];
    snaps.forEach((snap, i) => {
      const run = snap.data();
      if (!run || run.uid !== null || run.claimHash !== hashSecret(items[i].secret)) return;
      tx.update(snap.ref, { uid: user.uid, claimHash: null });
      msList.push(run.ms as number);
      claimed.push(items[i].sid);
    });
    addRuns(tx, db, user.uid, playerSnap.data() as PlayerDoc | undefined, msList);
  });
  return json({ claimed });
}
