'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_GPS_ACCURACY_METERS,
  resolveMarketFromGps,
  submitProviderApplication,
  approveProvider,
  postJournalOnce,
  transitionPayout
} = require('./server-core');

const market = { countryCode: 'BD', serviceCode: 'RIDE', areaId: 'DHAKA-NORTH' };
const area = { ...market, status: 'active', polygon: [[90.3,23.7],[90.5,23.7],[90.5,23.9],[90.3,23.9],[90.3,23.7]] };
const superAdmin = { uid: 'root', role: 'super_admin', status: 'active', scopes: [] };
const scopedAdmin = { uid: 'ride-admin', role: 'ride_admin', status: 'active', scopes: [market] };

test('GPS market accuracy limit is 10 km inclusive', () => {
  assert.equal(MAX_GPS_ACCURACY_METERS, 10000);
  assert.deepEqual(resolveMarketFromGps({ latitude: 23.8, longitude: 90.4, accuracyMeters: 10000, serviceCode: 'RIDE' }, [area]), market);
  assert.throws(() => resolveMarketFromGps({ latitude: 23.8, longitude: 90.4, accuracyMeters: 10000.01, serviceCode: 'RIDE' }, [area]), { code: 'failed-precondition' });
});

test('GPS resolves exactly one active service area and returns market tuple only', () => {
  assert.deepEqual(resolveMarketFromGps({
    latitude: 23.8, longitude: 90.4, accuracyMeters: 15, serviceCode: 'RIDE'
  }, [area]), market);
});

test('GPS rejects poor accuracy, inactive areas, and uncovered points', () => {
  assert.throws(() => resolveMarketFromGps({
    latitude: 23.8, longitude: 90.4, accuracyMeters: 10001, serviceCode: 'RIDE'
  }, [area]), { code: 'failed-precondition' });
  assert.throws(() => resolveMarketFromGps({
    latitude: 23.8, longitude: 90.4, accuracyMeters: 10, serviceCode: 'RIDE'
  }, [{ ...area, status: 'disabled' }]), { code: 'failed-precondition' });
  assert.throws(() => resolveMarketFromGps({
    latitude: 24.8, longitude: 91.4, accuracyMeters: 10, serviceCode: 'RIDE'
  }, [area]), { code: 'failed-precondition' });
});

test('provider application is always pending and uses the resolved market', () => {
  const app = submitProviderApplication({
    uid: 'provider-1', providerType: 'bike_driver', displayName: 'Test Rider',
    market, acceptedProviderTypes: ['bike_driver', 'car_driver']
  });
  assert.equal(app.status, 'pending');
  assert.equal(app.market.areaId, 'DHAKA-NORTH');
  assert.throws(() => submitProviderApplication({
    uid: 'provider-1', providerType: 'merchant', displayName: 'X',
    market, acceptedProviderTypes: ['bike_driver']
  }), { code: 'failed-precondition' });
});

test('only active in-scope admins approve pending provider profiles', () => {
  const app = submitProviderApplication({
    uid: 'provider-1', providerType: 'bike_driver', displayName: 'Test Rider',
    market, acceptedProviderTypes: ['bike_driver']
  });
  const approved = approveProvider({
    principal: scopedAdmin, application: app, approvedProviderType: 'bike_driver',
    nowIso: '2026-12-07T12:00:00.000Z'
  });
  assert.equal(approved.status, 'approved');
  assert.equal(approved.approvedBy, 'ride-admin');
  assert.throws(() => approveProvider({
    principal: { uid: 'other', role: 'ride_admin', status: 'active', scopes: [] },
    application: app, approvedProviderType: 'bike_driver', nowIso: '2026-12-07T12:00:00.000Z'
  }), { code: 'permission-denied' });
});

test('journal posting validates balance, scope, and duplicate idempotency key', () => {
  const transaction = {
    idempotencyKey: 'ride:booking-1:settlement:v1', eventType: 'ride_settlement',
    sourceEventId: 'booking-1', currency: 'BDT', market,
    entries: [
      { accountId: 'customer-clearing', amountMinor: -10000, currency: 'BDT' },
      { accountId: 'driver-payable', amountMinor: 9500, currency: 'BDT' },
      { accountId: 'driver-incentive', amountMinor: 250, currency: 'BDT' },
      { accountId: 'platform-income', amountMinor: 250, currency: 'BDT' }
    ]
  };
  assert.equal(postJournalOnce({ principal: superAdmin, transaction, existingIdempotencyKeys: [] }).created, true);
  const duplicate = postJournalOnce({
    principal: superAdmin, transaction, existingIdempotencyKeys: [transaction.idempotencyKey]
  });
  assert.equal(duplicate.created, false);
  assert.throws(() => postJournalOnce({
    principal: { uid: 'other', role: 'ride_admin', status: 'active', scopes: [] },
    transaction, existingIdempotencyKeys: []
  }), { code: 'permission-denied' });
});

test('payout transition requires scoped active admin and valid state change', () => {
  const payout = { id: 'payout-1', status: 'requested', market, amountMinor: 5000 };
  const next = transitionPayout({
    principal: scopedAdmin, payout, nextStatus: 'under_review',
    nowIso: '2026-12-07T12:00:00.000Z'
  });
  assert.equal(next.status, 'under_review');
  assert.throws(() => transitionPayout({
    principal: scopedAdmin, payout, nextStatus: 'paid',
    nowIso: '2026-12-07T12:00:00.000Z'
  }), { code: 'failed-precondition' });
});
