"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { resolvePaymentReadiness, createSandboxPaymentIntent } = require("./payment-policy");

test("defaults to sandbox simulation with all real-money capabilities disabled", () => {
  const readiness = resolvePaymentReadiness();
  assert.equal(readiness.mode, "sandbox");
  assert.equal(readiness.sandboxSimulationAllowed, true);
  assert.equal(readiness.livePaymentsAllowed, false);
  assert.equal(readiness.walletTopUpAllowed, false);
  assert.equal(readiness.providerRefundsAllowed, false);
  assert.equal(readiness.providerPayoutsAllowed, false);
});

test("unknown provider is never accepted as a configured provider", () => {
  const readiness = resolvePaymentReadiness({ provider: "unknown", mode: "sandbox" });
  assert.equal(readiness.provider, null);
  assert.equal(readiness.livePaymentsAllowed, false);
});

test("live mode fails closed without every required approval and integration gate", () => {
  const readiness = resolvePaymentReadiness({
    mode: "live", provider: "bkash", merchantConfigured: true,
    adapterVerified: true, webhookVerified: true, reconciliationEnabled: true
  });
  assert.equal(readiness.livePaymentsAllowed, false);
  assert.equal(readiness.walletTopUpAllowed, false);
  assert.equal(readiness.mode, "disabled");
  assert.equal(readiness.sandboxSimulationAllowed, false);
});

test("live mode is available only after every provider and owner approval gate passes", () => {
  const readiness = resolvePaymentReadiness({
    mode: "live", provider: "sslcommerz", merchantConfigured: true,
    adapterVerified: true, webhookVerified: true, reconciliationEnabled: true,
    liveApproval: true
  });
  assert.equal(readiness.mode, "live");
  assert.equal(readiness.livePaymentsAllowed, true);
  assert.equal(readiness.sandboxSimulationAllowed, false);
});

test("sandbox intent is explicitly simulated and cannot credit a wallet", () => {
  const intent = createSandboxPaymentIntent({
    amount: 125.50, currency: "BDT", idempotencyKey: "order-123456789"
  });
  assert.equal(intent.status, "sandbox_simulated");
  assert.equal(intent.realFundsCollected, false);
  assert.equal(intent.walletCredited, false);
  assert.equal(intent.providerTransactionId, null);
  assert.match(intent.id, /^sandbox_[a-f0-9]{24}$/);
});

test("same idempotency key produces the same sandbox intent identifier", () => {
  const input = { amount: 10, currency: "BDT", idempotencyKey: "repeat-key-12345" };
  assert.equal(createSandboxPaymentIntent(input).id, createSandboxPaymentIntent(input).id);
});

test("rejects invalid amounts, unsupported currency and weak idempotency keys", () => {
  assert.throws(() => createSandboxPaymentIntent({ amount: 0, currency: "BDT", idempotencyKey: "valid-key-12345" }), /amount/);
  assert.throws(() => createSandboxPaymentIntent({ amount: 10, currency: "USD", idempotencyKey: "valid-key-12345" }), /currency/);
  assert.throws(() => createSandboxPaymentIntent({ amount: 10, currency: "BDT", idempotencyKey: "short" }), /idempotencyKey/);
});
