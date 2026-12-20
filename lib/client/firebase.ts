'use client';
import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth, GoogleAuthProvider, OAuthProvider, signInWithPopup, signOut as fbSignOut,
  onAuthStateChanged, type User,
} from 'firebase/auth';
import { firebaseConfig } from '../config';

const app = getApps()[0] ?? initializeApp(firebaseConfig);
export const auth = getAuth(app);
auth.languageCode = 'de';

export type ProviderId = 'google' | 'apple';

export async function signIn(provider: ProviderId) {
  if (provider === 'google') {
    const g = new GoogleAuthProvider();
    g.setCustomParameters({ prompt: 'select_account' });
    return signInWithPopup(auth, g);
  }
  const a = new OAuthProvider('apple.com');
  a.setCustomParameters({ locale: 'de' });
  return signInWithPopup(auth, a);
}

export const signOut = () => fbSignOut(auth);
export const onUser = (cb: (u: User | null) => void) => onAuthStateChanged(auth, cb);
export type { User };
