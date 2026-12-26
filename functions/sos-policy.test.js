"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getVerifiedSosPhoneDecision, getSosAccuracyDecision, getRideSosEligibilityDecision, getSosRateLimitDecision } = require("./sos-policy");

test("SOS phone verification requires a valid Firebase Auth phone claim matching the profile", () => {
  assert.deepEqual(getVerifiedSosPhoneDecision({ profilePhone: "01712345678", authPhone: "+8801712345678" }), {
    allowed: true, phone: "+8801712345678"
  });
  assert.deepEqual(getVerifiedSosPhoneDecision({ profilePhone: "+8801712345678", authPhone: "01712345678" }), {
    allowed: true, phone: "+8801712345678"
  });
  assert.deepEqual(getVerifiedSosPhoneDecision({ profilePhone: "01712345678", authPhone: "+8801812345678" }), {
    allowed: false, reason: "verified_phone_mismatch"
  });
  for (const input of [
    { profilePhone: "01712345678", authPhone: "" },
    { profilePhone: "", authPhone: "+8801712345678" },
    { profilePhone: "not-a-phone", authPhone: "+8801712345678" },
    { profilePhone: "01712345678", authPhone: "not-a-phone" }
  ]) assert.equal(getVerifiedSosPhoneDecision(input).allowed, false);
});

test("SOS accepts every finite non-negative GPS accuracy without an arbitrary cutoff", () => {
  for (const accuracy of [0, 1, 100, 2500, 10000, 25000, 1000000000]) {
    assert.deepEqual(getSosAccuracyDecision(accuracy), { allowed: true, accuracy });
  }
});

test("SOS rejects missing, non-numeric, non-finite and negative GPS accuracy", () => {
  for (const accuracy of [undefined, null, "25", NaN, Infinity, -0.01]) {
    assert.deepEqual(getSosAccuracyDecision(accuracy), {
      allowed: false,
      reason: "accuracy_invalid"
    });
  }
});

test("Ride SOS is allowed only for the owning Customer on an active Ride with an approved Bike/Car driver", () => {
  const ride = { passengerId: "customer-1", driverId: "driver-1", status: "accepted" };
  const customer = { role: "passenger" };
  const driver = { status: "approved", vehicleType: "bike" };
  assert.deepEqual(getRideSosEligibilityDecision({ ride, customer, driver, uid: "customer-1" }), {
    allowed: true,
    driverId: "driver-1"
  });
  assert.deepEqual(getRideSosEligibilityDecision({
    ride: { ...ride, status: "in_progress" }, customer, driver: { ...driver, vehicleType: "car" }, uid: "customer-1"
  }), { allowed: true, driverId: "driver-1" });
});

test("Ride SOS rejects another Customer, missing assignment, and completed/cancelled rides", () => {
  const customer = { role: "passenger" };
  const driver = { status: "approved", vehicleType: "bike" };
  const base = { passengerId: "customer-1", driverId: "driver-1", status: "accepted" };
  for (const input of [
    { ride: base, customer, driver, uid: "attacker" },
    { ride: { ...base, driverId: "" }, customer, driver, uid: "customer-1" },
    { ride: { ...base, status: "completed" }, customer, driver, uid: "customer-1" },
    { ride: { ...base, status: "cancelled" }, customer, driver, uid: "customer-1" }
  ]) {
    assert.equal(getRideSosEligibilityDecision(input).allowed, false);
  }
});

test("Ride SOS rejects unapproved, Food and Parcel drivers", () => {
  const ride = { passengerId: "customer-1", driverId: "driver-1", status: "accepted" };
  const customer = { role: "passenger" };
  for (const driver of [
    { status: "pending", vehicleType: "bike" },
    { status: "approved", vehicleType: "food" },
    { status: "approved", vehicleType: "parcel" },
    null
  ]) {
    assert.equal(getRideSosEligibilityDecision({ ride, customer, driver, uid: "customer-1" }).allowed, false);
  }
});

test("Ride SOS rejects missing or non-passenger Customer profiles", () => {
  const ride = { passengerId: "customer-1", driverId: "driver-1", status: "accepted" };
  const driver = { status: "approved", vehicleType: "bike" };
  for (const customer of [null, {}, { role: "food_customer" }]) {
    assert.equal(getRideSosEligibilityDecision({ ride, customer, driver, uid: "customer-1" }).allowed, false);
  }
});

test("SOS rate limit allows five requests in a ten-minute window", () => {
  let state;
  for (let count = 0; count < 5; count++) {
    const result = getSosRateLimitDecision({ state, now: 1000000 + count * 1000 });
    assert.equal(result.allowed, true);
    state = result.state;
  }
  assert.deepEqual(getSosRateLimitDecision({ state, now: 1005000 }), {
    allowed: false, reason: "rate_limited", retryAfterMs: 595000
  });
});

test("SOS rate limit resets after the window and fails closed on invalid configuration", () => {
  assert.deepEqual(getSosRateLimitDecision({
    state: { windowStartMs: 1000000, count: 5 }, now: 1600000
  }), { allowed: true, state: { windowStartMs: 1600000, count: 1 } });
  assert.equal(getSosRateLimitDecision({ state: {}, now: NaN }).allowed, false);
});
test("SOS rate limit fails closed on corrupted or future persisted state", () => {
  for (const state of [
    {},
    { windowStartMs: 1000000, count: 0 },
    { windowStartMs: 1000000, count: 1.5 },
    { windowStartMs: 2000000, count: 1 }
  ]) {
    const result = getSosRateLimitDecision({ state, now: 1500000 });
    assert.deepEqual(result, { allowed: false, reason: "rate_limit_state_invalid" });
  }
});
