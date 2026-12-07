"use strict";

const { getCountryServiceDecision, resolveServiceAreaForPoint } = require("./country-registry");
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


/**
 * A Driver may receive an automatic Ride offer only when their latest
 * server-stamped GPS presence belongs to the exact same active market tuple.
 */
function isPresenceInRideMarket(presence, ride) {
  return Boolean(presence && ride &&
    presence.marketMetadataVersion === 1 &&
    presence.marketMetadataSource === "server_registry" &&
    presence.countryCode === ride.countryCode &&
    presence.serviceKey === ride.serviceKey &&
    presence.serviceAreaId === ride.serviceAreaId &&
    presence.serviceKey === (ride.vehicleType === "bike" ? "bike_ride" : ride.vehicleType === "car" ? "car_ride" : ""));
}

/**
 * Resolve customer GPS coordinates against the authoritative registry.
 * A point must match exactly one active country/service area; zero or multiple
 * matches fail closed. Coordinates are never accepted as market identifiers.
 */
function resolveOrderMarketForPoint(registry, serviceKey, latitude, longitude) {
  if (!registry || !registry.countries || typeof registry.countries !== "object") {
    return { allowed: false, reason: "registry_unavailable" };
  }
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    return { allowed: false, reason: "coordinates_invalid" };
  }
  const matches = [];
  for (const countryCode of Object.keys(registry.countries)) {
    const result = resolveServiceAreaForPoint(registry, countryCode, serviceKey, latitude, longitude);
    if (result.allowed) matches.push(result);
    else if (result.reason === "service_area_ambiguous") {
      return { allowed: false, reason: result.reason };
    }
  }
  if (matches.length === 0) return { allowed: false, reason: "outside_active_service_area" };
  if (matches.length > 1) return { allowed: false, reason: "country_area_ambiguous" };
  const country = registry.countries[matches[0].countryCode];
  return {
    ...matches[0],
    currencyCode: country.currencyCode,
    marketMetadataVersion: 1,
    marketMetadataSource: "server_registry"
  };
}

module.exports = { getOrderAdminScopeDecision, buildAdminOrderQueryScopes, resolveOrderMarketForPoint, isPresenceInRideMarket };
