"use strict";

const { resolveOrderMarketForPoint } = require("./order-market-scope");

/**
 * Canonical market service for each provider application.
 * The caller supplies only a provider type/vehicle type and GPS coordinates.
 * Country/service/area identifiers are always resolved from the server registry.
 */
function getProviderServiceKey(providerType, vehicleType) {
  if (providerType === "driver") {
    if (vehicleType === "bike") return "bike_ride";
    if (vehicleType === "car") return "car_ride";
    return null;
  }
  if (providerType === "food_rider") return "food_delivery";
  if (providerType === "merchant") return "food";
  if (providerType === "parcel_rider") return "parcel";
  return null;
}

function resolveProviderMarket(registry, providerType, vehicleType, latitude, longitude) {
  const serviceKey = getProviderServiceKey(providerType, vehicleType);
  if (!serviceKey) return { allowed: false, reason: "provider_service_invalid" };
  const market = resolveOrderMarketForPoint(registry, serviceKey, latitude, longitude);
  if (!market.allowed) return market;
  return {
    ...market,
    providerType,
    ...(providerType === "driver" ? { vehicleType } : {})
  };
}

/**
 * Build only server-authoritative profile fields. A callable must append
 * serverTimestamp() to marketMetadataResolvedAt when persisting the record.
 */
function buildProviderMarketFields(market) {
  if (!market || market.allowed !== true ||
      market.marketMetadataVersion !== 1 ||
      market.marketMetadataSource !== "server_registry" ||
      typeof market.countryCode !== "string" ||
      typeof market.serviceKey !== "string" ||
      typeof market.serviceAreaId !== "string" ||
      typeof market.currencyCode !== "string") {
    throw new TypeError("A verified server-registry market is required");
  }
  return {
    countryCode: market.countryCode,
    serviceKey: market.serviceKey,
    serviceAreaId: market.serviceAreaId,
    currencyCode: market.currencyCode,
    marketMetadataVersion: 1,
    marketMetadataSource: "server_registry"
  };
}

module.exports = { getProviderServiceKey, resolveProviderMarket, buildProviderMarketFields };
