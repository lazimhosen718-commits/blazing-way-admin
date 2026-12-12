import test from "node:test";
import assert from "node:assert/strict";
import { resolveRoadDistanceKm, validateCoordinates } from "../src/route.js";

const pickup = { lat: 23.7806, lng: 90.4070 };
const destination = { lat: 23.8103, lng: 90.4125 };

const routeResponse = (meters, code = "Ok") => ({
  ok: true,
  json: async () => ({ code, routes: Number.isFinite(meters) ? [{ distance: meters }] : [] })
});

test("validates coordinate bounds and finite values", () => {
  assert.equal(validateCoordinates(pickup), true);
  assert.equal(validateCoordinates({ lat: -90, lng: -180 }), true);
  assert.equal(validateCoordinates({ lat: 90, lng: 180 }), true);
  assert.equal(validateCoordinates({ lat: 91, lng: 90 }), false);
  assert.equal(validateCoordinates({ lat: 23, lng: 181 }), false);
  assert.equal(validateCoordinates({ lat: Infinity, lng: 90 }), false);
  assert.equal(validateCoordinates(null), false);
  assert.equal(validateCoordinates(undefined), false);
  assert.equal(validateCoordinates({ lat: 23, lng: undefined }), false);
});

test("accepts exactly 200 km", async () => {
  const km = await resolveRoadDistanceKm(pickup, destination, async () => routeResponse(200000));
  assert.equal(km, 200);
});

test("rejects a road route above 200 km with measured distance", async () => {
  await assert.rejects(
    resolveRoadDistanceKm(pickup, destination, async () => routeResponse(200001)),
    error => error.code === "route-too-long" && error.distanceKm === 200.001
  );
});

test("does not accept client-supplied distance", async () => {
  let requested;
  const km = await resolveRoadDistanceKm(pickup, destination, async url => {
    requested = url;
    return routeResponse(12345);
  });
  assert.equal(km, 12.345);
  assert.match(requested, /route\/v1\/driving/);
});

test("rejects invalid coordinates before contacting provider", async () => {
  let called = false;
  await assert.rejects(
    resolveRoadDistanceKm({ lat: 91, lng: 90 }, destination, async () => {
      called = true;
      return routeResponse(1000);
    }),
    error => error.code === "invalid-coordinates"
  );
  assert.equal(called, false);
});

test("fails closed when route provider returns a non-OK response", async () => {
  await assert.rejects(
    resolveRoadDistanceKm(pickup, destination, async () => ({ ok: false })),
    error => error.code === "route-unavailable"
  );
});

test("fails closed for missing, malformed, or negative route distance", async () => {
  await assert.rejects(
    resolveRoadDistanceKm(pickup, destination, async () => routeResponse(Number.NaN)),
    error => error.code === "route-unavailable"
  );
  await assert.rejects(
    resolveRoadDistanceKm(pickup, destination, async () => routeResponse(-1)),
    error => error.code === "route-unavailable"
  );
  await assert.rejects(
    resolveRoadDistanceKm(pickup, destination, async () => routeResponse(1000, "NoRoute")),
    error => error.code === "route-unavailable"
  );
});

test("propagates routing network failure instead of inventing a distance", async () => {
  await assert.rejects(
    resolveRoadDistanceKm(pickup, destination, async () => {
      throw new Error("network failure");
    }),
    /network failure/
  );
});
