"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getAdminScopeDecision } = require("./admin-scope");

const admin = {
  status: "active",
  role: "food",
  accessScope: {
    countryCodes: ["BD"],
    serviceKeys: ["food"],
    serviceAreas: { BD: ["dhaka-north", "dhaka-south"] }
  }
};

test("allows only the explicitly assigned country, service and area", () => {
  assert.equal(getAdminScopeDecision(admin, "BD", "food", "dhaka-north").allowed, true);
  assert.equal(getAdminScopeDecision(admin, "BD", "food", "dhaka-east").reason, "service_area_not_allowed");
  assert.equal(getAdminScopeDecision(admin, "SA", "food", "riyadh").reason, "country_not_allowed");
  assert.equal(getAdminScopeDecision(admin, "BD", "parcel", "dhaka-north").reason, "service_not_allowed");
});

test("denies missing or inactive Admin records", () => {
  assert.equal(getAdminScopeDecision(null, "BD", "food", "dhaka-north").reason, "admin_inactive");
  assert.equal(getAdminScopeDecision({ ...admin, status: "disabled" }, "BD", "food", "dhaka-north").reason, "admin_inactive");
});

test("denies legacy Admin documents without an explicit scope", () => {
  assert.equal(getAdminScopeDecision({ status: "active", role: "food" }, "BD", "food", "dhaka-north").reason, "scope_not_configured");
});

test("denies malformed identifiers and incomplete area mappings", () => {
  assert.equal(getAdminScopeDecision(admin, "bd", "food", "dhaka-north").reason, "invalid_country_code");
  assert.equal(getAdminScopeDecision(admin, "BD", "Food", "dhaka-north").reason, "invalid_service_key");
  const incomplete = { ...admin, accessScope: { countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: {} } };
  assert.equal(getAdminScopeDecision(incomplete, "BD", "food", "dhaka-north").reason, "service_area_not_allowed");
});

test("does not treat empty arrays or wildcard-like values as global access", () => {
  const empty = { ...admin, accessScope: { countryCodes: [], serviceKeys: [], serviceAreas: {} } };
  assert.equal(getAdminScopeDecision(empty, "BD", "food", "dhaka-north").reason, "country_not_allowed");
  const wildcard = { ...admin, accessScope: { countryCodes: ["*"], serviceKeys: ["*"], serviceAreas: { "*": ["*"] } } };
  assert.equal(getAdminScopeDecision(wildcard, "BD", "food", "dhaka-north").reason, "country_not_allowed");
});
