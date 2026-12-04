"use strict";

const { normalizeCountryServiceRegistry } = require("./country-registry");
const { validateShardSizes } = require("./country-registry-storage");

/**
 * Read-only size and schema preflight. A country shard is capped at 700 KiB,
 * leaving headroom below Firestore's 1 MiB document limit.
 */
function buildRegistryDryRunReport(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { valid: false, reason: "registry_invalid" };
  }
  const normalized = normalizeCountryServiceRegistry({ countries: raw.countries || {} });
  if (!normalized.valid) return normalized;
  const sizes = validateShardSizes(normalized.registry);
  if (!sizes.valid) return sizes;

  const countries = Object.entries(normalized.registry.countries).map(([countryCode, country]) => {
    const size = sizes.countries.find((entry) => entry.countryCode === countryCode);
    const areaCount = country.serviceAreas.length;
    const polygonPointCount = country.serviceAreas.reduce((sum, area) =>
      sum + (Array.isArray(area.boundaryPolygon) ? area.boundaryPolygon.length : 0), 0);
    return { countryCode, bytes: size.bytes, areaCount, polygonPointCount };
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
