"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { evaluateSecurityRisk, normalizeSecurityReviewDecision } = require("./risk-based-security");

test("VPN, foreign IP and paid network alone never restrict a user", () => {
  const result = evaluateSecurityRisk({ vpn: true, foreignIp: true, paidNetwork: true });
  assert.equal(result.decision, "allow");
  assert.equal(result.score, 0);
});

test("a single missing App Check signal only allows or escalates for review, never blocks", () => {
  const result = evaluateSecurityRisk({ appCheckMissingOnSensitiveAction: true });
  assert.equal(result.decision, "allow");
});

test("multiple strong server-observed signals trigger temporary restriction review", () => {
  const result = evaluateSecurityRisk({
    repeatedAuthFailures: true,
    callableBurst: true,
    impossibleTravel: true
  });
  assert.equal(result.decision, "temporary_restriction_review");
  assert.ok(result.score >= 70);
});

test("medium risk is routed to support review", () => {
  const result = evaluateSecurityRisk({ impossibleTravel: true });
  assert.equal(result.decision, "support_review");
});

test("support decisions are allowlisted", () => {
  assert.equal(normalizeSecurityReviewDecision("restore"), "restore");
  assert.equal(normalizeSecurityReviewDecision("delete_account"), null);
});
