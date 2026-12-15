import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const env = { ADMIN_ORIGIN: "https://admin.example.com" };

test("projects only allowlisted roles from known account profile collections", async () => {
  const { resolveAccountRoles } = await import("../src/role-projection.js");
  assert.deepEqual(resolveAccountRoles([
    { collection: "adminAccounts", fields: { role: "support" } },
    { collection: "driverApplications", fields: { status: "approved" } },
    { collection: "foodRiderProfiles", fields: { role: "food_rider" } },
    { collection: "parcelRiderProfiles", fields: { role: "parcel_rider" } },
    { collection: "merchantProfiles", fields: { role: "merchant" } },
    { collection: "passengerProfiles", fields: { role: "passenger" } },
    { collection: "foodCustomerProfiles", fields: { role: "food_customer" } },
    { collection: "adminAccounts", fields: { role: "unexpected_role" } }
  ]), ["customer", "food_customer", "food_rider", "merchant", "parcel_rider", "ride_rider", "support_admin"]);
});

test("rejects malformed Super Admin password reset targets", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1" }] });
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer test-firebase-id-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "sendPasswordReset", uid: "ordinary-user", email: "not-an-email" })
    }), { ...env, FIREBASE_WEB_API_KEY: "test-api-key" });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /email is invalid/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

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

test("rejects authenticated callers other than the fixed Super Admin", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ users: [{ localId: "ordinary-user" }] });
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer test-firebase-id-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "list" })
    }), { ...env, FIREBASE_WEB_API_KEY: "test-api-key" });
    assert.equal(response.status, 403);
    assert.match((await response.json()).error, /Super Admin access denied/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("login event endpoint authenticates ordinary users before validating the app key", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ users: [{ localId: "ordinary-user" }] });
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer ordinary-user-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "recordLogin", appKey: "untrusted-app", uid: "someone-else" })
    }), { ...env, FIREBASE_WEB_API_KEY: "test-api-key" });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /Unsupported login app/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("denies login history reads to authenticated non-Super-Admin accounts", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ users: [{ localId: "ordinary-user" }] });
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer ordinary-user-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "loginHistory", limit: 100 })
    }), { ...env, FIREBASE_WEB_API_KEY: "test-api-key" });
    assert.equal(response.status, 403);
    assert.match((await response.json()).error, /Super Admin access denied/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("protects the Super Admin account from self-removal", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({
    users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1", email: "superadmin@example.test" }]
  });
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer test-firebase-id-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({
        action: "remove",
        uid: "fINwRzYnqVUy6to1ZBvHzvACyqm1"
      })
    }), { ...env, FIREBASE_WEB_API_KEY: "test-api-key" });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /protected/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("fails closed until an exact dashboard origin is configured", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "list" })
  }), {});
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /origin is not configured/);
});
