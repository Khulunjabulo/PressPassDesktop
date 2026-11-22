import { auth } from '../Firebase/firebase';

export async function getAuthorizationHeaders() {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('You must be signed in to continue.');
  return { Authorization: `Bearer ${await user.getIdToken()}` };
}
