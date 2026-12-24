"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  MIN_LOCATION_UPDATE_INTERVAL_MS,
  validateLocationConsent,
  validateCoordinates,
  canPublishLocation
} = require("./device-location-sharing");

test("consent must be explicit boolean and purpose must be allowlisted", () => {
  assert.equal(validateLocationConsent(true, "support_case").valid, true);
  assert.equal(validateLocationConsent(true, "active_service_safety").valid, true);
  assert.equal(validateLocationConsent(true, "marketing").reason, "location_purpose_invalid");
  assert.equal(validateLocationConsent("true", "support_case").reason, "consent_boolean_required");
  assert.equal(validateLocationConsent(false, null).valid, true);
});

test("GPS coordinates accept valid boundary values and reject invalid values", () => {
  assert.equal(validateCoordinates({ latitude: -90, longitude: 180 }).valid, true);
  assert.equal(validateCoordinates({ latitude: 90.001, longitude: 0 }).reason, "coordinates_invalid");
  assert.equal(validateCoordinates({ latitude: 0, longitude: -180.001 }).reason, "coordinates_invalid");
  assert.equal(validateCoordinates({ latitude: NaN, longitude: 0 }).reason, "coordinates_invalid");
  assert.equal(validateCoordinates({ latitude: 0, longitude: Infinity }).reason, "coordinates_invalid");
});

test("GPS accuracy is optional and bounded without rejecting low quality fixes", () => {
  assert.equal(validateCoordinates({ latitude: 0, longitude: 0 }).valid, true);
  assert.equal(validateCoordinates({ latitude: 0, longitude: 0, accuracyMeters: 0 }).valid, true);
  assert.equal(validateCoordinates({ latitude: 0, longitude: 0, accuracyMeters: 999999 }).location.accuracyMeters, 100000);
  assert.equal(validateCoordinates({ latitude: 0, longitude: 0, accuracyMeters: -1 }).reason, "accuracy_invalid");
});

test("location updates are rate-limited to at least ten seconds", () => {
  assert.equal(canPublishLocation(null, 1000), true);
  assert.equal(canPublishLocation(1000, 1000 + MIN_LOCATION_UPDATE_INTERVAL_MS - 1), false);
  assert.equal(canPublishLocation(1000, 1000 + MIN_LOCATION_UPDATE_INTERVAL_MS), true);
  assert.equal(canPublishLocation(2000, 1000), false);
});
