import { NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getFirestoreDb } from '@/lib/firebase-admin';
import { Timestamp } from 'firebase-admin/firestore';
import { authenticateRequest, hasPublisherApproval } from '@/lib/serverAuth';
import { calculateAdPrice } from '@/lib/adPricing';
import { calculateDisplayAdPricing } from '@/lib/displayAdSchedule';
import { getPaymentDocumentRef } from '@/lib/paymentRecords';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY);
const PAYABLE_PAYMENT_INTENT_STATUSES = new Set([
  'requires_payment_method',
  'requires_confirmation',
  'requires_action',
  'processing',
  'requires_capture',
]);

function getUploadAttemptInputs(pendingAd) {
  const duration = pendingAd.duration || {};
  return {
    templateId: String(pendingAd.templateId),
    deviceType: String(pendingAd.deviceType || ''),
    durationType: String(duration.type || ''),
    durationQuantity: Number(duration.quantity),
    durationStartDate: String(duration.startDate || ''),
    durationEndDate: String(duration.endDate || ''),
  };
}

function matchesUploadAttemptInputs(attempt, pendingAd) {
  const inputs = getUploadAttemptInputs(pendingAd);
  return attempt?.inputs &&
    Object.keys(inputs).every((key) => attempt.inputs[key] === inputs[key]);
}

function isValidUploadAttempt(attempt, pendingAd, ownerUid, uploadId) {
  return matchesUploadAttemptInputs(attempt, pendingAd) &&
    Number.isFinite(attempt.amount) &&
    Number.isSafeInteger(attempt.amountInCents) &&
    attempt.amountInCents > 0 &&
    Math.round(attempt.amount * 100) === attempt.amountInCents &&
    attempt.paymentMetadata?.type === 'ad_space' &&
    attempt.paymentMetadata?.ownerUid === ownerUid &&
    attempt.paymentMetadata?.uploadId === uploadId &&
    attempt.idempotencyKey === `ad-payment-${uploadId}`;
}

async function respondWithExistingUploadIntent(db, pendingRef, identity, uploadId) {
  const pendingSnapshot = await pendingRef.get();
  if (!pendingSnapshot.exists || pendingSnapshot.data().ownerUid !== identity.uid) {
    return NextResponse.json({ success: false, error: 'Pending ad upload not found' }, { status: 404 });
  }

  const pendingAd = pendingSnapshot.data();
  if (!pendingAd.paymentIntentId) {
    return NextResponse.json({ success: false, error: 'Payment attempt is not available' }, { status: 409 });
  }

  const paymentIntent = await stripe.paymentIntents.retrieve(pendingAd.paymentIntentId);
  if (
    paymentIntent.metadata?.type !== 'ad_space' ||
    paymentIntent.metadata?.ownerUid !== identity.uid ||
    paymentIntent.metadata?.uploadId !== uploadId ||
    paymentIntent.currency !== 'zar' ||
    paymentIntent.amount !== Math.round(Number(pendingAd.paymentAmount) * 100)
  ) {
    return NextResponse.json({ success: false, error: 'Payment could not be verified for this upload' }, { status: 409 });
  }

  const paymentRef = await getPaymentDocumentRef(db, paymentIntent.id);
  await paymentRef.set({
    paymentIntentId: paymentIntent.id,
    amount: paymentIntent.amount / 100,
    amountInCents: paymentIntent.amount,
    amountReceived: paymentIntent.amount_received / 100,
    currency: paymentIntent.currency.toUpperCase(),
    status: paymentIntent.status === 'succeeded'
      ? 'successful'
      : paymentIntent.status === 'canceled' ? 'canceled' : 'pending',
    stripeStatus: paymentIntent.status,
    ownerUid: identity.uid,
    metadata: paymentIntent.metadata,
    updatedAt: Timestamp.now(),
  }, { merge: true });

  if (paymentIntent.status === 'succeeded') {
    return NextResponse.json({
      success: true,
      alreadyPaid: true,
      paymentIntentId: paymentIntent.id,
      amount: paymentIntent.amount / 100,
      currency: paymentIntent.currency.toUpperCase(),
    });
  }

  if (!PAYABLE_PAYMENT_INTENT_STATUSES.has(paymentIntent.status) || !paymentIntent.client_secret) {
    return NextResponse.json({
      success: false,
      error: paymentIntent.status === 'canceled'
        ? 'This payment was canceled. Contact support to restart checkout.'
        : 'This payment can no longer be resumed.',
    }, { status: 409 });
  }

  return NextResponse.json({
    success: true,
    clientSecret: paymentIntent.client_secret,
    paymentIntentId: paymentIntent.id,
    amount: paymentIntent.amount / 100,
    amountInCents: paymentIntent.amount,
    currency: paymentIntent.currency.toUpperCase(),
  });
}

