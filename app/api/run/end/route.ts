import { FieldValue } from '@google-cloud/firestore';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { verifyToken } from '@/lib/server/token';
import { capByHeld, checkBeat } from '@/lib/server/validate';
import { getDb } from '@/lib/server/db';
import { addRuns, type PlayerDoc } from '@/lib/server/players';
import { boardRef, updateBoard } from '@/lib/server/board';
import { MAX_RUN_MS } from '@/lib/shared/protocol';

export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  let body: { token?: unknown; held?: unknown };
  try {
    body = (await readJson(req)) as typeof body;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  const t = verifyToken(body.token);
  if (!t) return json({ error: 'bad-token' }, 400);

  // Only server time counts. If the end comes too late after the last
  // heartbeat, the run ends at that heartbeat.
  const now = Date.now();
  const reason = checkBeat(t, now, true);
  let ms = reason === 'timeout' ? t.last - t.t0 : now - t.t0;
  ms = capByHeld(Math.min(ms, MAX_RUN_MS), body.held);

  const db = getDb();
  const runRef = db.collection('runs').doc(t.sid);
  const playerRef = t.uid ? db.collection('players').doc(t.uid) : null;
  let previousBest = 0;
  try {
    await db.runTransaction(async (tx) => {
      const player = playerRef ? ((await tx.get(playerRef)).data() as PlayerDoc | undefined) : undefined;
      previousBest = player?.bestMs ?? 0;
      // the board is only read when it can change: a new personal best of a named player
      const board = t.uid && player?.name && ms > previousBest ? await tx.get(boardRef(db)) : null;
      tx.create(runRef, {
        uid: t.uid,
        ms,
        beats: t.n,
        claimHash: t.uid ? null : t.ch,
        cut: reason,
        at: FieldValue.serverTimestamp(),
      });
      if (t.uid) addRuns(tx, db, t.uid, player, [ms]);
      if (t.uid && board) updateBoard(tx, db, board, { uid: t.uid, ...player, bestMs: ms });
    });
  } catch (e) {
    if ((e as { code?: number }).code === 6) return json({ error: 'already-ended' }, 409);
    throw e;
  }
  return json({ sid: t.sid, ms, cut: reason, previousBest });
}
