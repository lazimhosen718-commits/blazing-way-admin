import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = { ADMIN_ORIGIN: "https://admin.example.com" };

test("preflight allows only the configured dashboard origin", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "OPTIONS",
    headers: { origin: env.ADMIN_ORIGIN }
  }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), env.ADMIN_ORIGIN);
});

test("rejects an untrusted browser origin before authentication", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "POST",
    headers: { origin: "https://attacker.example", "content-type": "application/json" },
    body: JSON.stringify({ action: "list" })
  }), env);
  assert.equal(response.status, 403);
});

test("rejects non-POST methods", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "GET",
    headers: { origin: env.ADMIN_ORIGIN }
  }), env);
  assert.equal(response.status, 405);
});

test("rejects missing Firebase ID token", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "POST",
    headers: { origin: env.ADMIN_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ action: "list" })
  }), env);
  assert.equal(response.status, 403);
  assert.match((await response.json()).error, /Authentication required/);
});
