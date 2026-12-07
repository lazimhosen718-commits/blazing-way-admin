'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeMarket,
  authorizeMarketScope,
  createBalancedJournal,
  canAcceptPassengerRide,
  canTransitionPayout
} = require('./domain');

const market = { countryCode: 'BD', serviceCode: 'RIDE', areaId: 'DHAKA-NORTH' };

test('market tuple is normalized and requires all dimensions', () => {
  assert.deepEqual(normalizeMarket(market), {
    countryCode: 'BD', serviceCode: 'RIDE', areaId: 'DHAKA-NORTH'
  });
  assert.throws(() => normalizeMarket({ countryCode: 'BD', serviceCode: 'RIDE' }));
});

test('scoped admin must match country, service and area; Super Admin is global', () => {
  assert.equal(authorizeMarketScope({ role: 'service_admin', scopes: [market] }, market), true);
  assert.equal(authorizeMarketScope({
    role: 'service_admin',
    scopes: [{ countryCode: 'BD', serviceCode: 'FOOD', areaId: 'DHAKA-NORTH' }]
  }, market), false);
  assert.equal(authorizeMarketScope({ role: 'super_admin' }, market), true);
  assert.equal(authorizeMarketScope({ role: 'service_admin', scopes: [] }, market), false);
});

test('journal requires exact zero-sum integer minor units and freezes the result', () => {
  const journal = createBalancedJournal({
    idempotencyKey: 'ride:booking-123:settlement:v1',
    eventType: 'ride_settlement',
    sourceEventId: 'booking-123',
    currency: 'BDT',
    market,
    entries: [
      { accountId: 'customer-clearing', amountMinor: -10000, currency: 'BDT' },
      { accountId: 'driver-payable', amountMinor: 9500, currency: 'BDT' },
      { accountId: 'driver-incentive-payable', amountMinor: 250, currency: 'BDT' },
      { accountId: 'platform-income', amountMinor: 250, currency: 'BDT' }
    ]
  });
  assert.equal(journal.schemaVersion, 3);
  assert.equal(journal.immutable, true);
  assert.equal(Object.isFrozen(journal.entries), true);
  assert.throws(() => createBalancedJournal({
    idempotencyKey: 'bad', eventType: 'x', sourceEventId: 'y',
    currency: 'BDT', market,
    entries: [
      { accountId: 'a', amountMinor: -100, currency: 'BDT' },
      { accountId: 'b', amountMinor: 99, currency: 'BDT' }
    ]
  }), /balance to zero/);
});

test('journal rejects floating point, mixed currency and duplicate accounts', () => {
  const base = {
    idempotencyKey: 'k', eventType: 'x', sourceEventId: 'y',
    currency: 'BDT', market,
    entries: [
      { accountId: 'a', amountMinor: -100, currency: 'BDT' },
      { accountId: 'b', amountMinor: 100, currency: 'BDT' }
    ]
  };
  assert.throws(() => createBalancedJournal({
    ...base, entries: [{ ...base.entries[0], amountMinor: -1.5 }, base.entries[1]]
  }), /safe integer/);
  assert.throws(() => createBalancedJournal({
    ...base, entries: [base.entries[0], { ...base.entries[1], currency: 'USD' }]
  }), /mixed currencies/);
  assert.throws(() => createBalancedJournal({
    ...base, entries: [base.entries[0], { ...base.entries[1], accountId: 'a' }]
  }), /duplicate accountId/);
});

test('passenger ride eligibility is separated by approved provider type', () => {
  assert.equal(canAcceptPassengerRide({ status: 'approved', providerType: 'bike_driver' }, 'bike'), true);
  assert.equal(canAcceptPassengerRide({ status: 'approved', providerType: 'bike_driver' }, 'car'), false);
  assert.equal(canAcceptPassengerRide({ status: 'approved', providerType: 'food_rider' }, 'bike'), false);
  assert.equal(canAcceptPassengerRide({ status: 'pending', providerType: 'car_driver' }, 'car'), false);
});

test('payout state machine rejects unsafe skips and terminal rewrites', () => {
  assert.equal(canTransitionPayout('requested', 'under_review'), true);
  assert.equal(canTransitionPayout('requested', 'paid'), false);
  assert.equal(canTransitionPayout('processing', 'paid'), true);
  assert.equal(canTransitionPayout('paid', 'processing'), false);
});
