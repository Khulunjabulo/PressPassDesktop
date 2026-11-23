export async function getPaymentDocumentRef(db, paymentIntentId) {
  const payments = db.collection('payments');
  const paymentRef = payments.doc(paymentIntentId);
  const paymentSnapshot = await paymentRef.get();
  if (paymentSnapshot.exists) return paymentRef;

  const legacySnapshot = await payments
    .where('paymentIntentId', '==', paymentIntentId)
    .get();
  if (legacySnapshot.empty) return paymentRef;

  await db.runTransaction(async (transaction) => {
    const currentPayment = await transaction.get(paymentRef);
    const legacyPayments = [];
    for (const legacyDoc of legacySnapshot.docs) {
      if (legacyDoc.id !== paymentIntentId) {
        legacyPayments.push(await transaction.get(legacyDoc.ref));
      }
    }

    if (!currentPayment.exists) {
      const sourcePayment = legacyPayments.find((payment) => payment.exists);
      if (sourcePayment) transaction.create(paymentRef, sourcePayment.data());
    }

    for (const legacyPayment of legacyPayments) {
      if (legacyPayment.exists) transaction.delete(legacyPayment.ref);
    }
  });

  return paymentRef;
}
