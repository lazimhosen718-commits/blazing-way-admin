"use strict";

const COUNTRY_CODE = /^[A-Z]{2}$/;
const SERVICE_KEY = /^[a-z][a-z0-9_]{1,39}$/;
const { ROLE_SERVICE_KEYS } = require("./service-catalog");

/**
 * Fail-closed country + division service + service-area authorization.
 * Super Admin bypass belongs in the trusted caller and is not represented here.
 */
function getAdminScopeDecision(admin, countryCode, serviceKey, serviceAreaId) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!admin || admin.status !== "active") return deny("admin_inactive");

  const role = typeof admin.role === "string" ? admin.role : "";
  const roleServices = ROLE_SERVICE_KEYS[role];
  if (!roleServices) return deny("admin_role_invalid");

  if (typeof countryCode !== "string" || !COUNTRY_CODE.test(countryCode)) {
    return deny("invalid_country_code");
  }
  if (typeof serviceKey !== "string" || !SERVICE_KEY.test(serviceKey)) {
    return deny("invalid_service_key");
  }
  if (typeof serviceAreaId !== "string" || !serviceAreaId.trim() || serviceAreaId.length > 128) {
    return deny("invalid_service_area");
  }

  const scope = admin.accessScope;
  if (!scope || !Array.isArray(scope.countryCodes) ||
      !Array.isArray(scope.serviceKeys) || !scope.serviceAreas ||
      typeof scope.serviceAreas !== "object" || Array.isArray(scope.serviceAreas)) {
    return deny("scope_not_configured");
  }
  if (!scope.countryCodes.includes(countryCode)) return deny("country_not_allowed");
  if (!roleServices.includes(serviceKey)) return deny("service_outside_admin_role");
  if (!scope.serviceKeys.includes(serviceKey)) return deny("service_not_allowed");

  const areas = scope.serviceAreas[countryCode];
  if (!Array.isArray(areas) || !areas.includes(serviceAreaId)) {
    return deny("service_area_not_allowed");
  }

  return { allowed: true, countryCode, serviceKey, serviceAreaId, role };
}


function normalizeAdminAccessScope(role, input) {
  const deny = (reason) => ({ valid: false, reason });
  const allowedServices = ROLE_SERVICE_KEYS[role];
  if (!allowedServices) return deny("admin_role_invalid");
  if (!input || typeof input !== "object" || Array.isArray(input)) return deny("scope_invalid");
  const countries = input.countryCodes;
  const services = input.serviceKeys;
  const areasByCountry = input.serviceAreas;
  if (!Array.isArray(countries) || countries.length < 1 || countries.length > 20 ||
      !Array.isArray(services) || services.length < 1 || services.length > allowedServices.length ||
      !areasByCountry || typeof areasByCountry !== "object" || Array.isArray(areasByCountry)) {
    return deny("scope_incomplete");
  }
  if (new Set(countries).size !== countries.length ||
      countries.some((code) => typeof code !== "string" || !COUNTRY_CODE.test(code))) {
    return deny("country_codes_invalid");
  }
  if (new Set(services).size !== services.length ||
      services.some((key) => typeof key !== "string" || !allowedServices.includes(key))) {
    return deny("service_keys_invalid");
  }
  const normalizedAreas = {};
  for (const country of countries) {
    const areas = areasByCountry[country];
    if (!Array.isArray(areas) || areas.length < 1 || areas.length > 100 ||
        new Set(areas).size !== areas.length ||
        areas.some((area) => typeof area !== "string" ||
          !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(area))) {
      return deny("service_areas_invalid");
    }
    normalizedAreas[country] = [...areas];
  }
  if (Object.keys(areasByCountry).some((country) => !countries.includes(country))) {
    return deny("unexpected_country_area_mapping");
  }
  const queryTupleCount = countries.reduce(
    (total, country) => total + services.length * normalizedAreas[country].length, 0
  );
  if (queryTupleCount > 50) return deny("scope_query_limit_exceeded");
  return {
    valid: true,
    accessScope: {
      countryCodes: [...countries],
      serviceKeys: [...services],
      serviceAreas: normalizedAreas
    }
  };
}


/**
 * Scope identifiers must exist in the current server-managed registry and
 * every assigned country, service and area must be active. Client-provided
 * strings alone can never create an authorization grant.
 */
function validateAdminScopeAgainstRegistry(accessScope, registry) {
  const deny = (reason) => ({ valid: false, reason });
  if (!accessScope || !registry || !registry.countries || typeof registry.countries !== "object") {
    return deny("registry_unavailable");
  }
  for (const countryCode of accessScope.countryCodes || []) {
    const country = registry.countries[countryCode];
    if (!country || country.countryCode !== countryCode || country.status !== "active") {
      return deny("country_not_active_" + countryCode);
    }
    for (const serviceKey of accessScope.serviceKeys || []) {
      const service = country.services && country.services[serviceKey];
      if (!service || service.enabled !== true || service.status !== "active") {
        return deny("service_not_active_" + countryCode + "_" + serviceKey);
      }
      for (const areaId of (accessScope.serviceAreas && accessScope.serviceAreas[countryCode]) || []) {
        const area = (country.serviceAreas || []).find((entry) => entry && entry.areaId === areaId);
        if (!area || area.status !== "active" || !Array.isArray(area.serviceKeys) ||
            !area.serviceKeys.includes(serviceKey)) {
          return deny("area_not_active_or_service_not_enabled_" + countryCode + "_" + areaId + "_" + serviceKey);
        }
      }
    }
  }
  return { valid: true };
}

module.exports = { getAdminScopeDecision, normalizeAdminAccessScope, validateAdminScopeAgainstRegistry, ROLE_SERVICE_KEYS };
