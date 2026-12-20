import { json } from '@/lib/server/http';
import { getUser, isAdmin } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';

/** Admin only: the stored finger trace of one run, segment by segment. */
export async function GET(req: Request, ctx: { params: Promise<{ sid: string }> }) {
  if (!isAdmin(await getUser(req))) return json({ error: 'forbidden' }, 403);
  const { sid } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(sid)) return json({ error: 'bad-request' }, 400);
  const snap = await getDb().collection('runs').doc(sid).collection('trace').orderBy('__name__').limit(2000).get();
  return json({
    segments: snap.docs.map((d) => {
      const t = d.data();
      return { seq: t.seq, final: !!t.final, at: t.at, gap: t.gap, prev: t.prev, pos: t.pos, s: t.s as number[] };
    }),
  });
}
