// app/api/signin/route.js
//
// Drop-in replacement. Your current authLogic.js keeps working unchanged: it still sends
// { email, password, role, keepSignedIn } and gets the same { success, message, user } back.
//
// What changed:
//   - No Firebase CLIENT SDK on the server. The old module-level `auth` was shared by every
//     request, so concurrent logins could overwrite each other's currentUser.
//     The password check is now a stateless call to Firebase's REST sign-in endpoint.
//   - Firestore reads/writes use the Admin SDK (no per-request user token, no security rules).
//   - Also accepts { idToken, role } instead of email/password. The server verifies the token,
//     so the password never has to be sent a second time. (authLogic.js can switch to this later.)
//   - Timestamps are returned as { seconds, nanoseconds }, matching what the client SDK produced.
//   - No emails/uids written to logs, and no internal error text sent to the browser.
import { NextResponse } from 'next/server';
import { admin, getAuth, getFirestoreDb } from '../../../lib/firebase-admin';

export const runtime = 'nodejs';

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Verify email + password with Firebase Auth REST API. Returns the Firebase uid. */
async function verifyPassword(email, password) {
  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  if (!apiKey) {
    const err = new Error('Firebase Auth API key is not configured');
    err.authCode = 'AUTH_CONFIGURATION_ERROR';
    throw err;
  }
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: false }),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (data?.mfaPendingCredential) {
    const err = new Error('MFA verification required');
    err.authCode = 'MFA_PENDING';
    throw err;
  }
  if (!res.ok) {
    // e.g. "TOO_MANY_ATTEMPTS_TRY_LATER : Access to this account has been temporarily disabled..."
    const code = String(data?.error?.message || 'UNKNOWN').split(' ')[0];
    const err = new Error(code);
    if (
      code === 'API_KEY_INVALID' ||
      code === 'PROJECT_NOT_FOUND' ||
      code === 'INVALID_PROJECT_ID'
    ) {
      err.authCode = 'AUTH_CONFIGURATION_ERROR';
    } else if (
      res.status === 500 ||
      res.status === 429 ||
      res.status === 502 ||
      res.status === 503 ||
      res.status === 504 ||
      code === 'INTERNAL_ERROR' ||
      code === 'UNKNOWN'
    ) {
      err.authCode = 'AUTH_NETWORK_ERROR';
    } else {
      err.authCode = code;
    }
    throw err;
  }
  return data.localId;
}

function authErrorMessage(code) {
  switch (code) {
    case 'EMAIL_NOT_FOUND':
    case 'INVALID_PASSWORD':
    case 'INVALID_LOGIN_CREDENTIALS':
    case 'USER_NOT_FOUND':
      return 'Invalid email or password';
    case 'INVALID_EMAIL':
      return 'Invalid email address format';
    case 'USER_DISABLED':
      return 'This account has been disabled';
    case 'TOO_MANY_ATTEMPTS_TRY_LATER':
      return 'Too many failed attempts. Please try again later';
    default:
      return 'Invalid email or password'; // includes INVALID_LOGIN_CREDENTIALS
  }
}

/** Convert Admin SDK Timestamps (anywhere in the data) to { seconds, nanoseconds }. */
function serialize(value) {
  if (value === null || value === undefined) return value;
  if (typeof value.toDate === 'function' && typeof value.seconds === 'number') {
    return { seconds: value.seconds, nanoseconds: value.nanoseconds };
  }
  if (Array.isArray(value)) return value.map(serialize);
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out = {};
    for (const key of Object.keys(value)) out[key] = serialize(value[key]);
    return out;
  }
  return value;
}

function fail(error, status) {
  return NextResponse.json({ success: false, error }, { status });
}

// ─── POST /api/signin ────────────────────────────────────────────────────────

