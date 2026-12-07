"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getCountryServiceDecision, normalizeCountryServiceRegistry, validPolygon, isPointInPolygon, resolveServiceAreaForPoint } = require("./country-registry");

const activeRegistry = {
  countries: {
    BD: {
      countryCode: "BD",
      status: "active",
      currencyCode: "BDT",
      launchGates: {
        phoneVerification: true, payments: true, providerOnboarding: true,
        compliance: true, support: true, localization: true
      },
      phone: { countryCallingCode: "+880", otpProviderConfigRef: "secret-config/otp-bd" },
      paymentMethods: [{ methodKey: "cash", status: "active", currencyCode: "BDT" }],
      services: {
        bike_ride: { enabled: true, status: "active" },
        parcel: { enabled: false, status: "planned" }
      },
      serviceAreas: [{ areaId: "dhaka-core", status: "active", serviceKeys: ["bike_ride"], boundaryPolygon: [[90, 23], [91, 23], [91, 24]] }]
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
  assert.equal(getCountryServiceDecision({ countries: { BD: { countryCode: "BD", status: "active", currencyCode: "BDT" } } }, "BD", "bike_ride", "dhaka-core", "BDT").reason, "country_launch_gates_incomplete");
});


const registryDraft = {
  countries: {
    BD: {
      countryCode: "BD",
      status: "planned",
      currencyCode: "BDT",
      defaultLanguage: "bn",
      supportedLanguages: ["bn", "en"],
      timeZone: "Asia/Dhaka",
      phone: { countryCallingCode: "+880", otpProviderConfigRef: null },
      paymentMethods: [],
      policyVersion: "draft-bd-1",
      serviceAreas: [
        { areaId: "dhaka-core", status: "planned", serviceKeys: [] }
      ],
      services: {
        bike_ride: { enabled: false, status: "planned" },
        parcel: { enabled: false, status: "planned" }
      }
    }
  }
};

test("normalizes a planned country and defaults omitted service gates to disabled", () => {
  const result = normalizeCountryServiceRegistry(registryDraft);
  assert.equal(result.valid, true);
  assert.deepEqual(result.registry.countries.BD.services.car_ride, {
    enabled: false, status: "planned"
  });
  assert.equal(result.registry.countries.BD.status, "planned");
});

test("rejects malformed country, currency, timezone and language records", () => {
  const badCountry = structuredClone(registryDraft);
  badCountry.countries.BD.countryCode = "US";
  assert.equal(normalizeCountryServiceRegistry(badCountry).reason, "country_record_invalid");

  const badCurrency = structuredClone(registryDraft);
  badCurrency.countries.BD.currencyCode = "BD";
  assert.equal(normalizeCountryServiceRegistry(badCurrency).reason, "currency_invalid");

  const badZone = structuredClone(registryDraft);
  badZone.countries.BD.timeZone = "Dhaka";
  assert.equal(normalizeCountryServiceRegistry(badZone).reason, "timezone_invalid");

  const badLanguage = structuredClone(registryDraft);
  badLanguage.countries.BD.defaultLanguage = "fr";
  assert.equal(normalizeCountryServiceRegistry(badLanguage).reason, "languages_invalid");
});

test("active service areas require a valid geographic polygon", () => {
  assert.equal(validPolygon([[90, 23], [91, 23], [91, 24]]), true);
  const firestoreSafe = [{ longitude: 90, latitude: 23 }, { longitude: 91, latitude: 23 }, { longitude: 91, latitude: 24 }];
  assert.equal(validPolygon(firestoreSafe), true);
  assert.equal(isPointInPolygon(90.5, 23.5, firestoreSafe), true);
  assert.equal(validPolygon([[90, 23], [91, 23]]), false);

  const noBoundary = structuredClone(registryDraft);
  noBoundary.countries.BD.serviceAreas[0].status = "active";
  assert.equal(normalizeCountryServiceRegistry(noBoundary).reason, "active_area_boundary_invalid");
});

test("enabled services require active status and an active service area", () => {
  const notActive = structuredClone(registryDraft);
  notActive.countries.BD.services.bike_ride = { enabled: true, status: "testing" };
  assert.equal(normalizeCountryServiceRegistry(notActive).reason, "enabled_service_not_active");

  const noArea = structuredClone(registryDraft);
  noArea.countries.BD.status = "active";
  noArea.countries.BD.phone.otpProviderConfigRef = "secret-config/otp-bd";
  noArea.countries.BD.paymentMethods = [{ methodKey: "cash", status: "active", currencyCode: "BDT" }];
  noArea.countries.BD.services.bike_ride = { enabled: true, status: "active" };
  noArea.countries.BD.launchGates = {
    phoneVerification: true, payments: true, providerOnboarding: true,
    compliance: true, support: true, localization: true
  };
  noArea.countries.BD.serviceAreas[0].status = "active";
  noArea.countries.BD.serviceAreas[0].boundaryPolygon = [[90, 23], [91, 23], [91, 24]];
  noArea.countries.BD.serviceAreas[0].serviceKeys = ["parcel"];
  assert.equal(normalizeCountryServiceRegistry(noArea).reason, "enabled_service_without_active_area");
});

test("rejects unknown services and duplicate area IDs", () => {
  const unknown = structuredClone(registryDraft);
  unknown.countries.BD.services.unlisted_service = { enabled: true, status: "active" };
  assert.equal(normalizeCountryServiceRegistry(unknown).reason, "services_invalid");

  const duplicate = structuredClone(registryDraft);
  duplicate.countries.BD.serviceAreas.push({ areaId: "dhaka-core", status: "planned" });
  assert.equal(normalizeCountryServiceRegistry(duplicate).reason, "service_area_record_invalid");
});


test("active countries and services require every launch readiness gate", () => {
  const active = structuredClone(registryDraft);
  active.countries.BD.status = "active";
  active.countries.BD.serviceAreas[0].status = "active";
  active.countries.BD.serviceAreas[0].boundaryPolygon = [[90, 23], [91, 23], [91, 24]];
  active.countries.BD.serviceAreas[0].serviceKeys = ["bike_ride"];
  active.countries.BD.phone.otpProviderConfigRef = "secret-config/otp-bd";
  active.countries.BD.paymentMethods = [{ methodKey: "cash", status: "active", currencyCode: "BDT" }];
  assert.equal(normalizeCountryServiceRegistry(active).reason, "country_launch_gates_incomplete");

  active.countries.BD.launchGates = {
    phoneVerification: true, payments: true, providerOnboarding: true,
    compliance: true, support: true, localization: true
  };
  active.countries.BD.services.bike_ride = { enabled: true, status: "active" };
  assert.equal(normalizeCountryServiceRegistry(active).valid, true);
});


test("rejects malformed calling codes and currency-mismatched payment methods", () => {
  const badPhone = structuredClone(registryDraft);
  badPhone.countries.BD.phone.countryCallingCode = "880";
  assert.equal(normalizeCountryServiceRegistry(badPhone).reason, "phone_configuration_invalid");

  const badPayment = structuredClone(registryDraft);
  badPayment.countries.BD.paymentMethods = [{ methodKey: "cash", status: "planned", currencyCode: "USD" }];
  assert.equal(normalizeCountryServiceRegistry(badPayment).reason, "payment_methods_invalid");
});

test("normalized registry preserves launch gates for later eligibility checks", () => {
  const active = structuredClone(registryDraft);
  active.countries.BD.status = "active";
  active.countries.BD.serviceAreas[0].status = "active";
  active.countries.BD.serviceAreas[0].serviceKeys = ["bike_ride"];
  active.countries.BD.serviceAreas[0].boundaryPolygon = [[90, 23], [91, 23], [91, 24]];
  active.countries.BD.phone.otpProviderConfigRef = "secret-config/otp-bd";
  active.countries.BD.paymentMethods = [{ methodKey: "cash", status: "active", currencyCode: "BDT" }];
  active.countries.BD.launchGates = {
    phoneVerification: true, payments: true, providerOnboarding: true,
    compliance: true, support: true, localization: true
  };
  active.countries.BD.services.bike_ride = { enabled: true, status: "active" };
  const normalized = normalizeCountryServiceRegistry(active);
  assert.equal(normalized.valid, true);
  assert.deepEqual(normalized.registry.countries.BD.serviceAreas[0].boundaryPolygon[0], {
    longitude: 90, latitude: 23
  });
  assert.equal(
    getCountryServiceDecision(normalized.registry, "BD", "bike_ride", "dhaka-core", "BDT").allowed,
    true
  );
  assert.equal(isPointInPolygon(90.5, 23.5, normalized.registry.countries.BD.serviceAreas[0].boundaryPolygon), true);
});

test("enabled service must be listed on an active area, not merely any area", () => {
  const active = structuredClone(registryDraft);
  active.countries.BD.status = "active";
  active.countries.BD.phone.otpProviderConfigRef = "secret-config/otp-bd";
  active.countries.BD.paymentMethods = [{ methodKey: "cash", status: "active", currencyCode: "BDT" }];
  active.countries.BD.launchGates = {
    phoneVerification: true, payments: true, providerOnboarding: true,
    compliance: true, support: true, localization: true
  };
  active.countries.BD.serviceAreas[0].status = "active";
  active.countries.BD.serviceAreas[0].boundaryPolygon = [[90, 23], [91, 23], [91, 24]];
  active.countries.BD.serviceAreas[0].serviceKeys = ["parcel"];
  active.countries.BD.services.bike_ride = { enabled: true, status: "active" };
  assert.equal(normalizeCountryServiceRegistry(active).reason, "enabled_service_without_active_area");
});

test("active country requires verified OTP and an active local payment method", () => {
  const active = structuredClone(registryDraft);
  active.countries.BD.status = "active";
  active.countries.BD.serviceAreas[0].status = "active";
  active.countries.BD.serviceAreas[0].boundaryPolygon = [[90, 23], [91, 23], [91, 24]];
  active.countries.BD.serviceAreas[0].serviceKeys = ["bike_ride"];
  active.countries.BD.launchGates = {
    phoneVerification: true, payments: true, providerOnboarding: true,
    compliance: true, support: true, localization: true
  };
  assert.equal(normalizeCountryServiceRegistry(active).reason, "country_provider_gates_incomplete");
  active.countries.BD.phone.otpProviderConfigRef = "secret-config/otp-bd";
  active.countries.BD.paymentMethods = [{ methodKey: "cash", status: "active", currencyCode: "BDT" }];
  assert.equal(normalizeCountryServiceRegistry(active).valid, true);
});


test("an active area must explicitly allow the requested service", () => {
  assert.equal(
    getCountryServiceDecision(activeRegistry, "BD", "bike_ride", "dhaka-core", "BDT").allowed,
    true
  );
  const parcelEnabled = structuredClone(activeRegistry);
  parcelEnabled.countries.BD.services.parcel = { enabled: true, status: "active" };
  assert.equal(
    getCountryServiceDecision(parcelEnabled, "BD", "parcel", "dhaka-core", "BDT").reason,
    "service_not_enabled_in_area"
  );
});


test("resolves GPS coordinates only inside the configured service polygon", () => {
  assert.equal(isPointInPolygon(90.5, 23.5, activeRegistry.countries.BD.serviceAreas[0].boundaryPolygon), true);
  assert.equal(isPointInPolygon(92, 25, activeRegistry.countries.BD.serviceAreas[0].boundaryPolygon), false);
  assert.equal(resolveServiceAreaForPoint(activeRegistry, "BD", "bike_ride", 23.5, 90.5).serviceAreaId, "dhaka-core");
  assert.equal(resolveServiceAreaForPoint(activeRegistry, "BD", "bike_ride", 25, 92).reason, "outside_active_service_area");
  assert.equal(resolveServiceAreaForPoint(activeRegistry, "BD", "bike_ride", NaN, 90).reason, "coordinates_invalid");
});

test("fails closed when service-area polygons overlap ambiguously", () => {
  const overlapping = structuredClone(activeRegistry);
  overlapping.countries.BD.serviceAreas.push({
    areaId: "overlap-zone",
    status: "active",
    serviceKeys: ["bike_ride"],
    boundaryPolygon: [[90, 23], [91, 23], [91, 24], [90, 24]]
  });
  assert.equal(
    resolveServiceAreaForPoint(overlapping, "BD", "bike_ride", 23.5, 90.5).reason,
    "service_area_ambiguous"
  );
});


test("supports a Dhaka-scale draft registry with the 131-entry Dhaka draft ward register", () => {
  const manyAreas = structuredClone(registryDraft);
  manyAreas.countries.BD.serviceAreas = Array.from({ length: 131 }, (_, index) => ({
    areaId: "dhaka-ward-" + String(index + 1).padStart(3, "0"),
    status: "planned",
    serviceKeys: []
  }));
  const result = normalizeCountryServiceRegistry(manyAreas);
  assert.equal(result.valid, true);
  assert.equal(result.registry.countries.BD.serviceAreas.length, 131);
  assert.equal(result.registry.countries.BD.serviceAreas.every((area) => area.status === "planned"), true);
});



test("rejects self-intersecting, zero-area, and duplicate-edge polygons", () => {
  assert.equal(validPolygon([[0, 0], [2, 2], [0, 2], [2, 0]]), false);
  assert.equal(validPolygon([[0, 0], [1, 1], [2, 2]]), false);
  assert.equal(validPolygon([[0, 0], [1, 0], [1, 0], [0, 1]]), false);
});

test("accepts a valid closed GeoJSON ring and rejects non-adjacent edge touching", () => {
  assert.equal(validPolygon([[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]]), true);
  assert.equal(validPolygon([[0, 0], [2, 0], [1, 0], [1, 2], [0, 2]]), false);
});
