import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getFirestoreDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { authenticateRequest } from '@/lib/serverAuth';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

export async function POST(request) {
  try {
    const identity = await authenticateRequest(request);
    if (identity.response) return identity.response;

    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        typeof body.paymentIntentId !== 'string' || !body.paymentIntentId) {
      return NextResponse.json({ success: false, error: 'Payment Intent ID is required' }, { status: 400 });
    }

    const paymentIntent = await stripe.paymentIntents.retrieve(body.paymentIntentId);
    if (paymentIntent.metadata?.ownerUid !== identity.uid) {
      return NextResponse.json({ success: false, error: 'Payment does not belong to this user' }, { status: 403 });
    }

    const db = getFirestoreDb();
    const paymentSnapshot = await db.collection('payments')
      .where('paymentIntentId', '==', paymentIntent.id)
      .limit(1)
      .get();
    if (paymentSnapshot.empty) {
      return NextResponse.json({ success: false, error: 'Payment record not found' }, { status: 404 });
    }
    const paymentDoc = paymentSnapshot.docs[0];
    if (paymentDoc.data().ownerUid !== identity.uid) {
      return NextResponse.json({ success: false, error: 'Payment record not found' }, { status: 404 });
    }
    if (
      paymentDoc.data().amountInCents !== paymentIntent.amount ||
      paymentDoc.data().currency?.toLowerCase() !== paymentIntent.currency
    ) {
      return NextResponse.json({ success: false, error: 'Payment details do not match the stored order' }, { status: 409 });
    }

    const isSuccessful = paymentIntent.status === 'succeeded';
    const amount = paymentIntent.amount / 100;
    const currency = paymentIntent.currency.toUpperCase();
    const failureReason = isSuccessful ? null : (
      paymentIntent.last_payment_error?.code ||
      paymentIntent.cancellation_reason ||
      'unknown_error'
    );
    const paymentUpdate = {
      status: isSuccessful ? 'successful' : 'failed',
      stripeStatus: paymentIntent.status,
      amount,
      amountReceived: paymentIntent.amount_received / 100,
      currency,
      verifiedAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      lastError: paymentIntent.last_payment_error?.message || null,
      failureReason,
    };
    await paymentDoc.ref.update(paymentUpdate);

    if (isSuccessful && paymentIntent.metadata?.type === 'ad_extension') {
      const { adId, adCollection, extensionDays } = paymentIntent.metadata;
      const parsedDays = Number(extensionDays);
      if (
        typeof adId !== 'string' || !['adUploads', 'advertisements'].includes(adCollection) ||
        !Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 3650
      ) {
        return NextResponse.json({ success: false, error: 'Invalid ad extension payment metadata' }, { status: 409 });
      }

      const adRef = db.collection(adCollection).doc(adId);
      await db.runTransaction(async (transaction) => {
        const [currentPayment, adSnapshot] = await Promise.all([
          transaction.get(paymentDoc.ref),
          transaction.get(adRef),
        ]);
        if (currentPayment.data()?.adExtensionApplied) return;
        if (!adSnapshot.exists) throw new Error('Ad to extend was not found');

        const adData = adSnapshot.data();
        if (
          adData.ownerUid !== identity.uid &&
          adData.publisherId !== identity.uid &&
          adData.publisherId !== `publisher_${identity.uid}`
        ) {
          throw new Error('Ad ownership changed before extension');
        }

        const previousEndDate = adData.duration?.endDate
          ? new Date(adData.duration.endDate)
          : adData.schedule?.endDate?.toDate
            ? adData.schedule.endDate.toDate()
            : adData.endDate
              ? new Date(adData.endDate)
              : null;
        if (!previousEndDate || Number.isNaN(previousEndDate.getTime())) {
          throw new Error('Ad end date is unavailable');
        }
        const newEndDate = new Date(previousEndDate);
        newEndDate.setUTCDate(newEndDate.getUTCDate() + parsedDays);

        if (adCollection === 'adUploads') {
          transaction.update(adRef, {
            'duration.endDate': newEndDate.toISOString(),
            updatedAt: Timestamp.now(),
          });
        } else if (adData.schedule) {
          transaction.update(adRef, {
            'schedule.endDate': Timestamp.fromDate(newEndDate),
            'schedule.duration': (adData.schedule?.duration || 0) + parsedDays,
            updatedAt: Timestamp.now(),
          });
        } else {
          transaction.update(adRef, {
            endDate: newEndDate.toISOString(),
            duration: (Number(adData.duration) || 0) + parsedDays,
            updatedAt: Timestamp.now(),
          });
        }
        transaction.update(paymentDoc.ref, {
          adExtensionApplied: true,
          adExtensionAppliedAt: Timestamp.now(),
        });
      });
    }

    return NextResponse.json({
      success: true,
      verified: isSuccessful,
      paymentIntentId: paymentIntent.id,
      firebaseDocId: paymentDoc.id,
      amount,
      currency,
      metadata: paymentIntent.metadata || {},
      stripeStatus: paymentIntent.status,
      failureReason,
      lastError: paymentIntent.last_payment_error?.message || null,
      message: isSuccessful
        ? `Payment of ${currency} ${amount} verified successfully`
        : `Payment failed: ${failureReason || 'Unknown error'}`,
    });
  } catch (error) {
    console.error('Payment verification failed:', error);
    return NextResponse.json({ success: false, verified: false, error: 'Failed to verify payment' }, { status: 500 });
  }
}

export const dynamic = 'force-dynamic';
