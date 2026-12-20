import { FieldPath, FieldValue } from '@google-cloud/firestore';
import { json, readJson, rejectBots } from '@/lib/server/http';
import { getUser } from '@/lib/server/auth';
import { getDb } from '@/lib/server/db';
import { uidByName, type PlayerDoc } from '@/lib/server/players';
import { pairId, splitFriendships, type FriendshipDoc } from '@/lib/server/friends-core';
import { FRIENDS_MAX, NAME_MAX, NAME_MIN, cleanName } from '@/lib/shared/protocol';

/**
 * Friends. Only friends can be added to a group, and a friendship needs the
 * other player's confirmation. One document per pair: `friendships/{pairId}`.
 * Players are addressed by their unique name, so no uid reaches the client.
 *
 * GET           -> { friends, incoming, outgoing } as { name, emoji } lists
 * GET ?q=       -> { suggestions }: named players whose name starts with q (min. 2 letters, max. 8)
 * POST {action} -> request | accept | decline | cancel | remove  (with name)
 */
export async function GET(req: Request) {
  const user = await getUser(req);
  if (!user) return json({ error: 'unauthenticated' }, 401);
  const db = getDb();
  const q = new URL(req.url).searchParams.get('q');
  if (q !== null) return json({ suggestions: await suggest(db, q, user.uid) });
  const snap = await db.collection('friendships').where('users', 'array-contains', user.uid).limit(FRIENDS_MAX + 20).get();
  const split = splitFriendships(snap.docs.map((d) => d.data() as FriendshipDoc), user.uid);
  const uids = [...new Set([...split.friends, ...split.incoming, ...split.outgoing])];
  const players = new Map<string, { name: string; emoji: string }>();
  if (uids.length) {
    for (const s of await db.getAll(...uids.map((u) => db.collection('players').doc(u)))) {
      const p = s.data() as PlayerDoc | undefined;
      if (p?.name && p.emoji && !p.banned) players.set(s.id, { name: p.name, emoji: p.emoji });
    }
  }
  const list = (ids: string[]) =>
    ids
      .map((u) => players.get(u))
      .filter((p): p is { name: string; emoji: string } => !!p)
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));
  return json({ friends: list(split.friends), incoming: list(split.incoming), outgoing: list(split.outgoing) });
}

const SUGGESTIONS = 8;

/** Names start with `q`, looked up by id range on `names/{lowercase name}`. */
async function suggest(db: ReturnType<typeof getDb>, raw: string, me: string) {
  const q = raw.normalize('NFC').replace(/\s+/g, ' ').trimStart().slice(0, NAME_MAX).toLocaleLowerCase('de');
  if ([...q].length < NAME_MIN || q.includes('/')) return [];
  const snap = await db
    .collection('names')
    .where(FieldPath.documentId(), '>=', q)
    .where(FieldPath.documentId(), '<', q + '\uf8ff')
    .limit(SUGGESTIONS + 1)
    .get();
  const uids = snap.docs.map((d) => d.get('uid') as string).filter((u) => u && u !== me);
  if (!uids.length) return [];
  const out: { name: string; emoji: string }[] = [];
  for (const s of await db.getAll(...uids.map((u) => db.collection('players').doc(u)))) {
    const p = s.data() as PlayerDoc | undefined;
    if (p?.name && p.emoji && !p.banned) out.push({ name: p.name, emoji: p.emoji });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'de')).slice(0, SUGGESTIONS);
}

const ERRORS: Record<string, number> = {
  'no-player': 404,
  'not-found': 404,
  self: 409,
  'already-friends': 409,
  'already-requested': 409,
  'too-many': 409,
  'need-name': 409,
};

export async function POST(req: Request) {
  const bot = await rejectBots();
  if (bot) return bot;
  const user = await getUser(req);
  if (!user) return json({ error: 'unauthenticated' }, 401);
  let body: { action?: unknown; name?: unknown };
  try {
    body = (await readJson(req)) as typeof body;
  } catch {
    return json({ error: 'bad-request' }, 400);
  }
  const name = cleanName(body.name);
  const action = body.action;
  if (!name || !['request', 'accept', 'decline', 'cancel', 'remove'].includes(action as string)) {
    return json({ error: 'bad-request' }, 400);
  }
  const db = getDb();

  try {
    const result = await db.runTransaction(async (tx) => {
      const players = db.collection('players');
      const me = (await tx.get(players.doc(user.uid))).data() as PlayerDoc | undefined;
      if (!me?.name) throw new Error('need-name');
      const other = await uidByName(tx, db, name);
      if (other === user.uid) throw new Error('self');
      const ref = db.collection('friendships').doc(pairId(user.uid, other));
      const fs = (await tx.get(ref)).data() as FriendshipDoc | undefined;

      if (action === 'request') {
        const target = (await tx.get(players.doc(other))).data() as PlayerDoc | undefined;
        if (!target?.name || target.banned) throw new Error('no-player');
        if (fs?.status === 'accepted') throw new Error('already-friends');
        if (fs && fs.requester === user.uid) throw new Error('already-requested');
        if (fs) {
          // they already asked me: asking back is the same as saying yes
          tx.update(ref, { status: 'accepted', acceptedAt: FieldValue.serverTimestamp() });
          return { status: 'accepted' };
        }
        const mine = await tx.get(db.collection('friendships').where('users', 'array-contains', user.uid).select().limit(FRIENDS_MAX));
        if (mine.size >= FRIENDS_MAX) throw new Error('too-many');
        const doc: FriendshipDoc = { users: [user.uid, other].sort() as [string, string], requester: user.uid, status: 'pending' };
        tx.create(ref, { ...doc, createdAt: FieldValue.serverTimestamp() });
        return { status: 'pending' };
      }

      if (!fs) throw new Error('not-found');
      const pendingFromThem = fs.status === 'pending' && fs.requester === other;
      const pendingFromMe = fs.status === 'pending' && fs.requester === user.uid;
      if (action === 'accept') {
        if (!pendingFromThem) throw new Error('not-found');
        tx.update(ref, { status: 'accepted', acceptedAt: FieldValue.serverTimestamp() });
        return { status: 'accepted' };
      }
      if (action === 'decline' && !pendingFromThem) throw new Error('not-found');
      if (action === 'cancel' && !pendingFromMe) throw new Error('not-found');
      if (action === 'remove' && fs.status !== 'accepted') throw new Error('not-found');
      tx.delete(ref);
      return { status: 'none' };
    });
    return json({ ok: true, ...result });
  } catch (e) {
    const code = (e as Error).message;
    if (code in ERRORS) return json({ error: code }, ERRORS[code]);
    throw e;
  }
}
