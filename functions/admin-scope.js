"use strict";

const COUNTRY_CODE = /^[A-Z]{2}$/;
const SERVICE_KEY = /^[a-z][a-z0-9_]{1,39}$/;

// A scope may narrow a division role, but it must never widen it.
const ROLE_SERVICE_KEYS = Object.freeze({
  ride: ["bike_ride", "car_ride"],
  food: ["food"],
  food_rider: ["food_delivery"],
  parcel: ["parcel", "business_delivery", "emergency_delivery"],
  support: ["customer_support"],
  system: ["system"]
});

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

module.exports = { getAdminScopeDecision, ROLE_SERVICE_KEYS };
