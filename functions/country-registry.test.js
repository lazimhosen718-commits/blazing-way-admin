"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getCountryServiceDecision } = require("./country-registry");

const activeRegistry = {
  countries: {
    BD: {
      countryCode: "BD",
      status: "active",
      currencyCode: "BDT",
      services: {
        bike_ride: { enabled: true, status: "active" },
        parcel: { enabled: false, status: "planned" }
      },
      serviceAreas: [{ areaId: "dhaka-core", status: "active" }]
    }
  }
};

test("allows only an active country, active service, active area and matching currency", () => {
  assert.deepEqual(
    getCountryServiceDecision(activeRegistry, "BD", "bike_ride", "dhaka-core", "BDT"),
    {
      allowed: true,
      countryCode: "BD",
      currencyCode: "BDT",
      serviceKey: "bike_ride",
      serviceAreaId: "dhaka-core"
    }
  );
});

test("denies missing registry and unknown country", () => {
  assert.equal(getCountryServiceDecision(null, "BD", "parcel", "dhaka-core", "BDT").reason, "registry_unavailable");
  assert.equal(getCountryServiceDecision(activeRegistry, "US", "parcel", "x", "USD").reason, "country_not_configured");
});

test("denies countries that are not active", () => {
  const registry = structuredClone(activeRegistry);
  registry.countries.BD.status = "testing";
  assert.equal(getCountryServiceDecision(registry, "BD", "bike_ride", "dhaka-core", "BDT").reason, "country_not_active");
});

test("denies disabled, planned or unknown services", () => {
  assert.equal(getCountryServiceDecision(activeRegistry, "BD", "parcel", "dhaka-core", "BDT").reason, "service_not_active");
  assert.equal(getCountryServiceDecision(activeRegistry, "BD", "food", "dhaka-core", "BDT").reason, "service_not_active");
});

test("denies unknown or paused service areas", () => {
  assert.equal(getCountryServiceDecision(activeRegistry, "BD", "bike_ride", "outside", "BDT").reason, "service_area_not_active");
  const registry = structuredClone(activeRegistry);
  registry.countries.BD.serviceAreas[0].status = "paused";
  assert.equal(getCountryServiceDecision(registry, "BD", "bike_ride", "dhaka-core", "BDT").reason, "service_area_not_active");
});

test("denies currency mismatch and malformed identifiers", () => {
  assert.equal(getCountryServiceDecision(activeRegistry, "BD", "bike_ride", "dhaka-core", "USD").reason, "currency_mismatch");
  assert.equal(getCountryServiceDecision(activeRegistry, "bd", "bike_ride", "dhaka-core", "BDT").reason, "invalid_country_code");
  assert.equal(getCountryServiceDecision(activeRegistry, "BD", "bike_ride", "dhaka-core", "bdt").reason, "invalid_currency_code");
});

test("rejects non-canonical service identifiers", () => {
  assert.equal(getCountryServiceDecision(activeRegistry, "BD", "passengerBikeRide", "dhaka-core", "BDT").reason, "invalid_service_key");
});

test("does not treat user preferences or partial records as permission", () => {
  assert.equal(getCountryServiceDecision({ countries: { BD: { countryCode: "BD", status: "active", currencyCode: "BDT" } } }, "BD", "bike_ride", "dhaka-core", "BDT").reason, "service_not_active");
});
