import { OAuth2Client } from 'google-auth-library';

let client;

export async function verifyGoogleCredential(credential) {
  const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error('Google OAuth client ID is not configured');

  client ||= new OAuth2Client(clientId);
  const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
  const payload = ticket.getPayload();
  if (!payload?.sub || !payload.email || payload.email_verified !== true) {
    throw new Error('Google credential is invalid or the email is not verified');
  }
  return payload;
}
