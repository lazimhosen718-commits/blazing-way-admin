export const MAX_SERVICE_ROUTE_KM = 200;

export function validateCoordinates(point) {
  return Boolean(point && Number.isFinite(point.lat) && point.lat >= -90 && point.lat <= 90
    && Number.isFinite(point.lng) && point.lng >= -180 && point.lng <= 180);
}

export async function resolveRoadDistanceKm(pickup, destination, fetchImpl = fetch, baseUrl = "https://router.project-osrm.org") {
  if (!validateCoordinates(pickup) || !validateCoordinates(destination)) {
    throw Object.assign(new Error("Invalid pickup or destination coordinates"), { code: "invalid-coordinates" });
  }
  const url = `${baseUrl.replace(/\/$/, "")}/route/v1/driving/${pickup.lng},${pickup.lat};${destination.lng},${destination.lat}?overview=false&alternatives=false&steps=false`;
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(8000), headers: { accept: "application/json" } });
  if (!response.ok) throw Object.assign(new Error("Routing provider unavailable"), { code: "route-unavailable" });
  const payload = await response.json();
  const meters = payload?.code === "Ok" ? payload.routes?.[0]?.distance : null;
  if (!Number.isFinite(meters) || meters < 0) throw Object.assign(new Error("No valid road route"), { code: "route-unavailable" });
  const distanceKm = meters / 1000;
  if (distanceKm > MAX_SERVICE_ROUTE_KM) throw Object.assign(new Error("Route exceeds 200 km"), { code: "route-too-long", distanceKm });
  return distanceKm;
}
