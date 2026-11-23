import { NextResponse } from 'next/server';
import { getAuth, getFirestoreDb } from './firebase-admin';
import { hasPublisherApproval } from './publisherApproval.js';

export { hasPublisherApproval };

const TOKEN_ERROR_CODES = new Set([
  'auth/argument-error',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/invalid-id-token',
  'auth/user-disabled',
  'auth/user-not-found',
]);

export async function authenticateRequest(request, role) {
  const authorization = request.headers.get('authorization') || '';
  const match = authorization.match(/^Bearer ([^\s]+)$/);
  if (!match) {
    return {
      response: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }),
    };
  }

  let decodedToken;
  try {
    decodedToken = await getAuth().verifyIdToken(match[1], true);
  } catch (error) {
    if (TOKEN_ERROR_CODES.has(error.code)) {
      return {
        response: NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 }),
      };
    }

    console.error('Firebase token verification failed:', error);
    return {
      response: NextResponse.json(
        { success: false, error: 'Authentication service unavailable' },
        { status: 503 }
      ),
    };
  }

  let profile = null;
  let roleDocumentId = null;
  if (role) {
    if (!['reader', 'publisher'].includes(role)) {
      throw new Error(`Unsupported authentication role: ${role}`);
    }

    roleDocumentId = `${role}_${decodedToken.uid}`;
    const snapshot = await getFirestoreDb()
      .collection(role === 'reader' ? 'readers' : 'publishers')
      .doc(roleDocumentId)
      .get();

    if (!snapshot.exists || snapshot.data().isActive === false) {
      return {
        response: NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 }),
      };
    }
    profile = snapshot.data();
  }

  return {
    uid: decodedToken.uid,
    decodedToken,
    profile,
    roleDocumentId,
    response: null,
  };
}

export function isConfiguredAdmin(uid) {
  const adminUids = (process.env.ADMIN_UIDS || '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return adminUids.includes(uid);
}
