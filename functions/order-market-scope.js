"use strict";

const { getCountryServiceDecision, resolveServiceAreaForPoint } = require("./country-registry");
const { getAdminScopeDecision, ROLE_SERVICE_KEYS } = require("./admin-scope");

/**
 * Country Registry validates that the order's market/service/area is active.
 * Admin authorization is global by service role only, never by country/area.
 * Super Admin bypass is handled by the trusted caller.
 */
/**
 * Resolve a GPS point to one and only one active country/service area.
 * Multiple matching markets fail closed rather than guessing.
 */
function resolveOrderMarketForPoint(registry, serviceKeys, latitude, longitude) {
  if (!registry || !registry.countries || !Array.isArray(serviceKeys) || serviceKeys.length === 0) {
    return { allowed: false, reason: "registry_or_service_unavailable" };
  }
  const matches = [];
  for (const [countryCode, country] of Object.entries(registry.countries)) {
    for (const serviceKey of serviceKeys) {
      const result = resolveServiceAreaForPoint(registry, countryCode, serviceKey, latitude, longitude);
      if (result.allowed) matches.push({ countryCode, serviceKey, serviceAreaId: result.serviceAreaId, currencyCode: country.currencyCode });
    }
  }
  if (matches.length === 0) return { allowed: false, reason: "outside_active_service_area" };
  if (matches.length > 1) return { allowed: false, reason: "service_market_ambiguous" };
  return { allowed: true, ...matches[0] };
}
function getOrderAdminScopeDecision(order, admin, registry) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!order || typeof order !== "object" || Array.isArray(order)) return deny("order_invalid");
  if (order.marketMetadataVersion !== 1 ||
      order.marketMetadataSource !== "server_registry" ||
      !order.marketMetadataResolvedAt) return deny("order_market_metadata_unverified");

  const market = getCountryServiceDecision(
    registry, order.countryCode, order.serviceKey, order.serviceAreaId, order.currencyCode
  );
  if (!market.allowed) return deny("order_market_" + market.reason);

  const service = getAdminScopeDecision(admin, order.countryCode, order.serviceKey);
  if (!service.allowed) return deny("admin_" + service.reason);

  return {
    allowed: true,
    orderId: typeof order.id === "string" ? order.id : null,
    countryCode: market.countryCode,
    serviceKey: market.serviceKey,
    serviceAreaId: market.serviceAreaId,
    currencyCode: market.currencyCode,
    adminAccess: "global_service_role"
  };
}

/**
 * Query plan for global service-role dashboards. Callers must still constrain
 * queries by canonical service key and paginate; country/area filters are
 * optional market filters, not Admin authorization boundaries.
 */
function buildAdminOrderQueryScopes(admin) {
  if (!admin || admin.status !== "active") {
    return { allowed: false, reason: "admin_inactive", serviceKeys: [] };
  }
  const services = ROLE_SERVICE_KEYS[admin.role];
  if (!services) return { allowed: false, reason: "admin_role_invalid", serviceKeys: [] };
  return { allowed: true, serviceKeys: [...services], global: true };
}

module.exports = { getOrderAdminScopeDecision, buildAdminOrderQueryScopes, resolveOrderMarketForPoint };
