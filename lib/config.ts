/**
 * Public configuration. None of this is secret: the Firebase web config is
 * meant to ship to browsers, and the GCP identifiers grant nothing on their
 * own. Access is controlled by IAM and Workload Identity Federation. The web
 * API key is further restricted in Google Cloud to the sign-in APIs and the
 * app's own websites.
 */
export const firebaseConfig = {
  // Public by design (it ships to every browser), but kept out of the repo so
  // secret scanners stay quiet. Set in Vercel; `vercel env pull` for local dev.
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: 'reddot-game-x7.firebaseapp.com',
  projectId: 'reddot-game-x7',
  appId: '1:1097876282436:web:74a9331b01bf3158b63011',
  messagingSenderId: '1097876282436',
};

export const gcp = {
  projectId: 'reddot-game-x7',
  projectNumber: '1097876282436',
  runtimeServiceAccount: 'reddot-runtime@reddot-game-x7.iam.gserviceaccount.com',
  vercelPool: 'vercel',
  vercelProvider: 'vercel-oidc',
};
