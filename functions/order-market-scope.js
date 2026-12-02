"use strict";

const { getCountryServiceDecision } = require("./country-registry");
const { getAdminScopeDecision, normalizeAdminAccessScope } = require("./admin-scope");

/**
 * Checks whether an order carries complete server-stamped market metadata and
 * is visible to the supplied Service Admin. Legacy/unverified orders fail closed.
 * Super Admin bypass is intentionally handled by the trusted caller.
 */
function getOrderAdminScopeDecision(order, admin, registry) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!order || typeof order !== "object" || Array.isArray(order)) {
    return deny("order_invalid");
  }
  if (order.marketMetadataVersion !== 1 ||
      order.marketMetadataSource !== "server_registry" ||
      !order.marketMetadataResolvedAt) {
    return deny("order_market_metadata_unverified");
  }

  const market = getCountryServiceDecision(
    registry,
    order.countryCode,
    order.serviceKey,
    order.serviceAreaId,
    order.currencyCode
  );
  if (!market.allowed) return deny("order_market_" + market.reason);

  const scope = getAdminScopeDecision(
    admin,
    order.countryCode,
    order.serviceKey,
    order.serviceAreaId
  );
  if (!scope.allowed) return deny("admin_" + scope.reason);

  return {
    allowed: true,
    orderId: typeof order.id === "string" ? order.id : null,
    countryCode: market.countryCode,
    serviceKey: market.serviceKey,
    serviceAreaId: market.serviceAreaId,
    currencyCode: market.currencyCode
  };
}

/**
 * The exact Firestore equality filters required before reading an order set.
 * The caller must issue one query per explicit country/service/area tuple;
 * never fetch a whole collection and filter only in the browser.
 */
function buildAdminOrderQueryScopes(admin) {
  if (!admin || admin.status !== "active" || !admin.accessScope) {
    return { allowed: false, reason: "scope_not_configured", queries: [] };
  }
  const normalized = normalizeAdminAccessScope(admin.role, admin.accessScope);
  if (!normalized.valid) return { allowed: false, reason: normalized.reason, queries: [] };
  const { countryCodes, serviceKeys, serviceAreas } = normalized.accessScope;
  if (!Array.isArray(countryCodes) || !Array.isArray(serviceKeys) ||
      !serviceAreas || typeof serviceAreas !== "object" || Array.isArray(serviceAreas)) {
    return { allowed: false, reason: "scope_invalid", queries: [] };
  }
  const queries = [];
  for (const countryCode of countryCodes) {
    const areas = serviceAreas[countryCode];
    if (!Array.isArray(areas) || !areas.length) {
      return { allowed: false, reason: "service_areas_invalid", queries: [] };
    }
    for (const serviceKey of serviceKeys) {
      for (const serviceAreaId of areas) {
        const decision = getAdminScopeDecision(admin, countryCode, serviceKey, serviceAreaId);
        if (decision.allowed) queries.push({ countryCode, serviceKey, serviceAreaId });
      }
    }
  }
  if (!queries.length) return { allowed: false, reason: "scope_has_no_valid_queries", queries: [] };
  return { allowed: true, queries };
}

module.exports = { getOrderAdminScopeDecision, buildAdminOrderQueryScopes };
