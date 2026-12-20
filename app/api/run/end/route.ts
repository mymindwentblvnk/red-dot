import { FieldValue } from '@google-cloud/firestore';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { verifyToken } from '@/lib/server/token';
import { checkSegment } from '@/lib/server/validate';
import { storeTrace, suspicion } from '@/lib/server/review';
import { getDb } from '@/lib/server/db';
import { addRuns, type PlayerDoc } from '@/lib/server/players';
import { MAX_GAP_MS, MAX_RUN_MS } from '@/lib/shared/protocol';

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

  // Only server time counts. The last segment counts if it is short
  // enough and its samples hold up; otherwise the run ends at the last
  // accepted heartbeat.
  const now = Date.now();
  const gap = now - t.last;
  let ms = t.last - t.t0;
  let reason: string | null = null;
  if (gap <= MAX_GAP_MS) {
    const seg = checkSegment(body.samples, t.prev, t.pos, gap, true);
    if (seg.ok) ms = now - t.t0;
    else reason = seg.reason;
  } else {
    reason = 'timeout';
  }
  ms = Math.min(ms, MAX_RUN_MS);
  storeTrace(t, t.n, now, gap, body.samples, t.prev, t.pos, true);
  const flags = suspicion(t.st);

  const db = getDb();
  const runRef = db.collection('runs').doc(t.sid);
  const playerRef = t.uid ? db.collection('players').doc(t.uid) : null;
  let previousBest = 0;
  try {
    await db.runTransaction(async (tx) => {
      const player = playerRef ? ((await tx.get(playerRef)).data() as PlayerDoc | undefined) : undefined;
      previousBest = player?.bestMs ?? 0;
      tx.create(runRef, {
        uid: t.uid,
        ms,
        beats: t.n,
        claimHash: t.uid ? null : t.ch,
        cut: reason,
        stats: t.st,
        flags,
        suspect: flags.length > 0,
        verdict: null,
        at: FieldValue.serverTimestamp(),
      });
      if (t.uid) addRuns(tx, db, t.uid, player, [ms]);
    });
  } catch (e) {
    if ((e as { code?: number }).code === 6) return json({ error: 'already-ended' }, 409);
    throw e;
  }
  return json({ sid: t.sid, ms, cut: reason, previousBest });
}
