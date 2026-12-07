"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildMarketLedgerFields } = require("./market-ledger");

const trustedRide = {
  countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-core",
  currencyCode: "BDT", marketMetadataVersion: 1,
  marketMetadataSource: "server_registry", marketMetadataResolvedAt: { seconds: 1 }
};

test("market ledger copies only complete server-registry source metadata", () => {
  assert.deepEqual(buildMarketLedgerFields(trustedRide), {
    countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-core",
    currencyCode: "BDT", marketMetadataVersion: 1, marketMetadataSource: "server_registry"
  });
});

test("food fee ledger preserves the delivery service dimension", () => {
  assert.deepEqual(buildMarketLedgerFields({
    ...trustedRide, serviceKey: "food", deliveryServiceKey: "food_delivery"
  }), {
    countryCode: "BD", serviceKey: "food", deliveryServiceKey: "food_delivery",
    serviceAreaId: "dhaka-core", currencyCode: "BDT",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry"
  });
});

test("unverified, client-stamped, partial, and invalid source records stay unscoped", () => {
  const invalid = [
    null, [], {},
    { ...trustedRide, marketMetadataSource: "client" },
    { ...trustedRide, marketMetadataVersion: 2 },
    { ...trustedRide, marketMetadataResolvedAt: null },
    { ...trustedRide, countryCode: "bd" },
    { ...trustedRide, serviceKey: "bike ride" },
    { ...trustedRide, serviceAreaId: " " },
    { ...trustedRide, currencyCode: "BD" }
  ];
  for (const source of invalid) assert.deepEqual(buildMarketLedgerFields(source), {});
});

test("a provider's latest GPS is not sufficient to scope a global wallet aggregate", () => {
  assert.deepEqual(buildMarketLedgerFields({
    ...trustedRide, walletBalanceScope: "global_aggregate", marketMetadataResolvedAt: null
  }), {});
});
