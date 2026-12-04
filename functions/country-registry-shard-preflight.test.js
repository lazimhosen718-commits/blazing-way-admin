"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildRegistryDryRunReport } = require("./country-registry-shard-preflight");

const draft = {
  schemaVersion: 1,
  countries: {
    BD: {
      countryCode: "BD", status: "planned", currencyCode: "BDT",
      defaultLanguage: "bn", supportedLanguages: ["bn", "en"],
      timeZone: "Asia/Dhaka", launchGates: {},
      phone: { countryCallingCode: "+880", otpProviderConfigRef: null },
      paymentMethods: [], policyVersion: "draft-bd-1",
      serviceAreas: [{ areaId: "dhaka-draft", status: "planned", serviceKeys: [] }],
      services: {}
    }
  }
};

test("reports per-country size and counts without changing registry", () => {
  const before = structuredClone(draft);
  const result = buildRegistryDryRunReport(draft);
  assert.equal(result.valid, true);
  assert.equal(result.countryCount, 1);
  assert.equal(result.countries[0].countryCode, "BD");
  assert.ok(result.countries[0].bytes > 0);
  assert.equal(result.countries[0].areaCount, 1);
  assert.equal(result.countries[0].polygonPointCount, 0);
  assert.equal(result.writePerformed, false);
  assert.equal(result.activationPerformed, false);
  assert.deepEqual(draft, before);
});

test("fails closed for malformed registry and invalid country records", () => {
  assert.equal(buildRegistryDryRunReport(null).reason, "registry_invalid");
  const bad = structuredClone(draft);
  bad.countries.BD.currencyCode = "BAD";
  assert.equal(buildRegistryDryRunReport(bad).reason, "currency_invalid");
});

test("accepts an empty v1 country map as a zero-country report", () => {
  const result = buildRegistryDryRunReport({ countries: {} });
  assert.equal(result.valid, true);
  assert.equal(result.countryCount, 0);
  assert.equal(result.totalBytes, 0);
});
