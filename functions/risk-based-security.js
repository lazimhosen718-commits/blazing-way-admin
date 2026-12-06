"use strict";

// VPN, foreign IPs and paid networks are NOT abuse indicators by themselves.
// Only trusted server-observed signals may contribute to an automated decision.
const SIGNAL_WEIGHTS = Object.freeze({
  repeatedAuthFailures: 30,
  callableBurst: 25,
  impossibleTravel: 35,
  appCheckMissingOnSensitiveAction: 15,
  knownMaliciousIp: 50
});

function evaluateSecurityRisk(signals = {}) {
  const reasons = [];
  let score = 0;
  for (const [key, weight] of Object.entries(SIGNAL_WEIGHTS)) {
    if (signals[key] === true) {
      score += weight;
      reasons.push(key);
    }
  }
  // VPN, foreign country and paid network are deliberately ignored.
  const decision = score >= 70 ? "temporary_restriction_review"
    : score >= 35 ? "support_review"
    : "allow";
  return { score, decision, reasons };
}

function normalizeSecurityReviewDecision(value) {
  return ["restore", "keep_restricted", "monitor"].includes(value) ? value : null;
}

module.exports = { SIGNAL_WEIGHTS, evaluateSecurityRisk, normalizeSecurityReviewDecision };
