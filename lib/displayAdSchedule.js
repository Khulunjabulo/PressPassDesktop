const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const TURN_MS = 10 * 1000;

export function calculateDisplayAdPricing(unit, quantity) {
  if (!Number.isInteger(quantity)) {
    throw new TypeError('Ad duration quantity must be an integer');
  }

  if (unit === 'hour') {
    if (quantity < 1 || quantity > 24) {
      throw new RangeError('Hourly ad duration must be between 1 and 24 hours');
    }

    const totalAdDisplayMinutes = quantity * 60;
    const displaySecondsPerPeriod = totalAdDisplayMinutes * 60 / 24;

    return {
      unit,
      quantity,
      durationDays: 1,
      subtotal: quantity * 15,
      discount: 0,
      total: quantity * 15,
      discountPercentage: 0,
      scheduleMode: quantity === 24 ? 'exclusive' : 'hourly',
      totalAdDisplayMinutes,
      periodsPerDay: 24,
      displaySecondsPerPeriod,
    };
  }

  if (unit === 'day') {
    if (quantity < 1 || quantity > 7) {
      throw new RangeError('Daily ad duration must be between 1 and 7 days');
    }

    const subtotal = quantity * 50;
    const discountPercentage = quantity >= 7 ? 10 : 0;
    const discount = subtotal * discountPercentage / 100;

    const totalAdDisplayMinutes = quantity * 60;
    const scheduleMode = quantity === 1 ? 'exclusive' : 'hourly';

    return {
      unit,
      quantity,
      durationDays: quantity,
      subtotal,
      discount,
      total: subtotal - discount,
      discountPercentage,
      scheduleMode,
      totalAdDisplayMinutes,
      periodsPerDay: quantity === 1 ? 1 : 8,
      displaySecondsPerPeriod: quantity === 1 ? DAY_MS / 1000 : 450,
    };
  }

  throw new TypeError('Ad duration unit must be hour or day');
}

function getTimestamp(value) {
  if (value && typeof value.toDate === 'function') {
    return value.toDate().getTime();
  }
  if (value == null || value === '') return null;
  const timestamp = new Date(value).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
}

export function selectDisplayAd(ads, now = Date.now()) {
  const currentTime = now instanceof Date ? now.getTime() : Number(now);
  const eligibleAds = (Array.isArray(ads) ? ads : []).filter((ad) => {
    const start = getTimestamp(ad.startDate);
    const end = getTimestamp(ad.endDate);
    return (start === null || start <= currentTime) &&
      (end === null || end > currentTime);
  });

  if (eligibleAds.length === 0) return null;

  const sortByStart = (a, b) =>
    (getTimestamp(a.startDate) ?? 0) - (getTimestamp(b.startDate) ?? 0) ||
    String(a.id || '').localeCompare(String(b.id || ''));
  const exclusiveAd = eligibleAds
    .filter((ad) => ad.displaySchedule?.mode === 'exclusive')
    .sort(sortByStart)[0];
  if (exclusiveAd) return exclusiveAd;

  const adsInOrder = eligibleAds.sort(sortByStart);
  const hasScheduledAds = adsInOrder.some((ad) => ad.displaySchedule?.mode === 'hourly');

  if (!hasScheduledAds) {
    const turns = adsInOrder.flatMap((ad) => [ad, null]);
    const turnIndex = Math.floor((currentTime % (turns.length * TURN_MS)) / TURN_MS);
    return turns[turnIndex] || null;
  }

  const hourStart = currentTime - (currentTime % HOUR_MS);
  const entries = [];
  let allocationEndMs = 0;

  for (const ad of adsInOrder) {
    const schedule = ad.displaySchedule;
    if (schedule?.mode !== 'hourly') continue;

    const storedPeriodsPerDay = Number(schedule.periodsPerDay);
    const periodsPerDay = storedPeriodsPerDay || (Number(ad.duration) > 1 ? 8 : 24);
    const hoursPerPeriod = 24 / periodsPerDay;
    const periodDurationMs = hoursPerPeriod * HOUR_MS;
    const adStart = getTimestamp(ad.startDate);
    const scheduleAnchor = adStart ?? 0;
    const periodStart = scheduleAnchor +
      Math.floor((currentTime - scheduleAnchor) / periodDurationMs) * periodDurationMs;
    if (periodStart > currentTime || currentTime >= periodStart + HOUR_MS) continue;

    const displaySeconds = Number(schedule?.displaySecondsPerPeriod);
    let durationMs;
    if (Number.isFinite(displaySeconds) && displaySeconds > 0) {
      durationMs = displaySeconds * 1000;
    } else if (schedule?.mode === 'hourly') {
      const legacyImpressions = Math.min(24, Math.max(1, Number(schedule.impressionsPerHour) || 1));
      const legacyDurationSeconds = periodsPerDay === 8 ? 450 : legacyImpressions * 150;
      durationMs = legacyDurationSeconds * 1000;
    }

    const placeholderMs = Number(schedule.placeholderSeconds || 10) * 1000;
    const startOffsetMs = Math.max(0, periodStart - hourStart, allocationEndMs);
    if (startOffsetMs + durationMs + placeholderMs > HOUR_MS) {
      continue;
    }

    entries.push(
      { ad, startOffsetMs, durationMs },
      { ad: null, startOffsetMs: startOffsetMs + durationMs, durationMs: placeholderMs }
    );
    allocationEndMs = startOffsetMs + durationMs + placeholderMs;
  }

  const elapsedInHour = currentTime - hourStart;
  for (const entry of entries) {
    if (elapsedInHour >= entry.startOffsetMs &&
      elapsedInHour < entry.startOffsetMs + entry.durationMs) return entry.ad;
  }

  const unscheduledAds = adsInOrder.filter((ad) =>
    ad.displaySchedule?.mode !== 'hourly' && ad.displaySchedule?.mode !== 'exclusive'
  );
  if (unscheduledAds.length > 0 && elapsedInHour >= allocationEndMs) {
    const turns = unscheduledAds.flatMap((ad) => [ad, null]);
    const turnIndex = Math.floor((elapsedInHour - allocationEndMs) / TURN_MS) % turns.length;
    return turns[turnIndex];
  }

  // Campaigns that do not fit this period are reconsidered in the next eligible period.
  return null;
}

