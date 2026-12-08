"use strict";

const SERVICE_KEY = /^[a-z][a-z0-9_]{1,39}$/;
const { ROLE_SERVICE_KEYS } = require("./service-catalog");

/**
 * Global service-role authorization. Admin accounts are not country- or
 * area-bound: a role grants its canonical service set in every configured
 * country. Country Registry decides whether a market/service is active.
 * Super Admin bypass remains in the trusted caller only.
 */
function getAdminScopeDecision(admin, countryCode, serviceKey) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!admin || admin.status !== "active") return deny("admin_inactive");
  const role = typeof admin.role === "string" ? admin.role : "";
  const roleServices = ROLE_SERVICE_KEYS[role];
  if (!roleServices) return deny("admin_role_invalid");
  if (typeof countryCode !== "string" || !/^[A-Z]{2}$/.test(countryCode)) {
    return deny("invalid_country_code");
  }
  if (typeof serviceKey !== "string" || !SERVICE_KEY.test(serviceKey)) {
    return deny("invalid_service_key");
  }
  if (!roleServices.includes(serviceKey)) return deny("service_outside_admin_role");
  return { allowed: true, countryCode, serviceKey, role, global: true };
}

/** Legacy country/area scopes are intentionally ignored and must not narrow
 * or expand the global service role. Kept as a compatibility export only. */
function normalizeAdminAccessScope(role) {
  const allowedServices = ROLE_SERVICE_KEYS[role];
  if (!allowedServices) return { valid: false, reason: "admin_role_invalid" };
  return {
    valid: true,
    accessScope: {
      scopeType: "global_service_role",
      countryCodes: [],
      serviceKeys: [...allowedServices],
      serviceAreas: {}
    }
  };
}

module.exports = { getAdminScopeDecision, normalizeAdminAccessScope, ROLE_SERVICE_KEYS };
