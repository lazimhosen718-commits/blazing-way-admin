import test from "node:test";
import assert from "node:assert/strict";
import { resolveRoadDistanceKm } from "../src/route.js";

const routeResponse = meters => ({ ok: true, json: async () => ({ code: "Ok", routes: [{ distance: meters }] }) });

test("accepts exactly 200 km", async () => {
  const km = await resolveRoadDistanceKm({ lat: 23, lng: 90 }, { lat: 24, lng: 91 }, async () => routeResponse(200000));
  assert.equal(km, 200);
});

test("rejects a road route above 200 km", async () => {
  await assert.rejects(
    resolveRoadDistanceKm({ lat: 23, lng: 90 }, { lat: 24, lng: 91 }, async () => routeResponse(200001)),
    error => error.code === "route-too-long"
  );
});

test("does not accept client-supplied distance", async () => {
  let requested;
  const km = await resolveRoadDistanceKm({ lat: 23, lng: 90 }, { lat: 24, lng: 91 }, async url => {
    requested = url;
    return routeResponse(12345);
  });
  assert.equal(km, 12.345);
  assert.match(requested, /route\/v1\/driving/);
});

test("fails closed when route provider is unavailable", async () => {
  await assert.rejects(
    resolveRoadDistanceKm({ lat: 23, lng: 90 }, { lat: 24, lng: 91 }, async () => ({ ok: false })),
    error => error.code === "route-unavailable"
  );
});

test("rejects invalid coordinates", async () => {
  await assert.rejects(
    resolveRoadDistanceKm({ lat: 91, lng: 90 }, { lat: 24, lng: 91 }),
    error => error.code === "invalid-coordinates"
  );
});
