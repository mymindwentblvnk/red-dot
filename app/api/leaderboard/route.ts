import { json } from '@/lib/server/http';
import { getDb } from '@/lib/server/db';

export async function GET() {
  const snap = await getDb().collection('players').orderBy('bestMs', 'desc').limit(150).get();
  const entries = snap.docs
    .map((d) => d.data())
    .filter((p) => p.name && p.emoji && p.bestMs > 0 && !p.banned)
    .slice(0, 100)
    .map((p) => ({ name: p.name as string, emoji: p.emoji as string, ms: p.bestMs as number }));
  return json({ entries }, 200, { 'cache-control': 'public, s-maxage=10, stale-while-revalidate=30' });
}
