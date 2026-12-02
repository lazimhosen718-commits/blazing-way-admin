"use strict";

const COUNTRY_CODE = /^[A-Z]{2}$/;
const SERVICE_KEY = /^[a-z][a-z0-9_]{1,39}$/;

/**
 * Checks whether an active Service Admin is explicitly scoped to a country,
 * service and service area. This helper is deliberately fail-closed.
 *
 * Expected admin document:
 * {
 *   status: "active",
 *   role: "food",
 *   accessScope: {
 *     countryCodes: ["BD"],
 *     serviceKeys: ["food"],
 *     serviceAreas: { BD: ["dhaka-north", "dhaka-south"] }
 *   }
 * }
 *
 * Super Admin bypass is handled by trusted callers, never by this helper.
 */
function getAdminScopeDecision(admin, countryCode, serviceKey, serviceAreaId) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!admin || admin.status !== "active") return deny("admin_inactive");
  if (typeof admin.role !== "string" || !admin.role.trim()) return deny("admin_role_missing");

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
  if (!scope.serviceKeys.includes(serviceKey)) return deny("service_not_allowed");

  const areas = scope.serviceAreas[countryCode];
  if (!Array.isArray(areas) || !areas.includes(serviceAreaId)) {
    return deny("service_area_not_allowed");
  }

  return {
    allowed: true,
    countryCode,
    serviceKey,
    serviceAreaId
  };
}

module.exports = { getAdminScopeDecision };
