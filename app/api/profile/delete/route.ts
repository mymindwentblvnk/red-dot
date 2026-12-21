import { json, rejectBots } from '@/lib/server/http';
import { getUser } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { rebuildBoard } from '@/lib/server/board';
import { deleteAuthAccount, deletePlayerData } from '@/lib/server/delete-user';

/** A signed-in player deletes their own data (and, where allowed, the sign-in account). */
export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  const user = await getUser(req);
  if (!user) return json({ error: 'unauthenticated' }, 401);
  const db = getDb();
  const player = await db.collection('players').doc(user.uid).get();
  // a ban would disappear with the data, so only the admin can delete a banned player
  if (player.get('banned') === true) return json({ error: 'banned' }, 403);
  if (player.exists) {
    await deletePlayerData(db, user.uid);
    await rebuildBoard(db);
  }
  // the sign-in account last; when this is not allowed the app removes it itself
  const account = await deleteAuthAccount(user.uid);
  return json({ ok: true, account });
}
