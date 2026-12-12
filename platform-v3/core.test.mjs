import test from "node:test";
import assert from "node:assert/strict";
import {
  validateMarketTuple, isAdminAllowed, resolveVerifiedArea,
  validateJournalTransaction, validateMigrationApproval
} from "./core.mjs";

const market = { countryId: "BD", serviceId: "ride", areaId: "dhaka-central" };
const polygonArea = {
  ...market, status: "active", boundaryStatus: "verified",
  polygon: [[90, 23], [91, 23], [91, 24], [90, 24]]
};

test("market tuple requires all three validated dimensions", () => {
  assert.equal(validateMarketTuple(market).ok, true);
  assert.equal(validateMarketTuple({ countryId: "BD", serviceId: "ride" }).ok, false);
});

test("admin authorization requires permission and exact market scope", () => {
  const admin = { kind: "service_admin", permissions: ["orders:read"], scopes: [market] };
  assert.equal(isAdminAllowed(admin, market, "orders:read"), true);
  assert.equal(isAdminAllowed(admin, { ...market, areaId: "other-area" }, "orders:read"), false);
  assert.equal(isAdminAllowed(admin, market, "wallet:write"), false);
  assert.equal(isAdminAllowed({ ...admin, disabled: true }, market, "orders:read"), false);
  assert.equal(isAdminAllowed({ kind: "super_admin", immutable: true }, market, "anything"), true);
  assert.equal(isAdminAllowed({ kind: "super_admin", immutable: false }, market, "anything"), false);
});

test("GPS resolves only active verified polygons and returns no coordinates", () => {
  const result = resolveVerifiedArea({ latitude: 23.5, longitude: 90.5, accuracyMeters: 15, areas: [polygonArea] });
  assert.deepEqual(result, { ok: true, market });
  assert.equal("latitude" in result, false);
  assert.equal(resolveVerifiedArea({ latitude: 23.5, longitude: 90.5, accuracyMeters: 15, areas: [{ ...polygonArea, status: "inactive" }] }).ok, false);
  assert.equal(resolveVerifiedArea({ latitude: 23.5, longitude: 90.5, accuracyMeters: 15, areas: [{ ...polygonArea, boundaryStatus: "draft" }] }).ok, false);
  assert.equal(resolveVerifiedArea({ latitude: 25, longitude: 95, accuracyMeters: 15, areas: [polygonArea] }).ok, false);
  assert.equal(resolveVerifiedArea({ latitude: 23.5, longitude: 90.5, accuracyMeters: 150, areas: [polygonArea] }).ok, true);
  // Accuracy has no upper threshold; only a valid finite non-negative GPS value is required.
  assert.equal(resolveVerifiedArea({ latitude: 23.5, longitude: 90.5, accuracyMeters: 1000000000, areas: [polygonArea] }).ok, true);
  assert.equal(resolveVerifiedArea({ latitude: 23.5, longitude: 90.5, accuracyMeters: -1, areas: [polygonArea] }).reason, "invalid_or_low_confidence_location");
  assert.equal(resolveVerifiedArea({ latitude: 23.5, longitude: 90.5, accuracyMeters: Number.POSITIVE_INFINITY, areas: [polygonArea] }).reason, "invalid_or_low_confidence_location");
  assert.equal(resolveVerifiedArea({ latitude: 23.5, longitude: 90.5, accuracyMeters: 15, areas: [{ ...polygonArea, polygon: [[190, 23], [191, 23], [191, 24], [190, 24]] }] }).ok, false);
  assert.equal(resolveVerifiedArea({ latitude: 23.5, longitude: 90.5, accuracyMeters: 15, areas: [{ ...polygonArea, areaId: "x" }] }).ok, false);
  assert.equal(resolveVerifiedArea({ latitude: 23.5, longitude: 90.5, accuracyMeters: 15, areas: [{ ...polygonArea, polygon: [[90, 23], [91, 23], [91, 95], [90, 24]] }] }).ok, false);
});

test("journal requires integer minor units, source, idempotency and balanced entries", () => {
  const tx = {
    idempotencyKey: "ride:booking123:settle:v1",
    sourceEventId: "booking123",
    currency: "BDT",
    market,
    entries: [
      { accountId: "customer-clearing", debitMinor: 10000, creditMinor: 0 },
      { accountId: "driver-payable", debitMinor: 0, creditMinor: 9500 },
      { accountId: "platform-revenue", debitMinor: 0, creditMinor: 500 }
    ]
  };
  assert.equal(validateJournalTransaction(tx).ok, true);
  assert.equal(validateJournalTransaction({ ...tx, entries: tx.entries.slice(0, 2) }).reason, "unbalanced_journal");
  assert.equal(validateJournalTransaction({ ...tx, entries: tx.entries.map(e => ({ ...e, debitMinor: 0.5 })) }).ok, false);
  assert.equal(validateJournalTransaction({ ...tx, idempotencyKey: "x" }).ok, false);
});

test("migration is additive, reconciled, reversible and explicitly approved", () => {
  const complete = {
    mode: "additive_shadow", deleteLegacy: false, overwriteLegacy: false,
    snapshotVerified: true, checksumVerified: true, identityCountsReconciled: true,
    moneyTotalsReconciled: true, rollbackTested: true, explicitCutoverApproval: true
  };
  assert.equal(validateMigrationApproval(complete).ok, true);
  assert.equal(validateMigrationApproval({ ...complete, deleteLegacy: true }).ok, false);
  assert.equal(validateMigrationApproval({ ...complete, moneyTotalsReconciled: false }).ok, false);
  assert.equal(validateMigrationApproval({ ...complete, explicitCutoverApproval: false }).ok, false);
});
