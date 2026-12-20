import { describe, expect, it } from 'vitest';
import { BOARD_SIZE, boardFrom, placeOnBoard, type BoardEntry } from '../lib/server/board-core';

const e = (uid: string, ms: number): BoardEntry => ({ uid, name: uid, emoji: '🦊', ms });

describe('placeOnBoard', () => {
  it('inserts a new best in order', () => {
    const next = placeOnBoard([e('a', 300), e('b', 100)], { uid: 'c', name: 'c', emoji: '🐼', bestMs: 200 });
    expect(next?.map((x) => x.uid)).toEqual(['a', 'c', 'b']);
  });

  it('moves an existing player up instead of listing them twice', () => {
    const next = placeOnBoard([e('a', 300), e('b', 100)], { uid: 'b', name: 'b', emoji: '🦊', bestMs: 400 });
    expect(next?.map((x) => [x.uid, x.ms])).toEqual([['b', 400], ['a', 300]]);
  });

  it('returns null when nothing changes, so no write is needed', () => {
    expect(placeOnBoard([e('a', 300)], { uid: 'a', name: 'a', emoji: '🦊', bestMs: 300 })).toBeNull();
  });

  it('does not add a time that misses a full board', () => {
    const full = Array.from({ length: BOARD_SIZE }, (_, i) => e(`p${i}`, 1000 - i));
    expect(placeOnBoard(full, { uid: 'x', name: 'x', emoji: '🦊', bestMs: 5 })).toBeNull();
    expect(placeOnBoard(full, { uid: 'x', name: 'x', emoji: '🦊', bestMs: 5000 })?.[0].uid).toBe('x');
    expect(placeOnBoard(full, { uid: 'x', name: 'x', emoji: '🦊', bestMs: 5000 })).toHaveLength(BOARD_SIZE);
  });

  it('removes banned players and players without a name', () => {
    expect(placeOnBoard([e('a', 300)], { uid: 'a', name: 'a', emoji: '🦊', bestMs: 300, banned: true })).toEqual([]);
    expect(placeOnBoard([e('a', 300)], { uid: 'a', name: null, emoji: null, bestMs: 300 })).toEqual([]);
  });

  it('updates a changed name or emoji', () => {
    expect(placeOnBoard([e('a', 300)], { uid: 'a', name: 'Neu', emoji: '🐙', bestMs: 300 })?.[0]).toMatchObject({
      name: 'Neu',
      emoji: '🐙',
    });
  });
});

describe('boardFrom', () => {
  it('keeps only eligible players, best first', () => {
    const b = boardFrom([
      { uid: 'a', name: 'a', emoji: '🦊', bestMs: 10 },
      { uid: 'b', name: 'b', emoji: '🦊', bestMs: 30, banned: true },
      { uid: 'c', name: 'c', emoji: '🦊', bestMs: 20 },
      { uid: 'd', bestMs: 50 },
      { uid: 'e', name: 'e', emoji: '🦊', bestMs: 0 },
    ]);
    expect(b.map((x) => x.uid)).toEqual(['c', 'a']);
  });
});
