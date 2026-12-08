"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getAdminScopeDecision, normalizeAdminAccessScope, ROLE_SERVICE_KEYS } = require("./admin-scope");

const foodAdmin = { status: "active", role: "food" };

test("Food Admin can manage Food globally across countries and areas", () => {
  assert.equal(getAdminScopeDecision(foodAdmin, "BD", "food").allowed, true);
  assert.equal(getAdminScopeDecision(foodAdmin, "US", "food").allowed, true);
  assert.equal(getAdminScopeDecision(foodAdmin, "SA", "food").allowed, true);
});

test("global country coverage never widens an Admin beyond its service role", () => {
  assert.equal(getAdminScopeDecision(foodAdmin, "BD", "parcel").reason, "service_outside_admin_role");
  assert.equal(getAdminScopeDecision(foodAdmin, "US", "bike_ride").reason, "service_outside_admin_role");
});

test("denies missing, inactive, unknown-role and malformed country records", () => {
  assert.equal(getAdminScopeDecision(null, "BD", "food").reason, "admin_inactive");
  assert.equal(getAdminScopeDecision({ ...foodAdmin, status: "disabled" }, "BD", "food").reason, "admin_inactive");
  assert.equal(getAdminScopeDecision({ status: "active", role: "unknown" }, "BD", "food").reason, "admin_role_invalid");
  assert.equal(getAdminScopeDecision(foodAdmin, "bd", "food").reason, "invalid_country_code");
  assert.equal(getAdminScopeDecision(foodAdmin, "BD", "Food").reason, "invalid_service_key");
});

test("legacy country and area scopes cannot restrict or expand the global role", () => {
  const legacy = { ...foodAdmin, accessScope: {
    countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: { BD: ["dhaka"] }
  }};
  assert.equal(getAdminScopeDecision(legacy, "US", "food").allowed, true);
  assert.equal(getAdminScopeDecision(legacy, "BD", "parcel").reason, "service_outside_admin_role");
});

test("normalization produces the canonical global service-role scope", () => {
  const result = normalizeAdminAccessScope("food");
  assert.equal(result.valid, true);
  assert.deepEqual(result.accessScope, {
    scopeType: "global_service_role",
    countryCodes: [],
    serviceKeys: ["food"],
    serviceAreas: {}
  });
  assert.equal(normalizeAdminAccessScope("unknown").valid, false);
});

test("every division role has a fixed service boundary across all markets", () => {
  for (const [role, services] of Object.entries(ROLE_SERVICE_KEYS)) {
    for (const service of services) {
      assert.equal(getAdminScopeDecision({ status: "active", role }, "US", service).allowed, true);
      assert.equal(getAdminScopeDecision({ status: "active", role }, "BD", service).allowed, true);
    }
    assert.equal(getAdminScopeDecision({ status: "active", role }, "US", "unassigned_service").allowed, false);
  }
});
