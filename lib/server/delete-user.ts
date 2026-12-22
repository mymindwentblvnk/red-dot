import 'server-only';
import { FieldValue, type Firestore } from '@google-cloud/firestore';
import { getGoogleClient } from './db';
import { gcp } from '../config';

const BATCH = 400;

/** Deletes every document a query returns, in batches. */
async function deleteAll(db: Firestore, query: FirebaseFirestore.Query): Promise<number> {
  let n = 0;
  for (;;) {
    const snap = await query.limit(BATCH).get();
    if (snap.empty) return n;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    n += snap.size;
    if (snap.size < BATCH) return n;
  }
}

/**
 * Removes a player completely: profile, unique name, runs, own lists, membership in
 * other groups and the sent problem report. The player document goes last, so a failed attempt can
 * be repeated from the admin list.
 */
export async function deletePlayerData(db: Firestore, uid: string) {
  const playerRef = db.collection('players').doc(uid);
  const name = (await playerRef.get()).get('name') as string | undefined;
  if (name) await db.collection('names').doc(name.toLocaleLowerCase('de')).delete();

  const runs = await deleteAll(db, db.collection('runs').where('uid', '==', uid));
  const groups = await deleteAll(db, db.collection('groups').where('owner', '==', uid));

  // lists of other players: leave them and drop open invitations
  const member = await db.collection('groups').where('members', 'array-contains', uid).get();
  const invited = await db.collection('groups').where('invited', 'array-contains', uid).get();
  const docs = [...member.docs, ...invited.docs];
  for (let i = 0; i < docs.length; i += BATCH) {
    const batch = db.batch();
    docs.slice(i, i + BATCH).forEach((d) => batch.update(d.ref, { members: FieldValue.arrayRemove(uid), invited: FieldValue.arrayRemove(uid) }));
    await batch.commit();
  }
  await db.collection('limits').doc(uid).delete();

  await db.collection('logs').doc(uid).delete();
  await playerRef.delete();
  return { runs, groups, left: member.size };
}

/**
 * Deletes the sign-in account too (Identity Toolkit). Needs the runtime service account to be
 * allowed to do that; returns false when it is not, and the player can then sign in again as a new,
 * empty player.
 */
export async function deleteAuthAccount(uid: string): Promise<boolean> {
  try {
    const client = getGoogleClient();
    const res = await client.request({
      url: `https://identitytoolkit.googleapis.com/v1/projects/${gcp.projectId}/accounts:delete`,
      method: 'POST',
      data: { localId: uid },
    });
    return res.status === 200;
  } catch {
    return false;
  }
}
