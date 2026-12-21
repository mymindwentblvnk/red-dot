'use client';
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut as fbSignOut,
  onAuthStateChanged, deleteUser, type User,
} from 'firebase/auth';
import { firebaseConfig } from '../config';

const app = getApps()[0] ?? initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = 'de';

export async function signIn() {
  const g = new GoogleAuthProvider();
  g.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, g);
}

export const signOut = () => fbSignOut(auth);

/** Deletes the sign-in account itself; Firebase only allows it shortly after signing in. */
export async function deleteOwnAccount(): Promise<boolean> {
  try {
    if (!auth.currentUser) return false;
    await deleteUser(auth.currentUser);
    return true;
  } catch {
    return false;
  }
}
export const onUser = (cb: (u: User | null) => void) => onAuthStateChanged(auth, cb);
export type { User };
