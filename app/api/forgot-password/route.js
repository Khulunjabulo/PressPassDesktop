import { NextResponse } from 'next/server';
import { after } from 'next/server';
import { getAuth } from '../../../lib/firebase-admin';
import { sendForgotPasswordEmail } from '../../../lib/emailService';

const GENERIC_RESPONSE = {
  success: true,
  message: 'If an account with that email exists, password reset instructions will be sent.',
};

function isEmail(value) {
  return typeof value === 'string' &&
    value.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
  }

  const email = body && typeof body === 'object' && !Array.isArray(body)
    ? typeof body.email === 'string' ? body.email.trim().toLowerCase() : null
    : null;
  if (!isEmail(email)) {
    return NextResponse.json({ success: false, error: 'A valid email is required' }, { status: 400 });
  }

  after(async () => {
    try {
      const appUrl = process.env.NEXT_PUBLIC_APP_URL;
      if (!appUrl) throw new Error('NEXT_PUBLIC_APP_URL is not configured');
      const continueUrl = new URL('/signin', appUrl);
      if (process.env.NODE_ENV === 'production' && continueUrl.protocol !== 'https:') {
        throw new Error('Password reset URL must use HTTPS in production');
      }

      const resetLink = await getAuth().generatePasswordResetLink(email, {
        url: continueUrl.toString(),
        handleCodeInApp: false,
      });
      await sendForgotPasswordEmail(email, resetLink);
    } catch (error) {
      if (error.code !== 'auth/user-not-found') {
        console.error('Password reset request failed:', error);
      }
    }
  });

  return NextResponse.json(GENERIC_RESPONSE);
}

export async function GET() {
  return NextResponse.json(
    { success: false, error: 'Method not allowed' },
    { status: 405 }
  );
}
