import 'server-only';
import { Firestore } from '@google-cloud/firestore';
import { ExternalAccountClient } from 'google-auth-library';
import { getVercelOidcToken } from '@vercel/oidc';
import { gcp } from '../config';

/**
 * Firestore without any service-account key: the Vercel function's OIDC
 * token is exchanged for short-lived Google credentials (Workload Identity
 * Federation), which then impersonate the runtime service account.
 */
let db: Firestore | null = null;

export function getDb(): Firestore {
  if (db) return db;
  const authClient = ExternalAccountClient.fromJSON({
    type: 'external_account',
    audience: `//iam.googleapis.com/projects/${gcp.projectNumber}/locations/global/workloadIdentityPools/${gcp.vercelPool}/providers/${gcp.vercelProvider}`,
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    token_url: 'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${gcp.runtimeServiceAccount}:generateAccessToken`,
    subject_token_supplier: { getSubjectToken: () => getVercelOidcToken() },
  });
  if (!authClient) throw new Error('Could not create Google auth client');
  db = new Firestore({
    projectId: gcp.projectId,
    preferRest: true,
    // passed through to google-auth-library's GoogleAuth
    ...({ authClient } as object),
  });
  return db;
}
