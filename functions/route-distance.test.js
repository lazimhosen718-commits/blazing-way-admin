const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveRoadDistanceKm } = require("./route-distance");

function response(meters) {
  return { ok: true, json: async () => ({ code: "Ok", routes: [{ distance: meters }] }) };
}

test("server route resolver accepts exactly 200 km", async () => {
  const distance = await resolveRoadDistanceKm(
    { lat: 23.7, lng: 90.4 }, { lat: 24.0, lng: 90.5 },
    async () => response(200000)
  );
  assert.equal(distance, 200);
});

test("server route resolver rejects routes above 200 km", async () => {
  await assert.rejects(
    resolveRoadDistanceKm({ lat: 23.7, lng: 90.4 }, { lat: 24.0, lng: 90.5 },
      async () => response(200001)),
    error => error.code === "route-too-long" && error.distanceKm > 200
  );
});

test("server route resolver does not trust a client supplied distance", async () => {
  let requestedUrl = "";
  const distance = await resolveRoadDistanceKm(
    { lat: 23.7, lng: 90.4 }, { lat: 24.0, lng: 90.5 },
    async url => { requestedUrl = url; return response(125000); }
  );
  assert.equal(distance, 125);
  assert.match(requestedUrl, /route\/v1\/driving/);
});

test("server route resolver fails closed on missing route", async () => {
  await assert.rejects(
    resolveRoadDistanceKm({ lat: 23.7, lng: 90.4 }, { lat: 24.0, lng: 90.5 },
      async () => ({ ok: true, json: async () => ({ code: "NoRoute", routes: [] }) })),
    /could not be resolved/
  );
});

test("server route resolver rejects invalid coordinates", async () => {
  await assert.rejects(
    resolveRoadDistanceKm({ lat: 91, lng: 90.4 }, { lat: 24.0, lng: 90.5 },
      async () => response(1000)),
    /Invalid pickup coordinates/
  );
});
