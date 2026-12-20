"use strict";

const ADMIN_ROLES = new Set(["ride", "food", "food_rider", "parcel", "support", "system"]);
const ADMIN_STATUSES = new Set(["active", "disabled", "held", "suspended"]);

function isAdminAccountStatus(value) {
  return ADMIN_STATUSES.has(value);
}

function cleanStringList(value, maxItems = 100) {
  if (!Array.isArray(value)) return [];
  return value.filter(item => typeof item === "string" && item.length > 0 && item.length <= 80)
    .slice(0, maxItems);
}

function sanitizeAdminAccount(uid, data = {}) {
  const source = data && typeof data === "object" ? data : {};
  const scope = source.accessScope && typeof source.accessScope === "object" && !Array.isArray(source.accessScope)
    ? source.accessScope : null;
  let accessScope = null;
  if (scope) {
    const serviceAreas = {};
    if (scope.serviceAreas && typeof scope.serviceAreas === "object" && !Array.isArray(scope.serviceAreas)) {
      for (const [country, areas] of Object.entries(scope.serviceAreas).slice(0, 100)) {
        if (/^[A-Z]{2}$/.test(country)) serviceAreas[country] = cleanStringList(areas, 200);
      }
    }
    accessScope = {
      countryCodes: cleanStringList(scope.countryCodes, 100).filter(code => /^[A-Z]{2}$/.test(code)),
      serviceKeys: cleanStringList(scope.serviceKeys, 100),
      serviceAreas
    };
  }
  return {
    uid: String(uid || "").slice(0, 128),
    role: ADMIN_ROLES.has(source.role) ? source.role : "unknown",
    status: ADMIN_STATUSES.has(source.status) ? source.status : "unknown",
    accessScope
  };
}


function sanitizeSecurityReviewTicket(ticketId, data = {}) {
  const source = data && typeof data === "object" ? data : {};
  return {
    ticketId: String(ticketId || "").slice(0, 128),
    customerUid: String(source.customerUid || "").slice(0, 128),
    status: source.status === "pending" ? "pending" : "unknown",
    assignedSupportUid: String(source.assignedSupportUid || "").slice(0, 128),
    reason: typeof source.reason === "string" ? source.reason.trim().slice(0, 1000) : "",
    createdAt: Number.isFinite(source.createdAt?.toMillis?.()) ? source.createdAt.toMillis() : null
  };
}

module.exports = { sanitizeAdminAccount, sanitizeSecurityReviewTicket, isAdminAccountStatus };
