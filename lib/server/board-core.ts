/**
 * The leaderboard lives in one Firestore document, meta/leaderboard, so a
 * visitor costs one read instead of one per player. This file is the pure
 * part: where a player lands on the board.
 */
export const BOARD_SIZE = 100;

export type BoardEntry = { uid: string; name: string; emoji: string; ms: number };

export type BoardPlayer = { uid: string; name?: string | null; emoji?: string | null; bestMs?: number; banned?: boolean };

const eligible = (p: BoardPlayer) => !!(p.name && p.emoji && (p.bestMs ?? 0) > 0 && !p.banned);

/**
 * The board with `p` placed (or removed, if it no longer qualifies).
 * Returns null when nothing changes, so callers can skip the write.
 */
export function placeOnBoard(entries: BoardEntry[], p: BoardPlayer): BoardEntry[] | null {
  const others = entries.filter((e) => e.uid !== p.uid);
  const next = eligible(p)
    ? [...others, { uid: p.uid, name: p.name!, emoji: p.emoji!, ms: p.bestMs! }]
    : others;
  next.sort((a, b) => b.ms - a.ms);
  const top = next.slice(0, BOARD_SIZE);
  const same =
    top.length === entries.length &&
    top.every((e, i) => {
      const o = entries[i];
      return o.uid === e.uid && o.ms === e.ms && o.name === e.name && o.emoji === e.emoji;
    });
  return same ? null : top;
}

/** A fresh board from player records (sorted by best time, any order is fine). */
export function boardFrom(players: BoardPlayer[]): BoardEntry[] {
  return players
    .filter(eligible)
    .map((p) => ({ uid: p.uid, name: p.name!, emoji: p.emoji!, ms: p.bestMs! }))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, BOARD_SIZE);
}
