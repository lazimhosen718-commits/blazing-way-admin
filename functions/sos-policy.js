"use strict";

function getSosAccuracyDecision(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return { allowed: false, reason: "accuracy_invalid" };
  }
  return { allowed: true, accuracy: value };
}

module.exports = { getSosAccuracyDecision };
