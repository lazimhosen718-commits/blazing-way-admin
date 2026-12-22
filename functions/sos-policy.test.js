"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getSosAccuracyDecision } = require("./sos-policy");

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