export async function POST(request) {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body) || !body.metadata || typeof body.metadata !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid payment request' },
        { status: 400 }
      );
    }

    const { metadata } = body;
    const hasUploadIdField = Object.hasOwn(metadata, 'uploadId');
    const hasUploadId = typeof metadata.uploadId === 'string' && metadata.uploadId.length > 0;
    const isAdSpace = metadata.type === 'ad_space';
    if (isAdSpace && (
      hasUploadIdField !== hasUploadId ||
      (hasUploadIdField && metadata.product !== undefined) ||
      (!hasUploadIdField && metadata.product !== 'display_ad')
    )) {
      return NextResponse.json({ success: false, error: 'Conflicting ad product details' }, { status: 400 });
    }
    const checkoutProduct = isAdSpace
      ? hasUploadId ? 'upload' : 'display_ad'
      : metadata.type === 'ad_extension' ? 'extension' : null;
    const isDisplayAd = checkoutProduct === 'display_ad';
    const identity = isDisplayAd
      ? await authenticateRequest(request)
      : await authenticateRequest(request, 'publisher');
    if (identity.response) return identity.response;
    if (!isDisplayAd && !hasPublisherApproval(identity.profile)) {
      return NextResponse.json({ success: false, error: 'Publisher approval is required' }, { status: 403 });
    }

    const db = getFirestoreDb();
    let amount;
    let paymentMetadata;
    let idempotencyKey;
    let pendingRef = null;
    let uploadAttempt = null;

    if (checkoutProduct === 'upload') {
      pendingRef = db.collection('pendingAdUploads').doc(metadata.uploadId);
      const pendingSnapshot = await pendingRef.get();
      if (!pendingSnapshot.exists || pendingSnapshot.data().ownerUid !== identity.uid) {
        return NextResponse.json({ success: false, error: 'Pending ad upload not found' }, { status: 404 });
      }

      const pendingAd = pendingSnapshot.data();
      if (pendingAd.paymentIntentId) {
        return respondWithExistingUploadIntent(db, pendingRef, identity, metadata.uploadId);
      }
      if (pendingAd.paymentStatus === 'completed') {
        return NextResponse.json({ success: false, error: 'Payment has already been completed for this upload' }, { status: 409 });
      }
      const duration = pendingAd.duration;
      const existingAttempt = pendingAd.paymentAttempt;
      if (existingAttempt) {
        if (!isValidUploadAttempt(existingAttempt, pendingAd, identity.uid, metadata.uploadId)) {
          return NextResponse.json({ success: false, error: 'Stored payment quote is invalid' }, { status: 409 });
        }
        uploadAttempt = existingAttempt;
      } else {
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
        uploadAttempt = {
          amount,
          amountInCents: Math.round(amount * 100),
          paymentMetadata,
          idempotencyKey: `ad-payment-${metadata.uploadId}`,
          inputs: getUploadAttemptInputs(pendingAd),
          status: 'creating',
          createdAt: Timestamp.now(),
        };
      }

      const persistedAttempt = await db.runTransaction(async (transaction) => {
        const currentSnapshot = await transaction.get(pendingRef);
        if (!currentSnapshot.exists || currentSnapshot.data().ownerUid !== identity.uid) {
          return { error: 'Pending ad upload not found', status: 404 };
        }
        const currentAd = currentSnapshot.data();
        if (currentAd.paymentIntentId) return { paymentIntentId: currentAd.paymentIntentId };
        if (currentAd.paymentStatus === 'completed') return { error: 'Payment has already been completed for this upload', status: 409 };
        if (currentAd.paymentAttempt) {
          if (!isValidUploadAttempt(currentAd.paymentAttempt, currentAd, identity.uid, metadata.uploadId)) {
            return { error: 'Stored payment quote no longer matches this upload', status: 409 };
          }
          return { attempt: currentAd.paymentAttempt };
        }
        if (!isValidUploadAttempt(uploadAttempt, currentAd, identity.uid, metadata.uploadId)) {
          return { error: 'Ad upload changed while preparing payment', status: 409 };
        }
        transaction.update(pendingRef, {
          paymentAttempt: uploadAttempt,
          updatedAt: Timestamp.now(),
        });
        return { attempt: uploadAttempt };
      });

      if (persistedAttempt.error) {
        return NextResponse.json({ success: false, error: persistedAttempt.error }, { status: persistedAttempt.status });
      }
      if (persistedAttempt.paymentIntentId) {
        return respondWithExistingUploadIntent(db, pendingRef, identity, metadata.uploadId);
      }
      uploadAttempt = persistedAttempt.attempt;
      if (!isValidUploadAttempt(uploadAttempt, pendingSnapshot.data(), identity.uid, metadata.uploadId)) {
        return NextResponse.json({ success: false, error: 'Stored payment quote is invalid' }, { status: 409 });
      }
      amount = uploadAttempt.amount;
      paymentMetadata = uploadAttempt.paymentMetadata;
      idempotencyKey = uploadAttempt.idempotencyKey;
    } else if (checkoutProduct === 'display_ad') {
      const durationUnit = metadata.durationUnit;
      const durationQuantity = Number(metadata.durationQuantity);
      let pricing;
      if (durationUnit === 'hour' || durationUnit === 'day') {
        const validQuantity = Number.isInteger(durationQuantity) &&
          (durationUnit === 'hour'
            ? durationQuantity >= 1 && durationQuantity <= 24
            : durationQuantity >= 1 && durationQuantity <= 7);
        if (!validQuantity) {
          return NextResponse.json({ success: false, error: 'Invalid ad duration' }, { status: 400 });
        }
        pricing = calculateDisplayAdPricing(durationUnit, durationQuantity);
      } else {
        if (durationUnit !== undefined) {
          return NextResponse.json({ success: false, error: 'Invalid ad duration unit' }, { status: 400 });
        }
        const durationDays = Number(metadata.durationDays);
        if (!Number.isInteger(durationDays) || durationDays < 1 || durationDays > 365) {
          return NextResponse.json({ success: false, error: 'Invalid ad duration' }, { status: 400 });
        }
        const subtotal = durationDays * 50;
        const discountRate = durationDays >= 30 ? 0.2 : durationDays >= 14 ? 0.15 : durationDays >= 7 ? 0.1 : 0;
        pricing = {
          durationDays,
          total: Math.round((subtotal * (1 - discountRate) + Number.EPSILON) * 100) / 100,
        };
      }
      amount = pricing.total;
      paymentMetadata = {
        type: 'ad_space',
        product: 'display_ad',
        ownerUid: identity.uid,
        durationDays: String(pricing.durationDays),
        adType: typeof metadata.adType === 'string' ? metadata.adType.slice(0, 40) : '',
        ...(durationUnit ? {
          durationUnit,
          durationQuantity: String(durationQuantity),
        } : {}),
      };
    } else if (checkoutProduct === 'extension' && typeof metadata.adId === 'string' && metadata.adId) {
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
      const isPaidDisplayAd = adCollection === 'advertisements' &&
        typeof adData.paymentIntentId === 'string' &&
        adData.paymentIntentId.length > 0;
      if (adCollection === 'advertisements' && !isPaidDisplayAd) {
        return NextResponse.json({ success: false, error: 'This ad is not eligible for paid extensions' }, { status: 409 });
      }
      if (isPaidDisplayAd && (
        adData.status !== 'active' ||
        (adData.approved !== true && adData.approved !== 'true')
      )) {
        return NextResponse.json({ success: false, error: 'Only approved active ads can be extended' }, { status: 409 });
      }
      if (!isPaidDisplayAd && (
        !Number.isInteger(Number(adData.templateId)) ||
        Number(adData.templateId) < 1 ||
        Number(adData.templateId) > 5
      )) {
        return NextResponse.json({ success: false, error: 'This ad is not eligible for paid extensions' }, { status: 409 });
      }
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
      amount = isPaidDisplayAd
        ? extensionDays * 10
        : await calculateAdPrice(db, adData.templateId, durationType, quantity);
      paymentMetadata = {
        type: 'ad_extension',
        ...(isPaidDisplayAd ? { product: 'display_ad' } : {}),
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

    const paymentRef = await getPaymentDocumentRef(db, paymentIntent.id);
    await paymentRef.set(paymentRecord, { merge: true });
    if (pendingRef) {
      await db.runTransaction(async (transaction) => {
        const currentSnapshot = await transaction.get(pendingRef);
        if (!currentSnapshot.exists || currentSnapshot.data().ownerUid !== identity.uid) {
          throw new Error('Pending ad upload changed before payment could be bound');
        }
        const currentAd = currentSnapshot.data();
        if (currentAd.paymentIntentId && currentAd.paymentIntentId !== paymentIntent.id) {
          throw new Error('A different payment is already bound to this upload');
        }
        if (
          currentAd.paymentAttempt?.idempotencyKey !== uploadAttempt.idempotencyKey ||
          currentAd.paymentAttempt?.amountInCents !== uploadAttempt.amountInCents
        ) {
          throw new Error('Stored payment quote changed before payment could be bound');
        }
        transaction.update(pendingRef, {
          paymentIntentId: paymentIntent.id,
          paymentStatus: 'pending',
          paymentAmount: uploadAttempt.amount,
          paymentCurrency: 'ZAR',
          paymentAttempt: { ...uploadAttempt, status: 'bound', paymentIntentId: paymentIntent.id },
          updatedAt: Timestamp.now(),
        });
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