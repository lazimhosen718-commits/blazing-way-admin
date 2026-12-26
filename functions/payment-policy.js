"use strict";

const SUPPORTED_CURRENCIES = new Set(["BDT"]);
const SUPPORTED_PROVIDERS = new Set(["sslcommerz", "bkash", "nagad"]);

/**
 * BLAZING-WAY payment safety policy.
 * Sandbox simulation is deliberately non-settling: it never calls a provider,
 * credits a wallet, marks an order paid, or represents collected funds.
 */
function resolvePaymentReadiness(config = {}) {
  const mode = ["disabled", "sandbox", "live"].includes(config.mode) ? config.mode : "sandbox";
  const provider = SUPPORTED_PROVIDERS.has(config.provider) ? config.provider : null;
  const merchantConfigured = config.merchantConfigured === true;
  const adapterVerified = config.adapterVerified === true;
  const webhookVerified = config.webhookVerified === true;
  const reconciliationEnabled = config.reconciliationEnabled === true;
  const liveApproval = config.liveApproval === true;

  const liveReady = mode === "live" && Boolean(provider) && merchantConfigured
    && adapterVerified && webhookVerified && reconciliationEnabled && liveApproval;

  return Object.freeze({
    mode: liveReady ? "live" : (mode === "live" ? "disabled" : mode),
    provider,
    sandboxSimulationAllowed: mode === "sandbox" && !liveReady,
    livePaymentsAllowed: liveReady,
    walletTopUpAllowed: liveReady,
    providerRefundsAllowed: liveReady,
    providerPayoutsAllowed: liveReady,
    realFundsCollected: false
  });
}

function createSandboxPaymentIntent(input = {}) {
  const amount = Number(input.amount);
  const currency = String(input.currency || "").trim().toUpperCase();
  const idempotencyKey = String(input.idempotencyKey || "").trim();

  if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) {
    throw new TypeError("amount must be a positive finite amount within the sandbox limit");
  }
  if (!SUPPORTED_CURRENCIES.has(currency)) {
    throw new TypeError("unsupported sandbox currency");
  }
  if (!/^[A-Za-z0-9._:-]{12,128}$/.test(idempotencyKey)) {
    throw new TypeError("a 12-128 character idempotencyKey is required");
  }

  return Object.freeze({
    id: "sandbox_" + require("node:crypto").createHash("sha256").update(idempotencyKey).digest("hex").slice(0, 24),
    amount: Math.round(amount * 100) / 100,
    currency,
    status: "sandbox_simulated",
    provider: null,
    providerTransactionId: null,
    idempotencyKey,
    realFundsCollected: false,
    walletCredited: false,
    message: "Simulation only. No provider request or real-money settlement occurred."
  });
}

module.exports = {
  resolvePaymentReadiness,
  createSandboxPaymentIntent
};
