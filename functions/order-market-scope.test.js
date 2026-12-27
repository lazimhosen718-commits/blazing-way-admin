"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getOrderAdminScopeDecision, buildAdminOrderQueryScopes, resolveOrderMarketForPoint } = require("./order-market-scope");

const registry = {
  countries: {
    BD: {
      countryCode: "BD", status: "active", currencyCode: "BDT",
      launchGates: { phoneVerification: true, payments: true, providerOnboarding: true, compliance: true, support: true, localization: true },
      phone: { otpProviderConfigRef: "otp-bd" },
      paymentMethods: [{ methodKey: "cash", status: "active", currencyCode: "BDT" }],
      services: { food: { enabled: true, status: "active" } },
      serviceAreas: [{ areaId: "dhaka-north", status: "active", serviceKeys: ["food"], boundaryPolygon: [[90,23],[91,23],[91,24]] }]
    },
    US: {
      countryCode: "US", status: "active", currencyCode: "USD",
      launchGates: { phoneVerification: true, payments: true, providerOnboarding: true, compliance: true, support: true, localization: true },
      phone: { otpProviderConfigRef: "otp-us" },
      paymentMethods: [{ methodKey: "card", status: "active", currencyCode: "USD" }],
      services: { food: { enabled: true, status: "active" } },
      serviceAreas: [{ areaId: "new-york", status: "active", serviceKeys: ["food"], boundaryPolygon: [[-74,40],[-73,40],[-73,41]] }]
    }
  }
};

const admin = { status: "active", role: "food" };
const order = {
  id: "order-1", marketMetadataVersion: 1, marketMetadataSource: "server_registry",
  marketMetadataResolvedAt: { seconds: 1 }, countryCode: "BD", serviceKey: "food",
  serviceAreaId: "dhaka-north", currencyCode: "BDT"
};

test("allows same service in any active country regardless of legacy assigned scope", () => {
  assert.equal(getOrderAdminScopeDecision(order, admin, registry).allowed, true);
  const legacyScoped = { ...admin, accessScope: { countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: { BD: ["dhaka-north"] } } };
  const usOrder = { ...order, countryCode: "US", serviceAreaId: "new-york", currencyCode: "USD" };
  assert.equal(getOrderAdminScopeDecision(usOrder, legacyScoped, registry).allowed, true);
});

test("denies service outside role while preserving market registry validation", () => {
  assert.equal(getOrderAdminScopeDecision({ ...order, serviceKey: "parcel" }, admin, registry).reason, "order_market_service_not_active");
  assert.equal(getOrderAdminScopeDecision({ ...order, currencyCode: "USD" }, admin, registry).reason, "order_market_currency_mismatch");
});

test("denies legacy or client-only market metadata", () => {
  assert.equal(getOrderAdminScopeDecision({}, admin, registry).reason, "order_market_metadata_unverified");
  assert.equal(getOrderAdminScopeDecision({ ...order, marketMetadataSource: "client" }, admin, registry).reason, "order_market_metadata_unverified");
});

test("denies malformed orders, missing registry and inactive or invalid admins", () => {
  assert.equal(getOrderAdminScopeDecision(null, admin, registry).reason, "order_invalid");
  assert.equal(getOrderAdminScopeDecision(order, admin, null).reason, "order_market_registry_unavailable");
  assert.equal(getOrderAdminScopeDecision(order, { ...admin, status: "disabled" }, registry).reason, "admin_admin_inactive");
  assert.equal(getOrderAdminScopeDecision(order, { ...admin, role: "unknown" }, registry).reason, "admin_admin_role_invalid");
});

