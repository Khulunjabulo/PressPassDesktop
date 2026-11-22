export async function calculateAdPrice(db, templateId, durationType, quantity) {
  const parsedTemplateId = Number(templateId);
  const parsedQuantity = Number(quantity);
  if (
    !Number.isInteger(parsedTemplateId) || parsedTemplateId < 1 || parsedTemplateId > 5 ||
    !Number.isInteger(parsedQuantity) || parsedQuantity < 1 || parsedQuantity > 365 ||
    !['day', 'week', 'month'].includes(durationType)
  ) {
    throw new TypeError('Invalid ad pricing parameters');
  }

  const priceConfig = await db.collection('config').doc('adPrices').get();
  const rawConfiguredPrice = priceConfig.exists
    ? priceConfig.data()?.prices?.[parsedTemplateId]
    : undefined;
  const dailyPrice = rawConfiguredPrice === undefined ? 500 : Number(rawConfiguredPrice);
  if (!Number.isSafeInteger(dailyPrice) || dailyPrice <= 0) {
    throw new RangeError('Configured ad price is invalid');
  }
  const unitMultiplier = { day: 1, week: 6, month: 20 }[durationType];
  const amount = dailyPrice * unitMultiplier * parsedQuantity;

  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw new RangeError('Calculated ad price is invalid');
  }
  return amount;
}
