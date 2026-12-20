import { describe, expect, it } from 'vitest';
import { pairId, splitFriendships } from '../lib/server/friends-core';

describe('friendships', () => {
  it('uses the same document for both directions', () => {
    expect(pairId('b', 'a')).toBe(pairId('a', 'b'));
  });

  it('splits into friends, incoming and outgoing requests', () => {
    const docs = [
      { users: ['a', 'b'] as [string, string], requester: 'a', status: 'accepted' as const },
      { users: ['a', 'c'] as [string, string], requester: 'c', status: 'pending' as const },
      { users: ['a', 'd'] as [string, string], requester: 'a', status: 'pending' as const },
    ];
    expect(splitFriendships(docs, 'a')).toEqual({ friends: ['b'], incoming: ['c'], outgoing: ['d'] });
    expect(splitFriendships(docs, 'c')).toEqual({ friends: [], incoming: [], outgoing: ['a'] });
    expect(splitFriendships(docs, 'z')).toEqual({ friends: [], incoming: [], outgoing: [] });
  });
});
