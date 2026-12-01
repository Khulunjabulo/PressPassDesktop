import { NextResponse } from 'next/server';
import { getFirestoreDb } from '@/lib/firebase-admin';
import { authenticateRequest } from '@/lib/serverAuth';
import { sendPaidAdIssueReportEmail } from '@/lib/emailService';

function formatAdDate(value) {
  const date = value && typeof value.toDate === 'function'
    ? value.toDate()
    : value == null || value === ''
      ? null
      : new Date(value);
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : '';
}

export async function POST(request) {
  const identity = await authenticateRequest(request);
  if (identity.response) return identity.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid report details' }, { status: 400 });
  }

  const report = body && typeof body === 'object' ? body : {};
  const adId = typeof report.adId === 'string' ? report.adId.trim() : '';
  const message = typeof report.message === 'string' ? report.message.trim() : '';
  if (!adId || adId.length > 150 || adId.includes('/') || message.length < 10 || message.length > 4000) {
    return NextResponse.json(
      { success: false, error: 'Provide an ad ID and a report between 10 and 4000 characters' },
      { status: 400 }
    );
  }

  const reporterEmail = identity.decodedToken.email;
  if (typeof reporterEmail !== 'string' || !reporterEmail || identity.decodedToken.email_verified !== true) {
    return NextResponse.json({ success: false, error: 'A verified account email is required' }, { status: 400 });
  }

  const adSnapshot = await getFirestoreDb().collection('advertisements').doc(adId).get();
  if (!adSnapshot.exists) {
    return NextResponse.json({ success: false, error: 'Advertisement not found' }, { status: 404 });
  }

  const ad = adSnapshot.data();
  const ownsAd = ad.publisherId === identity.uid ||
    (typeof ad.publisherEmail === 'string' &&
      ad.publisherEmail.toLowerCase() === reporterEmail.toLowerCase());
  if (!ownsAd) {
    return NextResponse.json({ success: false, error: 'You can only report your own advertisement' }, { status: 403 });
  }

  const hasPaymentRecord = ad.paymentVerified === true ||
    (typeof ad.paymentIntentId === 'string' && ad.paymentIntentId.length > 0) ||
    (typeof ad.paymentInfo?.paymentIntentId === 'string' && ad.paymentInfo.paymentIntentId.length > 0);
  if (!hasPaymentRecord) {
    return NextResponse.json({ success: false, error: 'Only paid advertisements can be reported here' }, { status: 409 });
  }

  try {
    await sendPaidAdIssueReportEmail({
      adId,
      adTitle: typeof ad.title === 'string' ? ad.title : '',
      paymentReference: ad.paymentIntentId || ad.paymentInfo?.paymentIntentId || '',
      campaignStart: formatAdDate(ad.startDate || ad.schedule?.startDate),
      campaignEnd: formatAdDate(ad.endDate || ad.schedule?.endDate),
      reporterEmail,
      message,
    });
  } catch (error) {
    console.error('Paid ad issue report email failed:', error);
    return NextResponse.json(
      { success: false, error: 'Could not email the report. Please try again or email Partners@presspass.africa directly.' },
      { status: 502 }
    );
  }

  return NextResponse.json({ success: true, message: 'Your report was emailed to Press Pass' });
}
