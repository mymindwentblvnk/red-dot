import { json } from '@/lib/server/http';
import { getDb } from '@/lib/server/db';
import { boardEntries, boardRef, rebuildBoard } from '@/lib/server/board';

/** The top 100, from a single document: one read per request, cached briefly at the edge. */
export async function GET() {
  const db = getDb();
  const snap = await boardRef(db).get();
  const board = snap.exists ? boardEntries(snap) : await rebuildBoard(db);
  const entries = board.map(({ name, emoji, ms }) => ({ name, emoji, ms }));
  return json({ entries }, 200, { 'cache-control': 'public, s-maxage=10, stale-while-revalidate=30' });
}