test("builds Admin query partitions only from active registry country/service/areas", () => {
  assert.deepEqual(buildAdminOrderQueryScopes(admin, registry), {
    allowed: true,
    serviceKeys: ["food"],
    partitions: [
      { countryCode: "BD", serviceKey: "food", serviceAreaId: "dhaka-north" },
      { countryCode: "US", serviceKey: "food", serviceAreaId: "new-york" }
    ]
  });
  assert.deepEqual(buildAdminOrderQueryScopes({ ...admin, status: "disabled" }, registry), {
    allowed: false, reason: "admin_inactive", serviceKeys: [], partitions: []
  });
  assert.deepEqual(buildAdminOrderQueryScopes({ ...admin, role: "unknown" }, registry), {
    allowed: false, reason: "admin_role_invalid", serviceKeys: [], partitions: []
  });
  assert.equal(buildAdminOrderQueryScopes(admin, null).reason, "country_registry_unavailable");
  const inactive = structuredClone(registry);
  inactive.countries.US.serviceAreas[0].status = "paused";
  assert.deepEqual(buildAdminOrderQueryScopes(admin, inactive).partitions, [
    { countryCode: "BD", serviceKey: "food", serviceAreaId: "dhaka-north" }
  ]);
  const parcelPlan = buildAdminOrderQueryScopes({ status: "active", role: "parcel" }, registry);
  assert.deepEqual(parcelPlan.serviceKeys, ["parcel", "business_delivery", "emergency_medicine", "emergency_grocery", "emergency_products"]);
  assert.deepEqual(parcelPlan.partitions, []);
});

test("resolves GPS to the only active country/service area", () => {
  assert.deepEqual(resolveOrderMarketForPoint(registry, ["food"], 23.5, 90.5), {
    allowed: true, countryCode: "BD", serviceKey: "food",
    serviceAreaId: "dhaka-north", currencyCode: "BDT"
  });
});

test("fails closed when GPS is outside every active service area", () => {
  assert.equal(resolveOrderMarketForPoint(registry, ["food"], 0, 0).reason, "outside_active_service_area");
});

test("fails closed when GPS matches overlapping active markets", () => {
  const overlapping = structuredClone(registry);
  overlapping.countries.BD.services.bike_ride = { enabled: true, status: "active" };
  overlapping.countries.BD.serviceAreas[0].serviceKeys.push("bike_ride");
  assert.equal(resolveOrderMarketForPoint(overlapping, ["food", "bike_ride"], 23.5, 90.5).reason, "service_market_ambiguous");
});


test("builds only active registry partitions inside assigned global Support sectors", () => {
  const { buildSupportSectorQueryScopes } = require("./order-market-scope");
  const support = { status:"active", role:"support", supportSectorScope:{
    scopeType:"global_support_sectors", countryCodes:["*"], serviceKeys:["food","parcel"], serviceAreas:{"*":["*"]}
  }};
  const plan=buildSupportSectorQueryScopes(support,registry);
  assert.equal(plan.allowed,true);
  assert.deepEqual(plan.partitions,[
    {countryCode:"BD",serviceKey:"food",serviceAreaId:"dhaka-north"},
    {countryCode:"US",serviceKey:"food",serviceAreaId:"new-york"}
  ]);
});

test("restricts Support query partitions to explicit country and area assignments", () => {
  const { buildSupportSectorQueryScopes } = require("./order-market-scope");
  const support={status:"active",role:"support",supportSectorScope:{
    scopeType:"global_support_sectors",countryCodes:["BD"],serviceKeys:["food"],serviceAreas:{BD:["dhaka-north"]}
  }};
  assert.deepEqual(buildSupportSectorQueryScopes(support,registry).partitions,[
    {countryCode:"BD",serviceKey:"food",serviceAreaId:"dhaka-north"}
  ]);
});

test("denies missing Support scope and inactive Support Admins", () => {
  const { buildSupportSectorQueryScopes } = require("./order-market-scope");
  assert.equal(buildSupportSectorQueryScopes({status:"active",role:"support"},registry).reason,"support_sector_scope_invalid");
  assert.equal(buildSupportSectorQueryScopes({status:"suspended",role:"support",supportSectorScope:{
    scopeType:"global_support_sectors",countryCodes:["*"],serviceKeys:["food"],serviceAreas:{"*":["*"]}
  }},registry).reason,"support_admin_inactive_or_invalid");
});
