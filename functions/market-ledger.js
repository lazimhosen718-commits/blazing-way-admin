"use strict";

/**
 * Copies market metadata only from a complete server-registry-stamped source
 * event (for example a Ride Booking or Food Order). Wallet aggregates and
 * client-created financial requests are deliberately not assigned a market
 * from a provider's current GPS location.
 */
function buildMarketLedgerFields(source) {
  if (!source || typeof source !== "object" || Array.isArray(source) ||
      source.marketMetadataVersion !== 1 ||
      source.marketMetadataSource !== "server_registry" ||
      !source.marketMetadataResolvedAt ||
      typeof source.countryCode !== "string" || !/^[A-Z]{2}$/.test(source.countryCode) ||
      typeof source.serviceKey !== "string" || !/^[a-z][a-z0-9_]{1,63}$/.test(source.serviceKey) ||
      typeof source.serviceAreaId !== "string" || !source.serviceAreaId.trim() ||
      typeof source.currencyCode !== "string" || !/^[A-Z]{3}$/.test(source.currencyCode)) {
    return {};
  }
  return {
    countryCode: source.countryCode,
    serviceKey: source.serviceKey,
    ...(typeof source.deliveryServiceKey === "string" && source.deliveryServiceKey
      ? { deliveryServiceKey: source.deliveryServiceKey } : {}),
    serviceAreaId: source.serviceAreaId,
    currencyCode: source.currencyCode,
    marketMetadataVersion: 1,
    marketMetadataSource: "server_registry"
  };
}

module.exports = { buildMarketLedgerFields };
