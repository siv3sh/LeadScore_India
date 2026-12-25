import { UserError } from './input.js';

function keys() {
  const id = process.env.GOOGLE_CLIENT_ID;
  const secret = process.env.GOOGLE_CLIENT_SECRET;
  return id && secret ? { id, secret } : null;
}

export const googleReady = () => keys() !== null;

export function googleUrl(redirectUri: string, state: string): string {
  const app = keys();
  if (!app) throw new UserError('Google sign-in is not set up yet.', 500);
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: app.id, redirect_uri: redirectUri, state, response_type: 'code', scope: 'openid email', prompt: 'select_account',
  })}`;
}

export interface GooglePerson {
  id: string;
  email: string;
}

/** Who signed in, or null when Google does not vouch for the email address. */
export async function googlePerson(code: string, redirectUri: string): Promise<GooglePerson | null> {
  const app = keys();
  if (!app) return null;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code, client_id: app.id, client_secret: app.secret, redirect_uri: redirectUri, grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Google token: ${response.status}`);
  const { id_token: idToken } = (await response.json()) as { id_token: string };
  // Read without checking its signature: it came straight from Google over HTTPS.
  const claims = JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString('utf8'));
  const genuine =
    claims.aud === app.id &&
    ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss) &&
    claims.exp * 1000 > Date.now();
  if (!genuine || claims.email_verified !== true || typeof claims.email !== 'string' || typeof claims.sub !== 'string') return null;
  return { id: claims.sub, email: claims.email.toLowerCase() };
}
