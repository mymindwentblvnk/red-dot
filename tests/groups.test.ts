import { describe, expect, it } from 'vitest';
import { allowCreate, groupBoard } from '../lib/server/groups-core';
import { cleanGroupName } from '../lib/shared/protocol';

describe('groupBoard', () => {
  const g = { name: 'Büro', owner: 'a', members: ['a', 'b', 'c', 'd', 'e'] };
  const members = [
    { uid: 'a', name: 'Anna', emoji: '🦊', bestMs: 5000 },
    { uid: 'b', name: 'Ben', emoji: '🐼', bestMs: 9000 },
    { uid: 'c', name: 'Cem', emoji: '🐙', bestMs: 0 },
    { uid: 'd', name: 'Dora', emoji: '🦉', bestMs: 99999, banned: true },
    { uid: 'e' }, // no profile yet
  ];

  it('ranks members by best time, without banned or unnamed players', () => {
    const b = groupBoard(g, members, 'c');
    expect(b.map((e) => e.name)).toEqual(['Ben', 'Anna', 'Cem']);
    expect(b.find((e) => e.name === 'Anna')?.owner).toBe(true);
    expect(b.find((e) => e.name === 'Cem')?.me).toBe(true);
  });
});

describe('cleanGroupName', () => {
  it('accepts ordinary names and trims them', () => {
    expect(cleanGroupName('  Büro   3. OG ')).toBe('Büro 3. OG');
    expect(cleanGroupName("Freunde & Co")).toBe('Freunde & Co');
  });
  it('rejects empty, too long or odd names', () => {
    expect(cleanGroupName('x')).toBeNull();
    expect(cleanGroupName('a'.repeat(25))).toBeNull();
    expect(cleanGroupName('<script>')).toBeNull();
    expect(cleanGroupName(42)).toBeNull();
  });
});

describe('allowCreate', () => {
  it('allows 4 creations per minute and gives slots back afterwards', () => {
    let stamps: number[] = [];
    for (let i = 0; i < 4; i++) {
      const next = allowCreate(stamps, 1000 + i * 100, 4, 60_000);
      expect(next).not.toBeNull();
      stamps = next!;
    }
    expect(allowCreate(stamps, 5000, 4, 60_000)).toBeNull();
    const later = allowCreate(stamps, 61_100, 4, 60_000);
    expect(later).toEqual([1100, 1200, 1300, 61_100].filter((t) => t > 1100));
  });
});
