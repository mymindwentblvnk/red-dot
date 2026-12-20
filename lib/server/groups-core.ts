/** Pure parts of the group leaderboards, kept free of server-only imports for tests. */

export type GroupDoc = { name: string; owner: string; members: string[] };
export type GroupMember = { uid: string; name?: string | null; emoji?: string | null; bestMs?: number; banned?: boolean };
export type GroupEntry = { name: string; emoji: string; ms: number; owner: boolean; me: boolean };

/** The group's leaderboard: named, unbanned members, best first. Members without a time are listed last. */
export function groupBoard(group: GroupDoc, members: GroupMember[], me: string): GroupEntry[] {
  return members
    .filter((m) => m.name && m.emoji && !m.banned)
    .map((m) => ({ name: m.name!, emoji: m.emoji!, ms: m.bestMs ?? 0, owner: m.uid === group.owner, me: m.uid === me }))
    .sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name, 'de'));
}
