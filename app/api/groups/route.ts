import { FieldValue, type Firestore, type Transaction } from '@google-cloud/firestore';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { getUser } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { uidByName, type PlayerDoc } from '@/lib/server/players';
import { allowCreate, groupBoard, type GroupDoc } from '@/lib/server/groups-core';
import { GROUPS_PER_OWNER, GROUP_MAX_MEMBERS, LISTS_PER_MINUTE, cleanGroupName, cleanName } from '@/lib/shared/protocol';

/**
 * Private lists (leaderboards). A list has an owner and members; members see each
 * other's best times. The owner invites players by their unique name (no uid ever leaves the
 * server); an invited player only becomes a member after accepting (`invited` holds the open
 * invitations). Creating lists is limited to LISTS_PER_MINUTE per player.
 *
 * GET            -> { groups: lists I am in, invites: invitations waiting for me }
 * GET ?id=       -> one list's leaderboard (members only; the owner also sees open invitations)
 * POST {action}  -> create | add (invite) | cancel (owner withdraws an invitation) | accept | decline
 *                   | remove | rename | delete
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
    const inv = await db.collection('groups').where('invited', 'array-contains', user.uid).limit(50).get();
    const owners = new Map<string, string>();
    const ownerIds = [...new Set(inv.docs.map((d) => (d.data() as GroupDoc).owner))];
    if (ownerIds.length) {
      for (const s of await db.getAll(...ownerIds.map((u) => db.collection('players').doc(u)))) {
        const p = s.data() as PlayerDoc | undefined;
        if (p?.name && !p.banned) owners.set(s.id, p.name);
      }
    }
    const invites = inv.docs
      .map((d) => {
        const g = d.data() as GroupDoc;
        return { id: d.id, name: g.name, from: owners.get(g.owner) };
      })
      .filter((i): i is { id: string; name: string; from: string } => !!i.from)
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
    return json({ groups, invites });
  }

  const g = validId(id) ? ((await db.collection('groups').doc(id).get()).data() as GroupDoc | undefined) : undefined;
  if (!g || !g.members.includes(user.uid)) return json({ error: 'not-found' }, 404);
  const snaps = await db.getAll(...g.members.map((uid) => db.collection('players').doc(uid)));
  const members = snaps.map((s) => ({ uid: s.id, ...(s.data() as PlayerDoc | undefined) }));
  let pending: { name: string; emoji: string }[] = [];
  if (g.owner === user.uid && g.invited?.length) {
    const ps = await db.getAll(...g.invited.map((uid) => db.collection('players').doc(uid)));
    pending = ps
      .map((s) => s.data() as PlayerDoc | undefined)
      .filter((p): p is PlayerDoc => !!p?.name && !!p.emoji && !p.banned)
      .map((p) => ({ name: p.name!, emoji: p.emoji! }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }
  return json({ id, name: g.name, owner: g.owner === user.uid, entries: groupBoard(g, members, user.uid), pending });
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
  'already-invited': 409,
  'too-fast': 429,
  self: 409,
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
          const limitRef = db.collection('limits').doc(user.uid);
          const stamps = ((await tx.get(limitRef)).get('creates') as number[] | undefined) ?? [];
          const next = allowCreate(stamps, Date.now(), LISTS_PER_MINUTE, 60_000);
          if (!next) throw new Error('too-fast');
          tx.set(limitRef, { creates: next });
          tx.create(ref, { name, owner: user.uid, members: [user.uid], invited: [], createdAt: FieldValue.serverTimestamp() });
        });
        return json({ id: ref.id, name });
      }

      case 'add': {
        const name = cleanName(body.name);
        if (!id || !name) return json({ error: 'bad-request' }, 400);
        await db.runTransaction(async (tx) => {
          const g = await ownGroup(tx, db, id, user.uid);
          const uid = await uidByName(tx, db, name);
          if (uid === user.uid) throw new Error('self');
          const target = (await tx.get(db.collection('players').doc(uid))).data() as PlayerDoc | undefined;
          if (!target?.name || target.banned) throw new Error('no-player');
          if (g.members.includes(uid)) throw new Error('already-member');
          if (g.invited?.includes(uid)) throw new Error('already-invited');
          if (g.members.length + (g.invited?.length ?? 0) >= GROUP_MAX_MEMBERS) throw new Error('full');
          tx.update(groupRef(id), { invited: FieldValue.arrayUnion(uid) });
        });
        return json({ ok: true });
      }

      case 'cancel': {
        const name = cleanName(body.name);
        if (!id || !name) return json({ error: 'bad-request' }, 400);
        await db.runTransaction(async (tx) => {
          const g = await ownGroup(tx, db, id, user.uid);
          const uid = await uidByName(tx, db, name);
          if (!g.invited?.includes(uid)) throw new Error('not-found');
          tx.update(groupRef(id), { invited: FieldValue.arrayRemove(uid) });
        });
        return json({ ok: true });
      }

      case 'accept':
      case 'decline': {
        // only the invited player can answer; the invitation is gone afterwards either way
        if (!id) return json({ error: 'bad-request' }, 400);
        const accept = body.action === 'accept';
        await db.runTransaction(async (tx) => {
          const g = (await tx.get(groupRef(id))).data() as GroupDoc | undefined;
          if (!g || !g.invited?.includes(user.uid)) throw new Error('not-found');
          if (accept && g.members.length >= GROUP_MAX_MEMBERS) throw new Error('full');
          tx.update(
            groupRef(id),
            accept ? { invited: FieldValue.arrayRemove(user.uid), members: FieldValue.arrayUnion(user.uid) } : { invited: FieldValue.arrayRemove(user.uid) },
          );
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
