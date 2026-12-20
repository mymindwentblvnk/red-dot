import 'server-only';
import { FieldValue, type Firestore, type Transaction, type DocumentSnapshot } from '@google-cloud/firestore';
import { boardFrom, placeOnBoard, type BoardEntry, type BoardPlayer } from './board-core';

export const boardRef = (db: Firestore) => db.collection('meta').doc('leaderboard');

export const boardEntries = (snap: DocumentSnapshot): BoardEntry[] =>
  (snap.get('entries') as BoardEntry[] | undefined) ?? [];

/** Inside a transaction, after all reads: places the player and writes the board if it changed. */
export function updateBoard(tx: Transaction, db: Firestore, snap: DocumentSnapshot, p: BoardPlayer) {
  const next = placeOnBoard(boardEntries(snap), p);
  if (next) tx.set(boardRef(db), { entries: next, updatedAt: FieldValue.serverTimestamp() });
}

/**
 * Rebuilds the board from the players collection. Used when it does not
 * exist yet and after admin actions, where someone below the top 100 may
 * have to move up.
 */
export async function rebuildBoard(db: Firestore): Promise<BoardEntry[]> {
  const snap = await db.collection('players').orderBy('bestMs', 'desc').limit(150).get();
  const entries = boardFrom(snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<BoardPlayer, 'uid'>) })));
  await boardRef(db).set({ entries, updatedAt: FieldValue.serverTimestamp() });
  return entries;
}
