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

test("allows only the explicitly assigned country, role service and area", () => {
  assert.equal(getAdminScopeDecision(admin, "BD", "food", "dhaka-north").allowed, true);
  assert.equal(getAdminScopeDecision(admin, "BD", "food", "dhaka-east").reason, "service_area_not_allowed");
  assert.equal(getAdminScopeDecision(admin, "SA", "food", "riyadh").reason, "country_not_allowed");
  assert.equal(getAdminScopeDecision(admin, "BD", "food_delivery", "dhaka-north").reason, "service_outside_admin_role");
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

test("empty arrays and wildcard-like values never grant global access", () => {
  const empty = { ...admin, accessScope: { countryCodes: [], serviceKeys: [], serviceAreas: {} } };
  assert.equal(getAdminScopeDecision(empty, "BD", "food", "dhaka-north").reason, "country_not_allowed");
  const wildcard = { ...admin, accessScope: { countryCodes: ["*"], serviceKeys: ["*"], serviceAreas: { "*": ["*"] } } };
  assert.equal(getAdminScopeDecision(wildcard, "BD", "food", "dhaka-north").reason, "country_not_allowed");
});

test("each division role has a hard service boundary", () => {
  const parcelAdmin = {
    status: "active", role: "parcel",
    accessScope: { countryCodes: ["BD"], serviceKeys: ["parcel"], serviceAreas: { BD: ["dhaka"] } }
  };
  assert.equal(getAdminScopeDecision(parcelAdmin, "BD", "parcel", "dhaka").allowed, true);
  assert.equal(getAdminScopeDecision(parcelAdmin, "BD", "food", "dhaka").reason, "service_outside_admin_role");
});

const { normalizeAdminAccessScope, validateAdminScopeAgainstRegistry } = require("./admin-scope");

test("normalizes explicit scope for a division role", () => {
  const result = normalizeAdminAccessScope("food", {
    countryCodes: ["BD"],
    serviceKeys: ["food"],
    serviceAreas: { BD: ["dhaka-north", "dhaka-south"] }
  });
  assert.equal(result.valid, true);
  assert.deepEqual(result.accessScope.serviceAreas.BD, ["dhaka-north", "dhaka-south"]);
});

test("rejects wildcard, out-of-role, duplicate and incomplete scopes", () => {
  assert.equal(normalizeAdminAccessScope("food", {
    countryCodes: ["*"], serviceKeys: ["food"], serviceAreas: { "*": ["*"] }
  }).valid, false);
  assert.equal(normalizeAdminAccessScope("food", {
    countryCodes: ["BD"], serviceKeys: ["parcel"], serviceAreas: { BD: ["dhaka"] }
  }).reason, "service_keys_invalid");
  assert.equal(normalizeAdminAccessScope("food", {
    countryCodes: ["BD", "BD"], serviceKeys: ["food"], serviceAreas: { BD: ["dhaka"] }
  }).reason, "country_codes_invalid");
  assert.equal(normalizeAdminAccessScope("food", {
    countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: {}
  }).reason, "service_areas_invalid");
});

const { COUNTRY_SERVICE_KEYS, ROLE_SERVICE_KEYS } = require("./service-catalog");

test("Support Admin can be scoped to the service categories whose tickets they handle", () => {
  const supportScope = normalizeAdminAccessScope("support", {
    countryCodes: ["BD"], serviceKeys: ["bike_ride", "food", "parcel"],
    serviceAreas: { BD: ["dhaka-core"] }
  });
  assert.equal(supportScope.valid, true);
  assert.equal(normalizeAdminAccessScope("support", {
    countryCodes: ["BD"], serviceKeys: ["system"], serviceAreas: { BD: ["dhaka-core"] }
  }).valid, false);
});

test("every Admin role service uses a canonical Country Registry key", () => {
  for (const services of Object.values(ROLE_SERVICE_KEYS)) {
    for (const service of services) assert.equal(COUNTRY_SERVICE_KEYS.includes(service), true, service);
  }
});


test("rejects scopes that would create excessive live query listeners", () => {
  const result = normalizeAdminAccessScope("parcel", {
    countryCodes: ["BD"],
    serviceKeys: ["parcel", "business_delivery", "emergency_medicine", "emergency_grocery", "emergency_products"],
    serviceAreas: { BD: Array.from({ length: 11 }, (_, i) => "area-" + i) }
  });
  assert.equal(result.valid, false);
  assert.equal(result.reason, "scope_query_limit_exceeded");
});


test("Admin scope must match active country, service and area in server registry", () => {
  const scope = {
    countryCodes: ["BD"], serviceKeys: ["food"],
    serviceAreas: { BD: ["dhaka-core"] }
  };
  const registry = { countries: { BD: {
    countryCode: "BD", status: "active",
    services: { food: { enabled: true, status: "active" } },
    serviceAreas: [{ areaId: "dhaka-core", status: "active", serviceKeys: ["food"] }]
  } } };
  assert.deepEqual(validateAdminScopeAgainstRegistry(scope, registry), { valid: true });
  const paused = structuredClone(registry);
  paused.countries.BD.services.food.status = "paused";
  assert.equal(validateAdminScopeAgainstRegistry(scope, paused).valid, false);
  const wrongArea = structuredClone(registry);
  wrongArea.countries.BD.serviceAreas[0].areaId = "not-dhaka";
  assert.equal(validateAdminScopeAgainstRegistry(scope, wrongArea).valid, false);
  assert.equal(validateAdminScopeAgainstRegistry(scope, null).reason, "registry_unavailable");
});

// Regression guard: registry scope checks are exercised by the Functions CI suite.

test("registry validation rejects missing, disabled and service-incompatible market entries", () => {
  const scope = {
    countryCodes: ["BD"], serviceKeys: ["food"],
    serviceAreas: { BD: ["dhaka-core"] }
  };
  const base = { countries: { BD: {
    countryCode: "BD", status: "active",
    services: { food: { enabled: true, status: "active" } },
    serviceAreas: [{ areaId: "dhaka-core", status: "active", serviceKeys: ["food"] }]
  } } };

  const missingCountry = structuredClone(base);
  delete missingCountry.countries.BD;
  assert.equal(validateAdminScopeAgainstRegistry(scope, missingCountry).reason, "country_not_active_BD");

  const disabledService = structuredClone(base);
  disabledService.countries.BD.services.food.enabled = false;
  assert.equal(validateAdminScopeAgainstRegistry(scope, disabledService).reason, "service_not_active_BD_food");

  const pausedArea = structuredClone(base);
  pausedArea.countries.BD.serviceAreas[0].status = "paused";
  assert.match(validateAdminScopeAgainstRegistry(scope, pausedArea).reason, /^area_not_active_or_service_not_enabled_/);

  const wrongService = structuredClone(base);
  wrongService.countries.BD.serviceAreas[0].serviceKeys = ["parcel"];
  assert.match(validateAdminScopeAgainstRegistry(scope, wrongService).reason, /^area_not_active_or_service_not_enabled_/);
});

test("registry validation checks every assigned country and area, not just the first", () => {
  const scope = {
    countryCodes: ["BD", "SA"], serviceKeys: ["food"],
    serviceAreas: { BD: ["dhaka-core"], SA: ["riyadh-core"] }
  };
  const registry = { countries: {
    BD: {
      countryCode: "BD", status: "active",
      services: { food: { enabled: true, status: "active" } },
      serviceAreas: [{ areaId: "dhaka-core", status: "active", serviceKeys: ["food"] }]
    },
    SA: {
      countryCode: "SA", status: "active",
      services: { food: { enabled: true, status: "active" } },
      serviceAreas: [{ areaId: "riyadh-core", status: "planned", serviceKeys: ["food"] }]
    }
  } };
  assert.match(validateAdminScopeAgainstRegistry(scope, registry).reason, /^area_not_active_or_service_not_enabled_SA_/);
});


test("registry validation fails closed when any assigned country or service is inactive", () => {
  const scope = {
    countryCodes: ["BD", "SA"], serviceKeys: ["food"],
    serviceAreas: { BD: ["dhaka-core"], SA: ["riyadh-core"] }
  };
  const registry = { countries: {
    BD: {
      countryCode: "BD", status: "active",
      services: { food: { enabled: true, status: "active" } },
      serviceAreas: [{ areaId: "dhaka-core", status: "active", serviceKeys: ["food"] }]
    },
    SA: {
      countryCode: "SA", status: "active",
      services: { food: { enabled: true, status: "active" } },
      serviceAreas: [{ areaId: "riyadh-core", status: "active", serviceKeys: ["food"] }]
    }
  } };

  const inactiveCountry = structuredClone(registry);
  inactiveCountry.countries.SA.status = "paused";
  assert.equal(
    validateAdminScopeAgainstRegistry(scope, inactiveCountry).reason,
    "country_not_active_SA"
  );

  const missingService = structuredClone(registry);
  delete missingService.countries.SA.services.food;
  assert.equal(
    validateAdminScopeAgainstRegistry(scope, missingService).reason,
    "service_not_active_SA_food"
  );
});
