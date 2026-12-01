import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateDisplayAdPricing, selectDisplayAd } from '../lib/displayAdSchedule.js';

test('hourly display minutes are evenly distributed across 24 hours', () => {
  const oneHour = calculateDisplayAdPricing('hour', 1);
  const twoHours = calculateDisplayAdPricing('hour', 2);

  assert.equal(oneHour.total, 15);
  assert.equal(oneHour.displaySecondsPerPeriod, 150);
  assert.equal(twoHours.total, 30);
  assert.equal(twoHours.totalAdDisplayMinutes, 120);
  assert.equal(twoHours.displaySecondsPerPeriod, 300);
  assert.equal(calculateDisplayAdPricing('hour', 24).scheduleMode, 'exclusive');
});

test('multi-day campaigns distribute 60 display minutes per day across eight periods', () => {
  assert.equal(calculateDisplayAdPricing('day', 1).scheduleMode, 'exclusive');
  assert.equal(calculateDisplayAdPricing('day', 1).total, 50);
  assert.equal(calculateDisplayAdPricing('day', 7).scheduleMode, 'hourly');
  assert.equal(calculateDisplayAdPricing('day', 7).total, 315);
  assert.equal(calculateDisplayAdPricing('day', 7).totalAdDisplayMinutes, 420);
  assert.equal(calculateDisplayAdPricing('day', 7).periodsPerDay, 8);
  assert.equal(calculateDisplayAdPricing('day', 7).displaySecondsPerPeriod, 450);
});

test('rejects unsupported duration units and quantities', () => {
  assert.throws(() => calculateDisplayAdPricing('hour', 0), RangeError);
  assert.throws(() => calculateDisplayAdPricing('hour', 25), RangeError);
  assert.throws(() => calculateDisplayAdPricing('day', 8), RangeError);
  assert.throws(() => calculateDisplayAdPricing('week', 1), TypeError);
});

test('exclusive campaigns take the slot for their full active window', () => {
  const exclusive = {
    id: 'exclusive',
    startDate: '2025-01-01T00:00:00.000Z',
    endDate: '2025-01-02T00:00:00.000Z',
    displaySchedule: { mode: 'exclusive' },
  };
  const hourly = {
    id: 'hourly',
    startDate: '2025-01-01T00:00:00.000Z',
    endDate: '2025-01-02T00:00:00.000Z',
    displaySchedule: { mode: 'hourly', impressionsPerHour: 1 },
  };

  assert.equal(selectDisplayAd([hourly, exclusive], Date.parse('2025-01-01T12:00:00Z')), exclusive);
  assert.equal(selectDisplayAd([hourly, exclusive], Date.parse('2025-01-02T00:00:00Z')), null);
});

test('hourly ad blocks play continuously, with a placeholder turn between ads', () => {
  const firstAd = {
    id: 'first',
    displaySchedule: { mode: 'hourly', periodsPerDay: 24, displaySecondsPerPeriod: 300 },
  };
  const secondAd = {
    id: 'second',
    displaySchedule: { mode: 'hourly', periodsPerDay: 24, displaySecondsPerPeriod: 300 },
  };

  assert.equal(selectDisplayAd([firstAd, secondAd], 0), firstAd);
  assert.equal(selectDisplayAd([firstAd, secondAd], 299_999), firstAd);
  assert.equal(selectDisplayAd([firstAd, secondAd], 300_000), null);
  assert.equal(selectDisplayAd([firstAd, secondAd], 310_000), secondAd);
  assert.equal(selectDisplayAd([firstAd, secondAd], 610_000), null);
  assert.equal(selectDisplayAd([firstAd, secondAd], 3_600_000), firstAd);
});

test('multi-day campaigns play in eight periods spaced across each day', () => {
  const ad = {
    id: 'multi-day',
    startDate: '2025-01-01T00:00:00.000Z',
    endDate: '2025-01-08T00:00:00.000Z',
    displaySchedule: { mode: 'hourly', periodsPerDay: 8, displaySecondsPerPeriod: 450 },
  };
  const midnight = Date.parse('2025-01-01T00:00:00.000Z');

  assert.equal(selectDisplayAd([ad], midnight), ad);
  assert.equal(selectDisplayAd([ad], midnight + 450_000), null);
  assert.equal(selectDisplayAd([ad], midnight + 60 * 60 * 1000), null);
  assert.equal(selectDisplayAd([ad], midnight + 3 * 60 * 60 * 1000), ad);
});

test('hourly campaign periods are anchored to their start date', () => {
  const start = Date.parse('2025-01-01T01:00:00.000Z');
  const ad = {
    id: 'off-boundary',
    startDate: new Date(start).toISOString(),
    endDate: new Date(start + 7 * 86400000).toISOString(),
    duration: 7,
    displaySchedule: { mode: 'hourly', periodsPerDay: 8, displaySecondsPerPeriod: 450 },
  };

  assert.equal(selectDisplayAd([ad], start), ad);
  assert.equal(selectDisplayAd([ad], start + 450_000), null);
});

test('hourly campaigns reserve capacity before later campaigns are allocated', () => {
  const makeAd = (id, displaySecondsPerPeriod) => ({
    id,
    displaySchedule: { mode: 'hourly', periodsPerDay: 24, displaySecondsPerPeriod },
  });
  const firstAd = makeAd('first', 2000);
  const queuedAd = makeAd('queued', 2000);
  const fittingAd = makeAd('fitting', 500);

  assert.equal(selectDisplayAd([firstAd, queuedAd, fittingAd], 0), firstAd);
  assert.equal(selectDisplayAd([firstAd, queuedAd, fittingAd], 2_010_000), fittingAd);
});

test('unscheduled campaigns rotate after scheduled blocks finish', () => {
  const scheduledAd = {
    id: 'scheduled',
    displaySchedule: { mode: 'hourly', periodsPerDay: 24, displaySecondsPerPeriod: 300 },
  };
  const firstUnscheduledAd = { id: 'first-unscheduled' };
  const secondUnscheduledAd = { id: 'second-unscheduled' };

  assert.equal(selectDisplayAd([scheduledAd, firstUnscheduledAd, secondUnscheduledAd], 310_000), firstUnscheduledAd);
  assert.equal(selectDisplayAd([scheduledAd, firstUnscheduledAd, secondUnscheduledAd], 320_000), null);
  assert.equal(selectDisplayAd([scheduledAd, firstUnscheduledAd, secondUnscheduledAd], 330_000), secondUnscheduledAd);
});

test('older hourly schedule records use the corrected continuous display formula', () => {
  const hourly = {
    id: 'legacy-hourly',
    duration: 1,
    displaySchedule: { mode: 'hourly', impressionsPerHour: 2 },
  };
  const multiDay = {
    id: 'legacy-multi-day',
    duration: 7,
    displaySchedule: { mode: 'hourly', impressionsPerHour: 1 },
  };
  const midnight = Date.parse('2025-01-01T00:00:00.000Z');

  assert.equal(selectDisplayAd([hourly], 299_999), hourly);
  assert.equal(selectDisplayAd([hourly], 300_000), null);
  assert.equal(selectDisplayAd([multiDay], midnight + 60 * 60 * 1000), null);
  assert.equal(selectDisplayAd([multiDay], midnight + 3 * 60 * 60 * 1000), multiDay);
});
