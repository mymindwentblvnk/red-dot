'use client';
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut as fbSignOut,
  onAuthStateChanged, deleteUser, type User,
} from 'firebase/auth';
import { firebaseConfig } from '../config';
import { dlog } from './debuglog';

const app = getApps()[0] ?? initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = 'de';

// A successful redirect sign-in arrives through onUser; this only records failures.
if (typeof window !== 'undefined') {
  getRedirectResult(auth).catch((e: { code?: string }) => dlog('signin-redirect-failed', e.code));
}

export async function signIn() {
  const g = new GoogleAuthProvider();
  g.setCustomParameters({ prompt: 'select_account' });
  try {
    await signInWithPopup(auth, g);
  } catch (e) {
    const code = (e as { code?: string }).code;
    dlog('signin-popup-failed', code);
    // Blocked popup: go to Google in this window instead. Only on our own address,
    // elsewhere (localhost) the browser would not hand the result back.
    if (code !== 'auth/popup-blocked' || location.host !== firebaseConfig.authDomain) throw e;
    await signInWithRedirect(auth, g);
  }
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