export async function POST(request) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return fail('Invalid JSON request body', 400);
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return fail('Invalid request body', 400);
    }

    const { email, password, role, idToken } = body;

    if (!['reader', 'publisher'].includes(role)) {
      return fail('Invalid role. Must be either "reader" or "publisher"', 400);
    }

    const hasIdToken = typeof idToken === 'string' && idToken.trim().length > 0;
    const hasPasswordCredentials =
      typeof email === 'string' &&
      email.trim().length > 0 &&
      typeof password === 'string' &&
      password.length > 0;

    if (!hasIdToken && !hasPasswordCredentials) {
      return fail('Provide a non-empty idToken or both email and password', 400);
    }

    // 1. Authenticate: either a verified ID token, or email + password
    let firebaseUid;
    if (hasIdToken) {
      try {
        const decoded = await getAuth().verifyIdToken(idToken.trim(), true);
        firebaseUid = decoded.uid;
      } catch (tokenError) {
        const code = String(tokenError?.code || '');
        if (
          code.includes('id-token-expired') ||
          code.includes('id-token-revoked') ||
          code.includes('invalid-id-token') ||
          code.includes('argument-error') ||
          code.includes('user-disabled') ||
          code.includes('user-not-found')
        ) {
          return fail('Your session has expired. Please sign in again.', 401);
        }
        if (
          code.includes('project-not-found') ||
          code.includes('invalid-api-key') ||
          code.includes('invalid-credential')
        ) {
          return fail('Authentication service configuration error.', 500);
        }
        if (
          code.includes('unavailable') ||
          code.includes('internal') ||
          code.includes('deadline-exceeded')
        ) {
          return fail('Authentication service temporarily unavailable. Please try again.', 503);
        }
        return fail('Authentication service temporarily unavailable. Please try again.', 503);
      }
    } else {
      try {
        firebaseUid = await verifyPassword(String(email).toLowerCase().trim(), password);
      } catch (authError) {
        const code = authError.authCode;
        if (code === 'MFA_PENDING') {
          return fail('Additional verification is required. Complete sign-in verification before continuing.', 403);
        }
        if (code === 'AUTH_CONFIGURATION_ERROR') {
          return fail('Authentication service configuration error.', 500);
        }
        if (
          ['INVALID_PASSWORD', 'INVALID_EMAIL', 'EMAIL_NOT_FOUND', 'USER_DISABLED',
           'INVALID_LOGIN_CREDENTIALS', 'USER_NOT_FOUND', 'CREDENTIAL_TOO_WEAK'].includes(code)
        ) {
          return fail(authErrorMessage(code), 401);
        }
        if (
          ['TOO_MANY_ATTEMPTS_TRY_LATER', 'UNKNOWN', 'INTERNAL_ERROR',
           'NETWORK_REQUEST_FAILED', 'AUTH_NETWORK_ERROR'].includes(code)
        ) {
          return fail('Authentication service temporarily unavailable. Please try again.', 503);
        }
        return fail('Authentication service temporarily unavailable. Please try again.', 503);
      }
    }

    // 2. Look up the role-specific user document
    const db = getFirestoreDb();
    const collectionName = role === 'reader' ? 'readers' : 'publishers';
    const roleSpecificUid = `${role}_${firebaseUid}`;

    const userDocRef = db.collection(collectionName).doc(roleSpecificUid);
    const userDocSnap = await userDocRef.get();

    if (!userDocSnap.exists) {
      return fail(`No ${role} account found. Please check your role selection or sign up first.`, 404);
    }

    const userData = userDocSnap.data();

    if (!userData.isActive) {
      return fail('Your account is currently inactive. Please contact support.', 403);
    }

    // 3. Record the login (never fail the sign-in because of this)
    try {
      await userDocRef.update({
        lastLoginAt: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
      });
    } catch (updateError) {
      console.warn('Could not update last login timestamp:', updateError.message);
    }

    // 4. Build the response (no sensitive data)
    const responseUser = {
      uid: roleSpecificUid,
      originalUid: firebaseUid,
      email: userData.email,
      firstName: userData.firstName,
      lastName: userData.lastName,
      role: userData.role,
      profilePicture: userData.profilePicture,
      createdAt: userData.createdAt,
      isActive: userData.isActive,
    };

    if (role === 'publisher') {
      responseUser.companyName = userData.companyName;
      responseUser.industry = userData.industry;
      responseUser.companyWebsite = userData.companyWebsite;
      responseUser.jobTitle = userData.jobTitle;
      responseUser.phone = userData.phone;
      responseUser.publicationType = userData.publicationType;
      responseUser.audienceType = userData.audienceType;
      responseUser.monthlyReadership = userData.monthlyReadership;
      responseUser.isVerified = userData.isVerified;
      responseUser.subscriptionStatus = userData.subscriptionStatus;
      responseUser.totalArticles = userData.totalArticles;
      responseUser.totalViews = userData.totalViews;
    } else {
      responseUser.preferences = userData.preferences;
      responseUser.readingHistory = userData.readingHistory || [];
      responseUser.bookmarks = userData.bookmarks || [];
      responseUser.following = userData.following || [];
    }

    return NextResponse.json({
      success: true,
      message: 'Sign-in successful',
      user: serialize(responseUser),
    });
  } catch (error) {
    console.error('Error in /api/signin:', error);

    // gRPC codes from the Admin SDK: 14 = UNAVAILABLE, 7 = PERMISSION_DENIED
    if (error.code === 14 || error.code === 'unavailable') {
      return fail('Database temporarily unavailable. Please try again.', 503);
    }
    if (error.code === 7 || error.code === 'permission-denied') {
      return fail('Permission denied. Check the service account permissions.', 403);
    }
    return fail('Internal server error. Please try again later.', 500);
  }
}

export async function GET() {
  return NextResponse.json(
    { error: 'Method not allowed. Only POST is supported.' },
    { status: 405 }
  );
}