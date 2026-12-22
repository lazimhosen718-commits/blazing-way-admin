"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  MAX_RIDE_DISPATCH_DISTANCE_KM,
  MAX_SERVICE_TRIP_DISTANCE_KM,
  isWithinMaxServiceDistanceKm,
  hasValidGpsCoordinates,
  rideDistanceKm
} = require("./ride-dispatch-policy");

test("dispatch hard limit is 200 km", () => {
  assert.equal(MAX_RIDE_DISPATCH_DISTANCE_KM, 200);
});

test("accepts only valid latitude and longitude ranges", () => {
  assert.equal(hasValidGpsCoordinates(23.8103, 90.4125), true);
  assert.equal(hasValidGpsCoordinates(-90, 180), true);
  assert.equal(hasValidGpsCoordinates(91, 90), false);
  assert.equal(hasValidGpsCoordinates(23, -181), false);
  assert.equal(hasValidGpsCoordinates(null, 90), false);
});

test("calculates GPS distance in kilometers", () => {
  const distance = rideDistanceKm(23.8103, 90.4125, 23.8103, 90.4125);
  assert.equal(distance, 0);
  assert.ok(rideDistanceKm(23.8103, 90.4125, 24.0, 90.5) > 0);
});

test("refuses to calculate distance from missing or invalid GPS", () => {
  assert.throws(() => rideDistanceKm(null, 90, 23, 90), TypeError);
  assert.throws(() => rideDistanceKm(23, 181, 23, 90), TypeError);
});

test("global service trip distance hard limit is 200 km", () => {
  assert.equal(MAX_SERVICE_TRIP_DISTANCE_KM, 200);
  assert.equal(isWithinMaxServiceDistanceKm(200), true);
  assert.equal(isWithinMaxServiceDistanceKm(199.99), true);
  assert.equal(isWithinMaxServiceDistanceKm(200.01), false);
  assert.equal(isWithinMaxServiceDistanceKm(0), false);
  assert.equal(isWithinMaxServiceDistanceKm(NaN), false);
  assert.equal(isWithinMaxServiceDistanceKm(Infinity), false);
});
