"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getSosAccuracyDecision, getRideSosEligibilityDecision } = require("./sos-policy");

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
