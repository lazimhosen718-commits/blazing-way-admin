/**
 * BLAZING-WAY V3 domain core.
 * Pure validation only: no Firebase, network, clock, persistence or legacy imports.
 */

const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{1,63}$/;
const CURRENCY = /^[A-Z]{3}$/;

export function validateMarketTuple(tuple) {
  if (!tuple || typeof tuple !== "object") return { ok: false, reason: "market_tuple_required" };
  const { countryId, serviceId, areaId } = tuple;
  if (![countryId, serviceId, areaId].every((v) => typeof v === "string" && ID.test(v))) {
    return { ok: false, reason: "invalid_market_tuple" };
  }
  return { ok: true, value: Object.freeze({ countryId, serviceId, areaId }) };
}

export function isAdminAllowed(principal, requiredMarket, requiredPermission) {
  if (!principal || principal.disabled === true) return false;
  if (principal.kind === "super_admin" && principal.immutable === true) return true;
  if (principal.kind !== "service_admin" || !Array.isArray(principal.permissions)) return false;
  if (!principal.permissions.includes(requiredPermission)) return false;
  const expected = validateMarketTuple(requiredMarket);
  if (!expected.ok || !Array.isArray(principal.scopes)) return false;
  return principal.scopes.some((scope) => {
    const actual = validateMarketTuple(scope);
    return actual.ok &&
      actual.value.countryId === expected.value.countryId &&
      actual.value.serviceId === expected.value.serviceId &&
      actual.value.areaId === expected.value.areaId;
  });
}

function pointInPolygon(point, polygon) {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i];
    const [xj, yj] = polygon[j];
    const crosses = ((yi > y) !== (yj > y)) &&
      (x < ((xj - xi) * (y - yi)) / ((yj - yi) || Number.EPSILON) + xi);
    if (crosses) inside = !inside;
  }
  return inside;
}

/**
 * Resolve a GPS point only against an explicitly active, verified registry area.
 * Caller must discard coordinates after this check; this function returns only IDs.
 */
export function resolveVerifiedArea({ latitude, longitude, accuracyMeters, areas }) {
  if (![latitude, longitude, accuracyMeters].every(Number.isFinite) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180 ||
      accuracyMeters < 0 || accuracyMeters > 100) {
    return { ok: false, reason: "invalid_or_low_confidence_location" };
  }
  if (!Array.isArray(areas)) return { ok: false, reason: "registry_unavailable" };
  const match = areas.find((area) =>
    area?.status === "active" &&
    area?.boundaryStatus === "verified" &&
    validateMarketTuple(area).ok &&
    Array.isArray(area.polygon) &&
    area.polygon.length >= 4 &&
    area.polygon.every((p) =>
      Array.isArray(p) && p.length === 2 &&
      Number.isFinite(p[0]) && Number.isFinite(p[1]) &&
      p[0] >= -180 && p[0] <= 180 &&
      p[1] >= -90 && p[1] <= 90
    ) &&
    pointInPolygon([longitude, latitude], area.polygon)
  );
  if (!match) return { ok: false, reason: "outside_verified_service_area" };
  return {
    ok: true,
    market: { countryId: match.countryId, serviceId: match.serviceId, areaId: match.areaId }
  };
}

function validEntry(entry) {
  return entry && typeof entry.accountId === "string" && entry.accountId.length > 0 &&
    Number.isSafeInteger(entry.debitMinor) && entry.debitMinor >= 0 &&
    Number.isSafeInteger(entry.creditMinor) && entry.creditMinor >= 0 &&
    (entry.debitMinor > 0 || entry.creditMinor > 0) &&
    !(entry.debitMinor > 0 && entry.creditMinor > 0);
}

/**
 * Validate a balanced, immutable journal posting. Amounts are minor currency units.
 * Idempotency is represented by a required stable key; persistence layer must enforce
 * a unique key transactionally before appending.
 */
export function validateJournalTransaction(tx) {
  if (!tx || typeof tx !== "object") return { ok: false, reason: "transaction_required" };
  if (typeof tx.idempotencyKey !== "string" || !/^[a-zA-Z0-9:_-]{8,160}$/.test(tx.idempotencyKey)) {
    return { ok: false, reason: "idempotency_key_required" };
  }
  if (typeof tx.sourceEventId !== "string" || tx.sourceEventId.length < 3) {
    return { ok: false, reason: "source_event_required" };
  }
  if (!CURRENCY.test(tx.currency)) return { ok: false, reason: "invalid_currency" };
  const market = validateMarketTuple(tx.market);
  if (!market.ok) return market;
  if (!Array.isArray(tx.entries) || tx.entries.length < 2 || !tx.entries.every(validEntry)) {
    return { ok: false, reason: "invalid_entries" };
  }
  const debits = tx.entries.reduce((sum, e) => sum + e.debitMinor, 0);
  const credits = tx.entries.reduce((sum, e) => sum + e.creditMinor, 0);
  if (!Number.isSafeInteger(debits) || !Number.isSafeInteger(credits) || debits <= 0 || debits !== credits) {
    return { ok: false, reason: "unbalanced_journal" };
  }
  return {
    ok: true,
    value: Object.freeze({
      idempotencyKey: tx.idempotencyKey,
      sourceEventId: tx.sourceEventId,
      currency: tx.currency,
      market: market.value,
      entries: tx.entries.map((e) => Object.freeze({ ...e }))
    })
  };
}

/**
 * Migration gate: refuses destructive actions and requires exact reconciliation.
 * This is a preflight contract, not an automated data migration.
 */
export function validateMigrationApproval(plan) {
  if (!plan || plan.mode !== "additive_shadow") return { ok: false, reason: "additive_shadow_required" };
  if (plan.deleteLegacy !== false || plan.overwriteLegacy !== false) {
    return { ok: false, reason: "legacy_data_must_remain_unchanged" };
  }
  if (plan.snapshotVerified !== true || plan.checksumVerified !== true ||
      plan.identityCountsReconciled !== true || plan.moneyTotalsReconciled !== true ||
      plan.rollbackTested !== true) {
    return { ok: false, reason: "migration_gates_incomplete" };
  }
  if (plan.explicitCutoverApproval !== true) return { ok: false, reason: "explicit_cutover_approval_required" };
  return { ok: true };
}
