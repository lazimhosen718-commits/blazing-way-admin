"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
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
