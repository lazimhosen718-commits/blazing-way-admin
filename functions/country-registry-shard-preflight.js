"use strict";

const { normalizeCountryServiceRegistry } = require("./country-registry");

/**
 * Build a bounded, read-only size report for a legacy v1 registry.
 * No shard writes, activation, or index generation occurs here.
 */
function buildRegistryDryRunReport(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, reason: "registry_invalid" };
  }
  const normalized = normalizeCountryServiceRegistry({ countries: raw.countries || {} });
  if (!normalized.valid) return normalized;

  const countries = Object.entries(normalized.registry.countries).map(([countryCode, country]) => {
    const bytes = Buffer.byteLength(JSON.stringify(country), "utf8");
    const areaCount = country.serviceAreas.length;
    const polygonPointCount = country.serviceAreas.reduce((sum, area) =>
      sum + (Array.isArray(area.boundaryPolygon) ? area.boundaryPolygon.length : 0), 0);
    return { countryCode, bytes, areaCount, polygonPointCount };
  });
  return {
    valid: true,
    schemaVersion: Number(raw.schemaVersion || 1),
    countryCount: countries.length,
    countries,
    totalBytes: countries.reduce((sum, country) => sum + country.bytes, 0),
    writePerformed: false,
    activationPerformed: false
  };
}

module.exports = { buildRegistryDryRunReport };
