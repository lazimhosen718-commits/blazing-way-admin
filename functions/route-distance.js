const MAX_SERVICE_ROUTE_KM = 200;

function validCoordinate(value, min, max) {
  return Number.isFinite(Number(value)) && Number(value) >= min && Number(value) <= max;
}

/**
 * Resolve road distance from a public OSRM routing endpoint.
 * The returned distance is in kilometres and is never taken from client input.
 * Fail closed when the routing service is unavailable or returns no route.
 */
async function resolveRoadDistanceKm(pickup, destination, fetchImpl = globalThis.fetch) {
  for (const [point, name] of [[pickup, "pickup"], [destination, "destination"]]) {
    if (!point || !validCoordinate(point.lat, -90, 90) ||
        !validCoordinate(point.lng, -180, 180)) {
      throw new TypeError(`Invalid ${name} coordinates`);
    }
  }
  if (typeof fetchImpl !== "function") throw new TypeError("Fetch implementation unavailable");
  const url = "https://router.project-osrm.org/route/v1/driving/"
    + Number(pickup.lng) + "," + Number(pickup.lat) + ";"
    + Number(destination.lng) + "," + Number(destination.lat)
    + "?overview=false&alternatives=false&steps=false";
  const response = await fetchImpl(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
  if (!response || !response.ok) throw new Error("Road route service unavailable");
  const data = await response.json();
  const meters = Number(data?.routes?.[0]?.distance);
  if (data?.code !== "Ok" || !Number.isFinite(meters) || meters <= 0) {
    throw new Error("Road route could not be resolved");
  }
  const distanceKm = meters / 1000;
  if (distanceKm > MAX_SERVICE_ROUTE_KM) {
    const error = new RangeError("Service route exceeds 200 km");
    error.code = "route-too-long";
    error.distanceKm = distanceKm;
    throw error;
  }
  return distanceKm;
}

module.exports = { MAX_SERVICE_ROUTE_KM, resolveRoadDistanceKm };
