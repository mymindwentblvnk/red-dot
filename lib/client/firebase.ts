'use client';
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut as fbSignOut,
  onAuthStateChanged, type User,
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
export const onUser = (cb: (u: User | null) => void) => onAuthStateChanged(auth, cb);
export type { User };
