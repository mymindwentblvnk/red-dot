/** Pure parts of the group leaderboards, kept free of server-only imports for tests. */

export type GroupDoc = { name: string; owner: string; members: string[]; invited?: string[] };
export type GroupMember = { uid: string; name?: string | null; emoji?: string | null; bestMs?: number; banned?: boolean };
export type GroupEntry = { name: string; emoji: string; ms: number; owner: boolean; me: boolean };

/** The group's leaderboard: named, unbanned members, best first. Members without a time are listed last. */
export function groupBoard(group: GroupDoc, members: GroupMember[], me: string): GroupEntry[] {
  return members
    .filter((m) => m.name && m.emoji && !m.banned)
    .map((m) => ({ name: m.name!, emoji: m.emoji!, ms: m.bestMs ?? 0, owner: m.uid === group.owner, me: m.uid === me }))
    .sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name, 'de'));
}

/**
 * Rate limit for creating lists: `stamps` are the creation times (ms) of this player's recent lists.
 * Returns the new list of stamps when another list may be created now, or null when `max` lists were
 * already created within `windowMs`. Stamps live in their own document, so deleting a list does not
 * give its slot back.
 */
export function allowCreate(stamps: number[], now: number, max: number, windowMs: number): number[] | null {
  const recent = stamps.filter((t) => t > now - windowMs && t <= now + windowMs);
  if (recent.length >= max) return null;
  return [...recent, now];
}
