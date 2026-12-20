import { FieldValue, type Firestore, type Transaction } from '@google-cloud/firestore';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { getUser } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { uidByName, type PlayerDoc } from '@/lib/server/players';
import { pairId, type FriendshipDoc } from '@/lib/server/friends-core';
import { groupBoard, type GroupDoc } from '@/lib/server/groups-core';
import { GROUPS_PER_OWNER, GROUP_MAX_MEMBERS, cleanGroupName, cleanName } from '@/lib/shared/protocol';

/**
 * Private leaderboards. A group has an owner and members; members see each
 * other's best times. Members can only be added from the owner's friends (see /api/friends), by their unique player name, so no
 * uid ever leaves the server.
 *
 * GET            -> the groups I am in
 * GET ?id=       -> one group's leaderboard (members only)
 * POST {action}  -> create | add | remove | rename | delete
 */
export async function GET(req: Request) {
  const user = await getUser(req);
  if (!user) return json({ error: 'unauthenticated' }, 401);
  const db = getDb();
  const id = new URL(req.url).searchParams.get('id');

  if (!id) {
    const snap = await db.collection('groups').where('members', 'array-contains', user.uid).limit(50).get();
    const groups = snap.docs
      .map((d) => {
        const g = d.data() as GroupDoc;
        return { id: d.id, name: g.name, members: g.members.length, owner: g.owner === user.uid };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
    return json({ groups });
  }

  const g = validId(id) ? ((await db.collection('groups').doc(id).get()).data() as GroupDoc | undefined) : undefined;
  if (!g || !g.members.includes(user.uid)) return json({ error: 'not-found' }, 404);
  const snaps = await db.getAll(...g.members.map((uid) => db.collection('players').doc(uid)));
  const members = snaps.map((s) => ({ uid: s.id, ...(s.data() as PlayerDoc | undefined) }));
  return json({ id, name: g.name, owner: g.owner === user.uid, entries: groupBoard(g, members, user.uid) });
}

const ERRORS: Record<string, number> = {
  'not-found': 404,
  'not-owner': 403,
  'no-player': 404,
  'already-member': 409,
  'not-member': 404,
  full: 409,
  'too-many-groups': 409,
  'owner-cannot-leave': 409,
  'need-name': 409,
  'not-friend': 409,
};

export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  const user = await getUser(req);
  if (!user) return json({ error: 'unauthenticated' }, 401);
  let body: { action?: unknown; id?: unknown; name?: unknown };
  try {
    body = (await readJson(req)) as typeof body;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  const db = getDb();
  const id = typeof body.id === 'string' && validId(body.id) ? body.id : null;
  const groupRef = (gid: string) => db.collection('groups').doc(gid);

  try {
    switch (body.action) {
      case 'create': {
        const name = cleanGroupName(body.name);
        if (!name) return json({ error: 'bad-name' }, 400);
        const ref = db.collection('groups').doc();
        await db.runTransaction(async (tx) => {
          const me = (await tx.get(db.collection('players').doc(user.uid))).data() as PlayerDoc | undefined;
          if (!me?.name) throw new Error('need-name');
          const owned = await tx.get(db.collection('groups').where('owner', '==', user.uid).select());
          if (owned.size >= GROUPS_PER_OWNER) throw new Error('too-many-groups');
          tx.create(ref, { name, owner: user.uid, members: [user.uid], createdAt: FieldValue.serverTimestamp() });
        });
        return json({ id: ref.id, name });
      }

      case 'add': {
        const name = cleanName(body.name);
        if (!id || !name) return json({ error: 'bad-request' }, 400);
        await db.runTransaction(async (tx) => {
          const g = await ownGroup(tx, db, id, user.uid);
          const uid = await uidByName(tx, db, name);
          const fs = (await tx.get(db.collection('friendships').doc(pairId(user.uid, uid)))).data() as FriendshipDoc | undefined;
          if (fs?.status !== 'accepted') throw new Error('not-friend');
          if (g.members.includes(uid)) throw new Error('already-member');
          if (g.members.length >= GROUP_MAX_MEMBERS) throw new Error('full');
          tx.update(groupRef(id), { members: FieldValue.arrayUnion(uid) });
        });
        return json({ ok: true });
      }

      case 'remove': {
        // the owner removes anyone else; every member can remove themselves (leave)
        const name = cleanName(body.name);
        if (!id || !name) return json({ error: 'bad-request' }, 400);
        await db.runTransaction(async (tx) => {
          const g = (await tx.get(groupRef(id))).data() as GroupDoc | undefined;
          if (!g || !g.members.includes(user.uid)) throw new Error('not-found');
          const uid = await uidByName(tx, db, name);
          if (uid !== user.uid && g.owner !== user.uid) throw new Error('not-owner');
          if (uid === g.owner) throw new Error('owner-cannot-leave');
          if (!g.members.includes(uid)) throw new Error('not-member');
          tx.update(groupRef(id), { members: FieldValue.arrayRemove(uid) });
        });
        return json({ ok: true });
      }

      case 'rename': {
        const name = cleanGroupName(body.name);
        if (!id || !name) return json({ error: 'bad-request' }, 400);
        await db.runTransaction(async (tx) => {
          await ownGroup(tx, db, id, user.uid);
          tx.update(groupRef(id), { name });
        });
        return json({ ok: true, name });
      }

      case 'delete': {
        if (!id) return json({ error: 'bad-request' }, 400);
        await db.runTransaction(async (tx) => {
          await ownGroup(tx, db, id, user.uid);
          tx.delete(groupRef(id));
        });
        return json({ ok: true });
      }

      default:
        return json({ error: 'bad-request' }, 400);
    }
  } catch (e) {
    const code = (e as Error).message;
    if (code in ERRORS) return json({ error: code }, ERRORS[code]);
    throw e;
  }
}

const validId = (id: string) => /^[A-Za-z0-9]{10,40}$/.test(id);

async function ownGroup(tx: Transaction, db: Firestore, id: string, uid: string): Promise<GroupDoc> {
  const g = (await tx.get(db.collection('groups').doc(id))).data() as GroupDoc | undefined;
  if (!g || !g.members.includes(uid)) throw new Error('not-found');
  if (g.owner !== uid) throw new Error('not-owner');
  return g;
}
