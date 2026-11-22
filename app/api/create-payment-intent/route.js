import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getFirestoreDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { authenticateRequest } from '@/lib/serverAuth';
import { calculateAdPrice } from '@/lib/adPricing';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);

export async function POST(request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body) || !body.metadata || typeof body.metadata !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid payment request' },
        { status: 400 }
      );
    }

    const isDisplayAd = body.metadata.type === 'ad_space' && body.metadata.product === 'display_ad';
    const identity = isDisplayAd
      ? await authenticateRequest(request)
      : await authenticateRequest(request, 'publisher');
    if (identity.response) return identity.response;
    if (
      !isDisplayAd &&
      identity.profile.isVerified !== true && identity.profile.isApproved !== true
    ) {
      return NextResponse.json({ success: false, error: 'Publisher approval is required' }, { status: 403 });
    }

    const { metadata } = body;
    const db = getFirestoreDb();
    let amount;
    let paymentMetadata;
    let idempotencyKey;
    let pendingRef = null;

    if (metadata.type === 'ad_space' && typeof metadata.uploadId === 'string' && metadata.uploadId) {
      pendingRef = db.collection('pendingAdUploads').doc(metadata.uploadId);
      const pendingSnapshot = await pendingRef.get();
      if (!pendingSnapshot.exists || pendingSnapshot.data().ownerUid !== identity.uid) {
        return NextResponse.json({ success: false, error: 'Pending ad upload not found' }, { status: 404 });
      }

      const pendingAd = pendingSnapshot.data();
      if (pendingAd.paymentIntentId || pendingAd.paymentStatus === 'completed') {
        return NextResponse.json({ success: false, error: 'Payment has already been created for this upload' }, { status: 409 });
      }
      const duration = pendingAd.duration;
      amount = await calculateAdPrice(db, pendingAd.templateId, duration?.type, duration?.quantity);
      paymentMetadata = {
        type: 'ad_space',
        ownerUid: identity.uid,
        publisherId: pendingAd.publisherId,
        uploadId: metadata.uploadId,
        templateId: String(pendingAd.templateId),
        deviceType: pendingAd.deviceType,
        duration_type: duration.type,
        duration_quantity: String(duration.quantity),
        duration_startDate: duration.startDate,
        duration_endDate: duration.endDate || '',
      };
      idempotencyKey = `ad-payment-${metadata.uploadId}`;
    } else if (metadata.type === 'ad_space' && metadata.product === 'display_ad') {
      const durationDays = Number(metadata.durationDays);
      if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 365) {
        return NextResponse.json({ success: false, error: 'Invalid ad duration' }, { status: 400 });
      }
      const subtotal = durationDays * 50;
      const discountRate = durationDays >= 30 ? 0.2 : durationDays >= 14 ? 0.15 : durationDays >= 7 ? 0.1 : 0;
      amount = Math.round((subtotal * (1 - discountRate) + Number.EPSILON) * 100) / 100;
      paymentMetadata = {
        type: 'ad_space',
        product: 'display_ad',
        ownerUid: identity.uid,
        durationDays: String(durationDays),
        adType: typeof metadata.adType === 'string' ? metadata.adType.slice(0, 40) : '',
      };
    } else if (metadata.type === 'ad_extension' && typeof metadata.adId === 'string' && metadata.adId) {
      const quantity = Number(metadata.duration?.quantity);
      const durationType = metadata.duration?.type;
      const maxQuantity = { day: 365, week: 52, month: 12 }[durationType];
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > maxQuantity ||
          !['day', 'week', 'month'].includes(durationType)) {
        return NextResponse.json({ success: false, error: 'Invalid extension duration' }, { status: 400 });
      }

      let adCollection;
      let adSnapshot;
      for (const collectionName of ['adUploads', 'advertisements']) {
        const snapshot = await db.collection(collectionName).doc(metadata.adId).get();
        if (snapshot.exists) {
          adCollection = collectionName;
          adSnapshot = snapshot;
          break;
        }
      }
      if (!adSnapshot) {
        return NextResponse.json({ success: false, error: 'Ad not found' }, { status: 404 });
      }
      const adData = adSnapshot.data();
      if (
        adData.ownerUid !== identity.uid &&
        adData.publisherId !== identity.uid &&
        adData.publisherId !== identity.roleDocumentId
      ) {
        return NextResponse.json({ success: false, error: 'Forbidden' }, { status: 403 });
      }
      amount = await calculateAdPrice(db, adData.templateId, durationType, quantity);
      const currentEndDate = adData.duration?.endDate
        ? new Date(adData.duration.endDate)
        : adData.schedule?.endDate?.toDate
          ? adData.schedule.endDate.toDate()
          : adData.endDate
            ? new Date(adData.endDate)
            : null;
      if (!currentEndDate || Number.isNaN(currentEndDate.getTime())) {
        return NextResponse.json({ success: false, error: 'Ad end date is unavailable' }, { status: 409 });
      }
      const extendedEndDate = new Date(currentEndDate);
      if (durationType === 'day') extendedEndDate.setUTCDate(extendedEndDate.getUTCDate() + quantity);
      if (durationType === 'week') extendedEndDate.setUTCDate(extendedEndDate.getUTCDate() + quantity * 7);
      if (durationType === 'month') extendedEndDate.setUTCMonth(extendedEndDate.getUTCMonth() + quantity);
      const extensionDays = Math.ceil((extendedEndDate - currentEndDate) / 86400000);
      paymentMetadata = {
        type: 'ad_extension',
        ownerUid: identity.uid,
        publisherId: identity.uid,
        adId: metadata.adId,
        adCollection,
        templateId: String(adData.templateId),
        extensionDays: String(extensionDays),
        duration_type: durationType,
        duration_quantity: String(quantity),
      };
      idempotencyKey = `ad-extension-${metadata.adId}-${currentEndDate.getTime()}-${durationType}-${quantity}`;
    } else {
      return NextResponse.json({ success: false, error: 'Unsupported payment request' }, { status: 400 });
    }

    const amountInCents = Math.round(amount * 100);
    const flatMetadata = {
      ...paymentMetadata,
      originalAmount: String(amount),
    };
    const paymentIntent = await stripe.paymentIntents.create({
      amount: amountInCents,
      currency: 'zar',
      metadata: flatMetadata,
      automatic_payment_methods: { enabled: true },
    }, {
      idempotencyKey,
    });

    const paymentRecord = {
      paymentIntentId: paymentIntent.id,
      amount,
      amountInCents,
      currency: 'ZAR',
      status: 'pending',
      ownerUid: identity.uid,
      metadata: paymentMetadata,
      createdAt: Timestamp.now(),
      updatedAt: Timestamp.now(),
      stripeStatus: paymentIntent.status,
    };

    const paymentRef = await db.collection('payments')
      .where('paymentIntentId', '==', paymentIntent.id)
      .limit(1)
      .get();
    if (paymentRef.empty) {
      await db.collection('payments').add(paymentRecord);
    }
    if (pendingRef) {
      await pendingRef.update({
        paymentIntentId: paymentIntent.id,
        paymentStatus: 'pending',
        paymentAmount: amount,
        paymentCurrency: 'ZAR',
        updatedAt: Timestamp.now(),
      });
    }

    return NextResponse.json({
      success: true,
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      amount,
      amountInCents,
      currency: 'ZAR',
    });

  } catch (error) {
    console.error('Create payment intent failed:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create payment intent' },
      { status: 500 },
    );
  }
}

export const dynamic = 'force-dynamic';