"use strict";

/** Haversine distance between two validated latitude/longitude points. */
function distanceKm(a, b) {
  if (!a || !b ||
      !Number.isFinite(a.lat) || !Number.isFinite(a.lng) ||
      !Number.isFinite(b.lat) || !Number.isFinite(b.lng) ||
      Math.abs(a.lat) > 90 || Math.abs(b.lat) > 90 ||
      Math.abs(a.lng) > 180 || Math.abs(b.lng) > 180) {
    return null;
  }
  const rad = value => value * Math.PI / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/**
 * Return candidates ordered nearest-first, with strict GPS validation and
 * a hard distance cap. Callers must apply role/approval/online/freshness rules.
 */
function rankGpsCandidates(origin, candidates, maxDistanceKm = 200) {
  if (!Number.isFinite(maxDistanceKm) || maxDistanceKm <= 0) {
    throw new TypeError("maxDistanceKm must be a positive finite number");
  }
  if (!origin || !Number.isFinite(origin.lat) || !Number.isFinite(origin.lng) ||
      Math.abs(origin.lat) > 90 || Math.abs(origin.lng) > 180) {
    return [];
  }
  return (Array.isArray(candidates) ? candidates : [])
    .map(candidate => {
      const km = distanceKm(origin, candidate);
      return km === null ? null : { ...candidate, distanceKm: km };
    })
    .filter(candidate => candidate && candidate.distanceKm <= maxDistanceKm)
    .sort((a, b) => a.distanceKm - b.distanceKm);
}

module.exports = { distanceKm, rankGpsCandidates };
