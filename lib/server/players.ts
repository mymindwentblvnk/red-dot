import 'server-only';
import { FieldValue, type Firestore, type Transaction } from '@google-cloud/firestore';
import { createHash } from 'node:crypto';

export const hashSecret = (s: string) => createHash('sha256').update(s).digest('base64url');

export type PlayerDoc = {
  name?: string;
  emoji?: string;
  bestMs: number;
  runs: number;
  totalMs: number;
  banned?: boolean;
};

/** Adds finished runs to a player's record inside a transaction (reads must already be done). */
export function addRuns(tx: Transaction, db: Firestore, uid: string, current: PlayerDoc | undefined, msList: number[]) {
  if (msList.length === 0) return;
  const best = Math.max(current?.bestMs ?? 0, ...msList);
  tx.set(
    db.collection('players').doc(uid),
    {
      bestMs: best,
      runs: FieldValue.increment(msList.length),
      totalMs: FieldValue.increment(msList.reduce((a, b) => a + b, 0)),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}
