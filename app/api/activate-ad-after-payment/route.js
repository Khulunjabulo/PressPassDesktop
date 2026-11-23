import { NextResponse } from 'next/server';
import { getFirestoreDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { authenticateRequest } from '@/lib/serverAuth';
import Stripe from 'stripe';
import { getPaymentDocumentRef } from '@/lib/paymentRecords';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

export async function POST(request) {
  try {
    const identity = await authenticateRequest(request, 'publisher');
    if (identity.response) return identity.response;

    const body = await request.json();
    const { paymentIntentId, uploadId } = body || {};
    if (typeof paymentIntentId !== 'string' || typeof uploadId !== 'string' || !paymentIntentId || !uploadId) {
      return NextResponse.json({ success: false, error: 'Payment and upload IDs are required' }, { status: 400 });
    }

    const db = getFirestoreDb();
    const pendingRef = db.collection('pendingAdUploads').doc(uploadId);
    const pendingSnapshot = await pendingRef.get();

    if (!pendingSnapshot.exists) {
      const activeSnapshot = await db.collection('adUploads').doc(uploadId).get();
      if (activeSnapshot.exists) {
        const activeAd = activeSnapshot.data();
        if (activeAd.ownerUid === identity.uid && activeAd.paymentIntentId === paymentIntentId) {
          return NextResponse.json({ success: true, message: 'Ad already activated', data: { adUploadId: uploadId } });
        }
      }
      return NextResponse.json({ success: false, error: 'Pending ad upload not found' }, { status: 404 });
    }

    const pendingAd = pendingSnapshot.data();
    if (pendingAd.ownerUid !== identity.uid || pendingAd.paymentIntentId !== paymentIntentId) {
      return NextResponse.json({ success: false, error: 'Payment does not belong to this upload' }, { status: 403 });
    }

    const paymentIntent = await stripe.paymentIntents.retrieve(paymentIntentId);
    if (
      paymentIntent.status !== 'succeeded' ||
      paymentIntent.metadata?.type !== 'ad_space' ||
      paymentIntent.metadata?.ownerUid !== identity.uid ||
      paymentIntent.metadata?.uploadId !== uploadId ||
      paymentIntent.currency !== 'zar' ||
      paymentIntent.amount !== Math.round(Number(pendingAd.paymentAmount) * 100)
    ) {
      return NextResponse.json({ success: false, error: 'Payment could not be verified for this ad' }, { status: 400 });
    }

    const paymentRef = await getPaymentDocumentRef(db, paymentIntentId);
    const paymentSnapshot = await paymentRef.get();
    if (!paymentSnapshot.exists || paymentSnapshot.data().ownerUid !== identity.uid) {
      return NextResponse.json({ success: false, error: 'Payment record not found' }, { status: 404 });
    }

    const activeRef = db.collection('adUploads').doc(uploadId);
    await db.runTransaction(async (transaction) => {
      const [currentPending, currentActive] = await Promise.all([
        transaction.get(pendingRef),
        transaction.get(activeRef),
      ]);

      if (!currentPending.exists) {
        if (currentActive.exists && currentActive.data().ownerUid === identity.uid &&
            currentActive.data().paymentIntentId === paymentIntentId) return;
        throw new Error('Pending ad upload changed before activation');
      }

      const currentData = currentPending.data();
      if (currentData.ownerUid !== identity.uid || currentData.paymentIntentId !== paymentIntentId) {
        throw new Error('Pending ad upload ownership changed before activation');
      }
      if (
        Math.round(Number(currentData.paymentAmount) * 100) !== paymentIntent.amount ||
        String(currentData.paymentCurrency || '').toLowerCase() !== paymentIntent.currency
      ) {
        throw new Error('Pending ad payment details changed before activation');
      }
      if (currentActive.exists &&
          (currentActive.data().ownerUid !== identity.uid ||
           currentActive.data().paymentIntentId !== paymentIntentId)) {
        throw new Error('An unrelated ad already uses this upload ID');
      }

      transaction.set(activeRef, {
        ...currentData,
        status: 'active',
        paymentStatus: 'completed',
        paymentInfo: {
          amount: paymentIntent.amount / 100,
          amountInCents: paymentIntent.amount,
          currency: paymentIntent.currency.toUpperCase(),
          paidAt: Timestamp.now(),
          stripeStatus: paymentIntent.status,
        },
        activatedAt: Timestamp.now(),
      });
      transaction.delete(pendingRef);
      transaction.update(paymentRef, {
        status: 'successful',
        stripeStatus: paymentIntent.status,
        adUploadId: uploadId,
        adActivated: true,
        activatedAt: Timestamp.now(),
        updatedAt: Timestamp.now(),
      });
    });

    return NextResponse.json({
      success: true,
      message: 'Ad activated successfully',
      data: { adUploadId: uploadId, paymentIntentId, status: 'active', collection: 'adUploads' },
    });
  } catch (error) {
    console.error('Ad activation failed:', error);
    return NextResponse.json({ success: false, error: 'Failed to activate ad' }, { status: 500 });
  }
}

export const dynamic = 'force-dynamic';
