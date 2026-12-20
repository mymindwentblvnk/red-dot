import 'server-only';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { gcp } from '../config';

const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

export type AuthUser = { uid: string; provider: string | null; email: string | null; emailVerified: boolean };

/** Verifies a Firebase ID token from the Authorization header. Returns null when absent or invalid. */
export async function getUser(req: Request): Promise<AuthUser | null> {
  const h = req.headers.get('authorization');
  if (!h?.startsWith('Bearer ')) return null;
  try {
    const { payload } = await jwtVerify(h.slice(7), JWKS, {
      issuer: `https://securetoken.google.com/${gcp.projectId}`,
      audience: gcp.projectId,
      algorithms: ['RS256'],
    });
    if (typeof payload.sub !== 'string' || !payload.sub) return null;
    const fb = payload.firebase as { sign_in_provider?: string } | undefined;
    return {
      uid: payload.sub,
      provider: fb?.sign_in_provider ?? null,
      email: typeof payload.email === 'string' ? payload.email.toLowerCase() : null,
      emailVerified: payload.email_verified === true,
    };
  } catch {
    return null;
  }
}

/** Admin is whoever signs in with the verified e-mail address in ADMIN_EMAIL. */
export function isAdmin(user: AuthUser | null): boolean {
  const admin = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  return !!(admin && user?.email && user.emailVerified && user.email === admin);
}
