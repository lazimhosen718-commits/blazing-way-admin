"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getOrderAdminScopeDecision, buildAdminOrderQueryScopes, resolveOrderMarketForPoint, isPresenceInRideMarket } = require("./order-market-scope");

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

test("denies malformed orders and incomplete server metadata", () => {
  assert.equal(getOrderAdminScopeDecision(null, admin, registry).reason, "order_invalid");
  assert.equal(getOrderAdminScopeDecision([], admin, registry).reason, "order_invalid");
  assert.equal(
    getOrderAdminScopeDecision({ ...order, marketMetadataResolvedAt: null }, admin, registry).reason,
    "order_market_metadata_unverified"
  );
  assert.equal(
    getOrderAdminScopeDecision({ ...order, marketMetadataVersion: 2 }, admin, registry).reason,
    "order_market_metadata_unverified"
  );
});

test("denies an order when the Admin is disabled or has no valid role", () => {
  assert.equal(
    getOrderAdminScopeDecision(order, { ...admin, status: "disabled" }, registry).reason,
    "admin_admin_inactive"
  );
  assert.equal(
    getOrderAdminScopeDecision(order, { ...admin, role: "unknown" }, registry).reason,
    "admin_admin_role_invalid"
  );
});

test("denies orders whose area is not active or does not serve the order service", () => {
  assert.equal(
    getOrderAdminScopeDecision({ ...order, serviceAreaId: "unknown-area" }, admin, registry).reason,
    "order_market_service_area_not_active"
  );
  const wrongServiceRegistry = structuredClone(registry);
  wrongServiceRegistry.countries.BD.serviceAreas[0].serviceKeys = ["parcel"];
  assert.equal(
    getOrderAdminScopeDecision(order, admin, wrongServiceRegistry).reason,
    "order_market_service_not_enabled_in_area"
  );
});

test("denies missing registry and currency or service identifier tampering", () => {
  assert.equal(
    getOrderAdminScopeDecision(order, admin, null).reason,
    "order_market_registry_unavailable"
  );
  assert.equal(
    getOrderAdminScopeDecision({ ...order, countryCode: "bd" }, admin, registry).reason,
    "order_market_invalid_country_code"
  );
  assert.equal(
    getOrderAdminScopeDecision({ ...order, currencyCode: "BD" }, admin, registry).reason,
    "order_market_invalid_currency_code"
  );
});

test("builds separate explicit query tuples for every assigned area", () => {
  const multiAreaAdmin = {
    ...admin,
    accessScope: {
      countryCodes: ["BD"],
      serviceKeys: ["food"],
      serviceAreas: { BD: ["dhaka-north", "dhaka-south"] }
    }
  };
  const result = buildAdminOrderQueryScopes(multiAreaAdmin);
  assert.equal(result.allowed, true);
  assert.deepEqual(result.queries, [
    { countryCode: "BD", serviceKey: "food", serviceAreaId: "dhaka-north" },
    { countryCode: "BD", serviceKey: "food", serviceAreaId: "dhaka-south" }
  ]);
});

test("does not generate queries for a service outside the Admin division role", () => {
  const invalidRoleScope = {
    ...admin,
    accessScope: {
      countryCodes: ["BD"],
      serviceKeys: ["parcel"],
      serviceAreas: { BD: ["dhaka-north"] }
    }
  };
  const result = buildAdminOrderQueryScopes(invalidRoleScope);
  assert.equal(result.allowed, false);
  assert.deepEqual(result.queries, []);
});

test("refuses malformed or wildcard-like scope records", () => {
  const malformed = [
    { ...admin, accessScope: { countryCodes: ["*"], serviceKeys: ["food"], serviceAreas: { "*": ["*"] } } },
    { ...admin, accessScope: { countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: { BD: "*" } } },
    { ...admin, accessScope: { countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: [] } }
  ];
  for (const candidate of malformed) {
    const result = buildAdminOrderQueryScopes(candidate);
    assert.equal(result.allowed, false);
    assert.deepEqual(result.queries, []);
  }
});

test("resolves GPS coordinates to one active server registry market", () => {
  assert.deepEqual(resolveOrderMarketForPoint(registry, "food", 23.5, 90.5), {
    allowed: true,
    countryCode: "BD",
    serviceKey: "food",
    serviceAreaId: "dhaka-north",
    currencyCode: "BDT",
    marketMetadataVersion: 1,
    marketMetadataSource: "server_registry"
  });
});

test("fails closed for missing, invalid, outside, or overlapping GPS markets", () => {
  assert.equal(resolveOrderMarketForPoint(null, "food", 23.5, 90.5).reason, "registry_unavailable");
  assert.equal(resolveOrderMarketForPoint(registry, "food", NaN, 90.5).reason, "coordinates_invalid");
  assert.equal(resolveOrderMarketForPoint(registry, "food", 0, 0).reason, "outside_active_service_area");
  const overlap = structuredClone(registry);
  overlap.countries.BD.serviceAreas.push({
    areaId: "dhaka-east", status: "active", serviceKeys: ["food"],
    boundaryPolygon: [[90.2, 23.2], [90.8, 23.2], [90.8, 23.8], [90.2, 23.8]]
  });
  assert.equal(resolveOrderMarketForPoint(overlap, "food", 23.5, 90.5).reason, "service_area_ambiguous");
});

test("driver GPS presence must be server-stamped for the exact Ride market", () => {
  const ride = { countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-core", vehicleType: "bike" };
  const presence = {
    countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-core",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry"
  };
  assert.equal(isPresenceInRideMarket(presence, ride), true);
  assert.equal(isPresenceInRideMarket({ ...presence, serviceAreaId: "chattogram" }, ride), false);
  assert.equal(isPresenceInRideMarket({ ...presence, countryCode: "US" }, ride), false);
  assert.equal(isPresenceInRideMarket({ ...presence, marketMetadataSource: "client" }, ride), false);
  assert.equal(isPresenceInRideMarket({ ...presence, serviceKey: "car_ride" }, ride), false);
  assert.equal(isPresenceInRideMarket(presence, { ...ride, vehicleType: "car" }), false);
});
