import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateAdPrice } from '../lib/adPricing.js';

function createDb(priceConfig) {
  return {
    collection(name) {
      assert.equal(name, 'config');
      return {
        doc(id) {
          assert.equal(id, 'adPrices');
          return {
            async get() {
              return {
                exists: priceConfig !== null,
                data: () => priceConfig,
              };
            },
          };
        },
      };
    },
  };
}

test('calculates server prices from configured daily rates and duration multipliers', async () => {
  const db = createDb({ prices: { 2: 700 } });

  assert.equal(await calculateAdPrice(db, 2, 'day', 3), 2100);
  assert.equal(await calculateAdPrice(db, 2, 'week', 1), 4200);
  assert.equal(await calculateAdPrice(db, 2, 'month', 2), 28000);
});

test('uses the server default price when no configured rate exists', async () => {
  assert.equal(await calculateAdPrice(createDb(null), 1, 'week', 1), 3000);
});

test('rejects invalid ad pricing parameters', async () => {
  await assert.rejects(calculateAdPrice(createDb(null), 6, 'day', 1), TypeError);
  await assert.rejects(calculateAdPrice(createDb(null), 1, 'year', 1), TypeError);
  await assert.rejects(calculateAdPrice(createDb(null), 1, 'day', 0), TypeError);
});

test('rejects a malformed configured price instead of silently substituting a default', async () => {
  await assert.rejects(
    calculateAdPrice(createDb({ prices: { 1: 'invalid' } }), 1, 'day', 1),
    RangeError,
  );
});
