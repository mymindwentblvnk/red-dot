/** Pure parts of the friend system, kept free of server-only imports for tests. */

export type FriendshipDoc = { users: [string, string]; requester: string; status: 'pending' | 'accepted' };

/** One document per pair of players, whoever asked first. */
export const pairId = (a: string, b: string) => [a, b].sort().join('_');

/** Sorts my friendship documents into friends, requests I received and requests I sent (as the other player's uid). */
export function splitFriendships(docs: FriendshipDoc[], me: string) {
  const out = { friends: [] as string[], incoming: [] as string[], outgoing: [] as string[] };
  for (const d of docs) {
    if (!d.users.includes(me)) continue;
    const other = d.users.find((u) => u !== me);
    if (!other) continue;
    if (d.status === 'accepted') out.friends.push(other);
    else if (d.requester === me) out.outgoing.push(other);
    else out.incoming.push(other);
  }
  return out;
}
