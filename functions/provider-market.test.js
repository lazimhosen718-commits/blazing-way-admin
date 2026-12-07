"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getProviderServiceKey, resolveProviderMarket, buildProviderMarketFields } = require("./provider-market");

const registry = {
  countries: {
    BD: {
      countryCode: "BD", status: "active", currencyCode: "BDT",
      launchGates: { phoneVerification: true, payments: true, providerOnboarding: true, compliance: true, support: true, localization: true },
      phone: { otpProviderConfigRef: "otp-bd" },
      paymentMethods: [{ methodKey: "cash", status: "active", currencyCode: "BDT" }],
      services: {
        bike_ride: { enabled: true, status: "active" },
        car_ride: { enabled: true, status: "active" },
        food: { enabled: true, status: "active" },
        food_delivery: { enabled: true, status: "active" },
        parcel: { enabled: true, status: "active" }
      },
      serviceAreas: [{
        areaId: "dhaka-core", status: "active",
        serviceKeys: ["bike_ride", "car_ride", "food", "food_delivery", "parcel"],
        boundaryPolygon: [[90, 23], [91, 23], [91, 24], [90, 24]]
      }]
    }
  }
};

test("maps each provider application to its canonical service", () => {
  assert.equal(getProviderServiceKey("driver", "bike"), "bike_ride");
  assert.equal(getProviderServiceKey("driver", "car"), "car_ride");
  assert.equal(getProviderServiceKey("food_rider"), "food_delivery");
  assert.equal(getProviderServiceKey("merchant"), "food");
  assert.equal(getProviderServiceKey("parcel_rider"), "parcel");
  assert.equal(getProviderServiceKey("driver", "truck"), null);
  assert.equal(getProviderServiceKey("customer"), null);
});

test("resolves provider GPS to a trusted server registry market", () => {
  const result = resolveProviderMarket(registry, "food_rider", null, 23.5, 90.5);
  assert.equal(result.allowed, true);
  assert.equal(result.countryCode, "BD");
  assert.equal(result.serviceKey, "food_delivery");
  assert.equal(result.serviceAreaId, "dhaka-core");
  assert.equal(result.marketMetadataSource, "server_registry");
  assert.equal(result.providerType, "food_rider");
});

test("driver vehicle type selects only its matching Ride service", () => {
  assert.equal(resolveProviderMarket(registry, "driver", "bike", 23.5, 90.5).serviceKey, "bike_ride");
  assert.equal(resolveProviderMarket(registry, "driver", "car", 23.5, 90.5).serviceKey, "car_ride");
});

test("fails closed when GPS is outside active service areas or registry is absent", () => {
  assert.equal(resolveProviderMarket(registry, "merchant", null, 0, 0).reason, "outside_active_service_area");
  assert.equal(resolveProviderMarket(null, "parcel_rider", null, 23.5, 90.5).reason, "registry_unavailable");
});

test("never constructs trusted metadata from a denied or incomplete market", () => {
  assert.throws(() => buildProviderMarketFields({ allowed: false }), /verified server-registry market/);
  const resolved = resolveProviderMarket(registry, "merchant", null, 23.5, 90.5);
  assert.deepEqual(buildProviderMarketFields(resolved), {
    countryCode: "BD", serviceKey: "food", serviceAreaId: "dhaka-core",
    currencyCode: "BDT", marketMetadataVersion: 1, marketMetadataSource: "server_registry"
  });
});
