"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { getPlatformServiceDecision, VALID_SERVICE_KEYS } = require("./platform-control");

test("allows services when global controls have not been configured", () => {
  assert.deepEqual(getPlatformServiceDecision(null, "bike_ride"), { allowed: true });
  assert.deepEqual(getPlatformServiceDecision({}, "food"), { allowed: true });
});

test("global Emergency Stop blocks every service", () => {
  for (const serviceKey of VALID_SERVICE_KEYS) {
    assert.equal(getPlatformServiceDecision({ emergencyStop: true }, serviceKey).reason, "global_emergency_stop");
  }
});

test("platform disabled blocks every service even if per-service switch is on", () => {
  assert.equal(
    getPlatformServiceDecision({ platformEnabled: false, serviceEnabled: { bike_ride: true } }, "bike_ride").reason,
    "global_emergency_stop"
  );
});

test("per-service switch blocks only the selected service", () => {
  const control = { platformEnabled: true, emergencyStop: false,
    serviceEnabled: { bike_ride: false, car_ride: true } };
  assert.equal(getPlatformServiceDecision(control, "bike_ride").reason, "service_disabled");
  assert.deepEqual(getPlatformServiceDecision(control, "car_ride"), { allowed: true });
  assert.deepEqual(getPlatformServiceDecision(control, "food"), { allowed: true });
});

test("rejects unknown service identifiers", () => {
  assert.equal(getPlatformServiceDecision({}, "untrusted_service").reason, "invalid_service_key");
});


test("new ride acceptance and timeout escalation obey global Emergency Stop", () => {
  const source = readFileSync(require.resolve("./index"), "utf8");
  const acceptStart = source.indexOf('exports.acceptRideOffer = onCall');
  const acceptEnd = source.indexOf('exports.createRideCompletionOtp = onCall', acceptStart);
  const acceptBody = source.slice(acceptStart, acceptEnd);
  assert.match(acceptBody, /tx\.get\(db\.collection\("platformSettings"\)\.doc\("globalOperations"\)\)/);
  assert.match(acceptBody, /getPlatformServiceDecision\(controlSnap\.exists \? controlSnap\.data\(\) : \{\}, serviceKey\)/);

  const scheduleStart = source.indexOf('exports.escalateTimedOutRideRequests = onSchedule');
  const scheduleEnd = source.indexOf('exports.acceptRideOffer = onCall', scheduleStart);
  const scheduleBody = source.slice(scheduleStart, scheduleEnd);
  assert.match(scheduleBody, /globalControl\.platformEnabled === false \|\| globalControl\.emergencyStop === true/);
  assert.match(scheduleBody, /getPlatformServiceDecision\(controlSnap\.exists \? controlSnap\.data\(\) : \{\}, serviceKey\)/);
});

test("merchant cannot accept a new Food order while Food is globally stopped", () => {
  const source = readFileSync(require.resolve("./index"), "utf8");
  const start = source.indexOf('exports.acceptFoodOrder = onCall');
  const end = source.indexOf('exports.assignFoodRider = onCall', start);
  const body = source.slice(start, end);
  assert.match(body, /await assertPlatformServiceEnabled\("food"\)/);
});
