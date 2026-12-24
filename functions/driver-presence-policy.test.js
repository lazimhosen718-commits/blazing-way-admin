"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  MIN_DRIVER_PRESENCE_WRITE_INTERVAL_MS,
  getDriverPresenceWriteDecision
} = require("./driver-presence-policy");

test("allows first Driver presence write", () => {
  assert.deepEqual(getDriverPresenceWriteDecision({ lastUpdatedAtMs: null, nowMs: 10000 }), {
    allowed: true, reason: "first_write"
  });
});

test("blocks rapid repeated GPS writes inside the five-second window", () => {
  assert.equal(MIN_DRIVER_PRESENCE_WRITE_INTERVAL_MS, 5000);
  assert.deepEqual(getDriverPresenceWriteDecision({ lastUpdatedAtMs: 10000, nowMs: 14999 }), {
    allowed: false, reason: "write_too_frequent"
  });
});

test("allows a heartbeat once the five-second window has elapsed", () => {
  assert.deepEqual(getDriverPresenceWriteDecision({ lastUpdatedAtMs: 10000, nowMs: 15000 }), {
    allowed: true, reason: "interval_elapsed"
  });
});

test("fails closed for future or invalid persisted timestamps", () => {
  assert.deepEqual(getDriverPresenceWriteDecision({ lastUpdatedAtMs: 10001, nowMs: 10000 }), {
    allowed: false, reason: "invalid_last_update"
  });
  assert.equal(getDriverPresenceWriteDecision({ lastUpdatedAtMs: NaN, nowMs: 10000 }).allowed, false);
});

test("fails closed for invalid server clock inputs", () => {
  assert.equal(getDriverPresenceWriteDecision({ lastUpdatedAtMs: null, nowMs: NaN }).allowed, false);
});
