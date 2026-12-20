/**
 * Public configuration. None of this is secret: the Firebase web config is
 * meant to ship to browsers, and the GCP identifiers grant nothing on their
 * own. Access is controlled by IAM and Workload Identity Federation.
 */
export const firebaseConfig = {
  apiKey: 'AIzaSyCfDefPHBHeRC1-9R6yn9J2nHuJZuidHog',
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
