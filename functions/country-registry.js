"use strict";

/**
 * Pure, fail-closed country/service eligibility checks.
 *
 * This module is intentionally not wired into existing order flows yet.
 * Existing Bangladesh records and direct-client order paths must be inventoried
 * and covered by regression tests before enforcement is enabled.
 */

const COUNTRY_CODE = /^[A-Z]{2}$/;
const CURRENCY_CODE = /^[A-Z]{3}$/;
const { COUNTRY_SERVICE_KEYS } = require("./service-catalog");

function getCountryServiceDecision(registry, countryCode, serviceKey, serviceAreaId, currencyCode) {
  const deny = (reason) => ({ allowed: false, reason });

  if (!registry || typeof registry !== "object" || Array.isArray(registry)) {
    return deny("registry_unavailable");
  }
  if (typeof countryCode !== "string" || !COUNTRY_CODE.test(countryCode)) {
    return deny("invalid_country_code");
  }
  if (typeof serviceKey !== "string" || !COUNTRY_SERVICE_KEYS.includes(serviceKey)) {
    return deny("invalid_service_key");
  }
  if (typeof serviceAreaId !== "string" || !serviceAreaId.trim() || serviceAreaId.length > 128) {
    return deny("invalid_service_area");
  }
  if (typeof currencyCode !== "string" || !CURRENCY_CODE.test(currencyCode)) {
    return deny("invalid_currency_code");
  }

  const country = registry.countries && registry.countries[countryCode];
  if (!country || country.countryCode !== countryCode) return deny("country_not_configured");
  if (country.status !== "active") return deny("country_not_active");
  if (country.currencyCode !== currencyCode) return deny("currency_mismatch");

  const service = country.services && country.services[serviceKey];
  if (!service || service.enabled !== true || service.status !== "active") {
    return deny("service_not_active");
  }

  if (!Array.isArray(country.serviceAreas)) return deny("service_area_not_configured");
  const area = country.serviceAreas.find((entry) =>
    entry && entry.areaId === serviceAreaId && entry.status === "active"
  );
  if (!area) return deny("service_area_not_active");

  return {
    allowed: true,
    countryCode,
    currencyCode,
    serviceKey,
    serviceAreaId
  };
}

module.exports = { getCountryServiceDecision };
