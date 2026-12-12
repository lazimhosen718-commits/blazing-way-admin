import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = {
  FIREBASE_PROJECT_ID: "blazing-way",
  ALLOWED_ORIGIN: "https://lazimhosen718-commits.github.io",
  ROUTING_BASE_URL: "https://router.project-osrm.org"
};

test("health endpoint reports routing-only and never enables dispatch", async () => {
  const response = await worker.fetch(new Request("https://worker.example/health"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    mode: "routing-gateway-only",
    dispatchEnabled: false
  });
});

test("health endpoint allows only the configured browser origin", async () => {
  const response = await worker.fetch(new Request("https://worker.example/health", {
    headers: { origin: "https://attacker.example" }
  }), env);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "origin-not-allowed" });
});

test("route endpoint rejects requests without a bearer token", async () => {
  const response = await worker.fetch(new Request("https://worker.example/v1/route-check", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      pickup: { lat: 23, lng: 90 },
      destination: { lat: 24, lng: 91 }
    })
  }), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
});

test("route endpoint rejects malformed bearer tokens before routing", async () => {
  const response = await worker.fetch(new Request("https://worker.example/v1/route-check", {
    method: "POST",
    headers: {
      authorization: "Bearer not-a-jwt",
      "content-type": "application/json"
    },
    body: JSON.stringify({
      pickup: { lat: 23, lng: 90 },
      destination: { lat: 24, lng: 91 }
    })
  }), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { error: "unauthorized" });
});

test("unknown paths fail closed", async () => {
  const response = await worker.fetch(new Request("https://worker.example/admin"), env);
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not-found" });
});

test("preflight rejects a disallowed origin", async () => {
  const response = await worker.fetch(new Request("https://worker.example/v1/route-check", {
    method: "OPTIONS",
    headers: { origin: "https://attacker.example" }
  }), env);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "origin-not-allowed" });
});

test("preflight allows the configured origin", async () => {
  const response = await worker.fetch(new Request("https://worker.example/v1/route-check", {
    method: "OPTIONS",
    headers: { origin: env.ALLOWED_ORIGIN }
  }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), env.ALLOWED_ORIGIN);
});
