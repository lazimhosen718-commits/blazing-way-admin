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
function buildAdminOrderQueryScopes(admin, registry) {
  const deny = (reason) => ({ allowed: false, reason, serviceKeys: [], partitions: [] });
  if (!admin || admin.status !== "active") return deny("admin_inactive");
  const services = ROLE_SERVICE_KEYS[admin.role];
  if (!services) return deny("admin_role_invalid");
  if (!registry || !registry.countries || typeof registry.countries !== "object") {
    return deny("country_registry_unavailable");
  }
  const partitions = [];
  for (const [countryCode, country] of Object.entries(registry.countries)) {
    if (!country || country.status !== "active" || !Array.isArray(country.serviceAreas)) continue;
    for (const serviceKey of services) {
      for (const area of country.serviceAreas) {
        if (!area || area.status !== "active" || !Array.isArray(area.serviceKeys) ||
            !area.serviceKeys.includes(serviceKey)) continue;
        const market = getCountryServiceDecision(registry, countryCode, serviceKey, area.areaId, country.currencyCode);
        if (market.allowed) partitions.push({
          countryCode: market.countryCode,
          serviceKey: market.serviceKey,
          serviceAreaId: market.serviceAreaId
        });
      }
    }
  }
  const unique = new Map(partitions.map(item => [[item.countryCode,item.serviceKey,item.serviceAreaId].join("|"),item]));
  return { allowed: true, serviceKeys: [...services], partitions: [...unique.values()] };
}


/**
 * Build exact Country/Service/Area partitions for Support Admin queries.
 * Wildcards are expanded only through the trusted active Country Registry.
 */
function buildSupportSectorQueryScopes(admin, registry) {
  const deny = (reason) => ({ allowed: false, reason, partitions: [] });
  if (!admin || admin.status !== "active" || admin.role !== "support") return deny("support_admin_inactive_or_invalid");
  const scope = admin.supportSectorScope;
  if (!scope || scope.scopeType !== "global_support_sectors" ||
      !Array.isArray(scope.countryCodes) || !Array.isArray(scope.serviceKeys) ||
      !scope.serviceAreas || typeof scope.serviceAreas !== "object" || Array.isArray(scope.serviceAreas)) {
    return deny("support_sector_scope_invalid");
  }
  if (!registry || !registry.countries || typeof registry.countries !== "object") return deny("country_registry_unavailable");
  const partitions = [];
  for (const [countryCode, country] of Object.entries(registry.countries)) {
    if (!scope.countryCodes.includes("*") && !scope.countryCodes.includes(countryCode)) continue;
    if (!country || !Array.isArray(country.serviceAreas)) continue;
    const countryAreas = scope.serviceAreas[countryCode];
    const globalAreas = scope.serviceAreas["*"];
    for (const serviceKey of scope.serviceKeys) {
      for (const area of country.serviceAreas) {
        if (!area || typeof area.areaId !== "string") continue;
        const areaAllowed =
          (Array.isArray(globalAreas) && (globalAreas.includes("*") || globalAreas.includes(area.areaId))) ||
          (Array.isArray(countryAreas) && (countryAreas.includes("*") || countryAreas.includes(area.areaId)));
        if (!areaAllowed) continue;
        const market = getCountryServiceDecision(registry, countryCode, serviceKey, area.areaId, country.currencyCode);
        if (market.allowed) partitions.push({ countryCode: market.countryCode, serviceKey: market.serviceKey, serviceAreaId: market.serviceAreaId });
      }
    }
  }
  const unique = new Map(partitions.map(item => [[item.countryCode,item.serviceKey,item.serviceAreaId].join("|"),item]));
  return { allowed: true, partitions: [...unique.values()] };
}

module.exports = { getOrderAdminScopeDecision, buildAdminOrderQueryScopes, resolveOrderMarketForPoint, buildSupportSectorQueryScopes };
