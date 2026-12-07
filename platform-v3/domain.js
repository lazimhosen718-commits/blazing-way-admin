'use strict';

const MARKET_KEYS = ['countryCode', 'serviceCode', 'areaId'];

function assertNonEmptyString(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(field + ' must be a non-empty string');
  }
}

function normalizeMarket(market) {
  if (!market || typeof market !== 'object') throw new TypeError('market is required');
  const result = {};
  for (const key of MARKET_KEYS) {
    assertNonEmptyString(market[key], 'market.' + key);
    result[key] = market[key].trim().toUpperCase();
  }
  return Object.freeze(result);
}

function authorizeMarketScope(principal, market) {
  if (!principal || typeof principal !== 'object') return false;
  if (principal.role === 'super_admin') return true;
  if (!Array.isArray(principal.scopes)) return false;
  const target = normalizeMarket(market);
  return principal.scopes.some(scope => {
    try {
      const candidate = normalizeMarket(scope);
      return MARKET_KEYS.every(key => candidate[key] === target[key]);
    } catch (_) {
      return false;
    }
  });
}

function createBalancedJournal(input) {
  if (!input || typeof input !== 'object') throw new TypeError('transaction is required');
  assertNonEmptyString(input.idempotencyKey, 'idempotencyKey');
  assertNonEmptyString(input.eventType, 'eventType');
  assertNonEmptyString(input.sourceEventId, 'sourceEventId');
  assertNonEmptyString(input.currency, 'currency');
  const market = normalizeMarket(input.market);
  if (!Array.isArray(input.entries) || input.entries.length < 2) {
    throw new TypeError('at least two journal entries are required');
  }
  const seen = new Set();
  let total = 0;
  const entries = input.entries.map((entry, index) => {
    assertNonEmptyString(entry.accountId, 'entries[' + index + '].accountId');
    if (seen.has(entry.accountId)) throw new TypeError('duplicate accountId in transaction');
    seen.add(entry.accountId);
    if (!Number.isSafeInteger(entry.amountMinor) || entry.amountMinor === 0) {
      throw new TypeError('amountMinor must be a non-zero safe integer');
    }
    if (entry.currency !== input.currency) throw new TypeError('mixed currencies are forbidden');
    total += entry.amountMinor;
    if (!Number.isSafeInteger(total)) throw new TypeError('journal total exceeds safe integer range');
    return Object.freeze({
      accountId: entry.accountId,
      amountMinor: entry.amountMinor,
      currency: entry.currency
    });
  });
  if (total !== 0) throw new RangeError('journal transaction must balance to zero');
  return Object.freeze({
    schemaVersion: 3,
    idempotencyKey: input.idempotencyKey,
    eventType: input.eventType,
    sourceEventId: input.sourceEventId,
    currency: input.currency,
    market,
    entries: Object.freeze(entries),
    immutable: true
  });
}

function canAcceptPassengerRide(provider, rideType) {
  if (!provider || provider.status !== 'approved') return false;
  if (rideType === 'bike') return provider.providerType === 'bike_driver';
  if (rideType === 'car') return provider.providerType === 'car_driver';
  return false;
}

const PAYOUT_TRANSITIONS = Object.freeze({
  requested: ['under_review', 'rejected'],
  under_review: ['approved', 'rejected'],
  approved: ['processing', 'failed'],
  processing: ['paid', 'failed'],
  failed: ['processing'],
  paid: [],
  rejected: []
});

function canTransitionPayout(from, to) {
  return Array.isArray(PAYOUT_TRANSITIONS[from]) && PAYOUT_TRANSITIONS[from].includes(to);
}

module.exports = {
  normalizeMarket,
  authorizeMarketScope,
  createBalancedJournal,
  canAcceptPassengerRide,
  canTransitionPayout
};
