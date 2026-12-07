'use strict';

const {
  normalizeMarket,
  authorizeMarketScope,
  createBalancedJournal,
  canAcceptPassengerRide,
  canTransitionPayout
} = require('./domain');

const MAX_GPS_ACCURACY_METERS = 10000;

function assertPrincipal(principal) {
  if (!principal || principal.status !== 'active' || typeof principal.uid !== 'string') {
    const error = new Error('Unauthenticated or inactive principal');
    error.code = 'permission-denied';
    throw error;
  }
}

function assertScopedAdmin(principal, market) {
  assertPrincipal(principal);
  if (!['super_admin', 'service_admin', 'ride_admin', 'food_admin', 'parcel_admin', 'support_admin'].includes(principal.role)
      || !authorizeMarketScope(principal, market)) {
    const error = new Error('Admin is outside the requested market scope');
    error.code = 'permission-denied';
    throw error;
  }
}

function pointInRing(point, ring) {
  let inside = false;
  const [x, y] = point;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersects = ((yi > y) !== (yj > y))
      && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || Number.EPSILON) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

function resolveMarketFromGps({ latitude, longitude, accuracyMeters, serviceCode }, activeAreas) {
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90
      || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new TypeError('Valid GPS latitude and longitude are required');
  }
  if (!Number.isFinite(accuracyMeters) || accuracyMeters <= 0 || accuracyMeters > MAX_GPS_ACCURACY_METERS) {
    const error = new Error('GPS accuracy is insufficient; retry location verification');
    error.code = 'failed-precondition';
    throw error;
  }
  if (typeof serviceCode !== 'string' || !serviceCode.trim()) throw new TypeError('serviceCode is required');
  if (!Array.isArray(activeAreas)) throw new TypeError('activeAreas must be an array');

  const point = [longitude, latitude];
  const matches = activeAreas.filter(area => {
    if (!area || area.status !== 'active' || area.serviceCode !== serviceCode) return false;
    if (!Array.isArray(area.polygon) || area.polygon.length < 4) return false;
    return pointInRing(point, area.polygon);
  });
  if (matches.length !== 1) {
    const error = new Error(matches.length ? 'GPS point matches overlapping service areas' : 'No active service area covers this GPS point');
    error.code = 'failed-precondition';
    throw error;
  }
  return normalizeMarket(matches[0]);
}

function submitProviderApplication({ uid, providerType, displayName, market, acceptedProviderTypes }) {
  if (typeof uid !== 'string' || !uid.trim()) throw new TypeError('uid is required');
  if (typeof displayName !== 'string' || !displayName.trim()) throw new TypeError('displayName is required');
  if (!Array.isArray(acceptedProviderTypes) || !acceptedProviderTypes.includes(providerType)) {
    const error = new Error('Provider type is not enabled');
    error.code = 'failed-precondition';
    throw error;
  }
  const verifiedMarket = normalizeMarket(market);
  return Object.freeze({
    uid,
    providerType,
    displayName: displayName.trim(),
    market: verifiedMarket,
    status: 'pending',
    verification: Object.freeze({ identity: 'not_started', face: 'not_started', documents: 'not_started' })
  });
}

function approveProvider({ principal, application, approvedProviderType, nowIso }) {
  assertPrincipal(principal);
  if (!application || application.status !== 'pending') {
    const error = new Error('Only pending provider applications can be approved');
    error.code = 'failed-precondition';
    throw error;
  }
  assertScopedAdmin(principal, application.market);
  if (approvedProviderType !== application.providerType) {
    const error = new Error('Approved provider type must match the submitted application');
    error.code = 'invalid-argument';
    throw error;
  }
  if (typeof nowIso !== 'string' || Number.isNaN(Date.parse(nowIso))) throw new TypeError('valid nowIso is required');
  return Object.freeze({
    ...application,
    status: 'approved',
    approvedAt: nowIso,
    approvedBy: principal.uid
  });
}

function postJournalOnce({ principal, transaction, existingIdempotencyKeys }) {
  assertPrincipal(principal);
  const journal = createBalancedJournal(transaction);
  assertScopedAdmin(principal, journal.market);
  if (!Array.isArray(existingIdempotencyKeys)) throw new TypeError('existingIdempotencyKeys is required');
  if (existingIdempotencyKeys.includes(journal.idempotencyKey)) {
    return Object.freeze({ created: false, reason: 'duplicate', journal: null });
  }
  return Object.freeze({ created: true, reason: 'new', journal });
}

function transitionPayout({ principal, payout, nextStatus, nowIso }) {
  assertPrincipal(principal);
  if (!payout || !payout.market) throw new TypeError('payout market is required');
  assertScopedAdmin(principal, payout.market);
  if (!canTransitionPayout(payout.status, nextStatus)) {
    const error = new Error('Invalid payout state transition');
    error.code = 'failed-precondition';
    throw error;
  }
  if (typeof nowIso !== 'string' || Number.isNaN(Date.parse(nowIso))) throw new TypeError('valid nowIso is required');
  return Object.freeze({ ...payout, status: nextStatus, updatedAt: nowIso, updatedBy: principal.uid });
}

module.exports = {
  MAX_GPS_ACCURACY_METERS,
  pointInRing,
  resolveMarketFromGps,
  submitProviderApplication,
  approveProvider,
  postJournalOnce,
  transitionPayout,
  canAcceptPassengerRide
};
