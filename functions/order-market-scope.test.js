"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getOrderAdminScopeDecision, buildAdminOrderQueryScopes } = require("./order-market-scope");

const registry = {
  countries: {
    BD: {
      countryCode: "BD",
      status: "active",
      currencyCode: "BDT",
      launchGates: {
        phoneVerification: true, payments: true, providerOnboarding: true,
        compliance: true, support: true, localization: true
      },
      phone: { otpProviderConfigRef: "otp-bd" },
      paymentMethods: [{ methodKey: "cash", status: "active", currencyCode: "BDT" }],
      services: { food: { enabled: true, status: "active" } },
      serviceAreas: [{
        areaId: "dhaka-north",
        status: "active",
        serviceKeys: ["food"],
        boundaryPolygon: [[90, 23], [91, 23], [91, 24]]
      }]
    }
  }
};

const admin = {
  status: "active",
  role: "food",
  accessScope: {
    countryCodes: ["BD"],
    serviceKeys: ["food"],
    serviceAreas: { BD: ["dhaka-north"] }
  }
};

const order = {
  id: "order-1",
  marketMetadataVersion: 1,
  marketMetadataSource: "server_registry",
  marketMetadataResolvedAt: { seconds: 1 },
  countryCode: "BD",
  serviceKey: "food",
  serviceAreaId: "dhaka-north",
  currencyCode: "BDT"
};

test("allows a server-stamped order only when market and Admin scopes both match", () => {
  assert.deepEqual(getOrderAdminScopeDecision(order, admin, registry), {
    allowed: true,
    orderId: "order-1",
    countryCode: "BD",
    serviceKey: "food",
    serviceAreaId: "dhaka-north",
    currencyCode: "BDT"
  });
});

test("denies legacy orders and client-only metadata", () => {
  assert.equal(getOrderAdminScopeDecision({}, admin, registry).reason, "order_market_metadata_unverified");
  const untrusted = { ...order, marketMetadataSource: "client" };
  assert.equal(getOrderAdminScopeDecision(untrusted, admin, registry).reason, "order_market_metadata_unverified");
});

test("denies order metadata outside the active country registry", () => {
  assert.equal(
    getOrderAdminScopeDecision({ ...order, currencyCode: "USD" }, admin, registry).reason,
    "order_market_currency_mismatch"
  );
  assert.equal(
    getOrderAdminScopeDecision({ ...order, serviceKey: "parcel" }, admin, registry).reason,
    "order_market_service_not_active"
  );
});

test("denies otherwise valid orders outside the Admin's country or area scope", () => {
  const otherCountry = {
    ...admin,
    accessScope: { countryCodes: ["US"], serviceKeys: ["food"], serviceAreas: { US: ["nyc"] } }
  };
  assert.equal(getOrderAdminScopeDecision(order, otherCountry, registry).reason, "admin_country_not_allowed");

  const otherArea = {
    ...admin,
    accessScope: { countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: { BD: ["dhaka-south"] } }
  };
  assert.equal(getOrderAdminScopeDecision(order, otherArea, registry).reason, "admin_service_area_not_allowed");
});

test("builds only explicit country/service/area equality query scopes", () => {
  const result = buildAdminOrderQueryScopes(admin);
  assert.equal(result.allowed, true);
  assert.deepEqual(result.queries, [{
    countryCode: "BD", serviceKey: "food", serviceAreaId: "dhaka-north"
  }]);
});

test("refuses to build queries for missing or inactive Admin scopes", () => {
  assert.equal(buildAdminOrderQueryScopes(null).allowed, false);
  assert.equal(buildAdminOrderQueryScopes({ ...admin, status: "disabled" }).allowed, false);
  const empty = { ...admin, accessScope: { countryCodes: [], serviceKeys: [], serviceAreas: {} } };
  assert.equal(buildAdminOrderQueryScopes(empty).allowed, false);
});
