import { FieldValue } from '@google-cloud/firestore';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { getUser } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { verifyOfflineToken } from '@/lib/server/token';
import { checkOfflineRun, kidOf, parsePub, runPayload, verifySignature } from '@/lib/server/offline-core';
import { addRuns, hashSecret, type PlayerDoc } from '@/lib/server/players';
import { boardRef, updateBoard } from '@/lib/server/board';

/**
 * Uploads a run that was played without a connection: the signed permit, the
 * device's public key and a signature over the result. The run goes into the
 * same places as an online run, marked `offline: true`.
 */
export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  let b: { token?: unknown; pub?: unknown; ms?: unknown; startedAt?: unknown; endedAt?: unknown; sig?: unknown; claimSecret?: unknown };
  try {
    b = (await readJson(req)) as typeof b;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  const t = verifyOfflineToken(b.token);
  if (!t) return json({ error: 'bad-token' }, 400);
  const pub = parsePub(b.pub);
  if (!pub || kidOf(pub) !== t.kid) return json({ error: 'bad-key' }, 400);
  const ms = Number(b.ms);
  const startedAt = Number(b.startedAt);
  const endedAt = Number(b.endedAt);
  if (!verifySignature(pub, runPayload(t.id, ms, startedAt, endedAt), b.sig)) return json({ error: 'bad-signature' }, 400);
  const now = Date.now();
  const bad = checkOfflineRun(t, { ms, startedAt, endedAt }, now);
  if (bad) return json({ error: bad }, 422);

  const user = await getUser(req);
  const uid = user?.uid ?? null;
  const secret = typeof b.claimSecret === 'string' && b.claimSecret.length >= 16 && b.claimSecret.length < 100 ? b.claimSecret : null;
  if (!uid && !secret) return json({ error: 'bad-request' }, 400);

  const db = getDb();
  const runRef = db.collection('runs').doc(t.id);
  const playerRef = uid ? db.collection('players').doc(uid) : null;
  let previousBest = 0;
  try {
    await db.runTransaction(async (tx) => {
      const player = playerRef ? ((await tx.get(playerRef)).data() as PlayerDoc | undefined) : undefined;
      previousBest = player?.bestMs ?? 0;
      const board = uid && player?.name && ms > previousBest ? await tx.get(boardRef(db)) : null;
      tx.create(runRef, {
        uid,
        ms,
        beats: 0,
        claimHash: uid ? null : hashSecret(secret!),
        cut: null,
        offline: true,
        offlineIssuedAt: t.iat,
        offlineStartedAt: startedAt,
        offlineEndedAt: endedAt,
        at: FieldValue.serverTimestamp(),
      });
      if (uid) addRuns(tx, db, uid, player, [ms], { offlineRuns: FieldValue.increment(1) });
      if (uid && board) updateBoard(tx, db, board, { uid, ...player, bestMs: ms });
    });
  } catch (e) {
    if ((e as { code?: number }).code === 6) return json({ error: 'already-ended' }, 409);
    throw e;
  }
  return json({ sid: t.id, ms, previousBest });
}
