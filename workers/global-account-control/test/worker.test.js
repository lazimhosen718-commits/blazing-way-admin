import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/index.js";

const allowRateLimit = { limit: async () => ({ success: true }) };
const env = {
  ADMIN_ORIGIN: "https://admin.example.com",
  IP_RATE_LIMITER: allowRateLimit,
  ACCOUNT_RATE_LIMITER: allowRateLimit,
  LOGIN_EVENT_RATE_LIMITER: allowRateLimit
};


test("blocks requests when the IP rate limit is exceeded before parsing or Firebase access", async () => {
  const deniedLimiter = { limit: async () => ({ success: false }) };
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "POST",
    headers: {
      origin: env.ADMIN_ORIGIN,
      "cf-connecting-ip": "203.0.113.10",
      "content-type": "application/json"
    },
    body: JSON.stringify({ action: "health" })
  }), { ...env, IP_RATE_LIMITER: deniedLimiter });
  assert.equal(response.status, 429);
  assert.match((await response.json()).error, /Too many requests/);
});

test("emits privacy-safe structured telemetry for rate-limit rejections", async () => {
  const previousWarn = console.warn;
  let logged = "";
  console.warn = value => { logged = String(value); };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        "cf-connecting-ip": "203.0.113.77",
        "cf-ray": "test-ray-id",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "health", email: "private@example.test", token: "secret-token" })
    }), {
      ...env,
      IP_RATE_LIMITER: { limit: async () => ({ success: false }) }
    });
    assert.equal(response.status, 429);
    const event = JSON.parse(logged);
    assert.equal(event.event, "security_request_rejected");
    assert.equal(event.status, 429);
    assert.equal(event.rayId, "test-ray-id");
    assert.equal(logged.includes("203.0.113.77"), false);
    assert.equal(logged.includes("private@example.test"), false);
    assert.equal(logged.includes("secret-token"), false);
  } finally {
    console.warn = previousWarn;
  }
});

test("fails closed when the IP rate-limit binding is missing", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "POST",
    headers: { origin: env.ADMIN_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ action: "health" })
  }), { ADMIN_ORIGIN: env.ADMIN_ORIGIN });
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /rate-limit binding is not configured/);
});

test("limits authenticated login-event writes by verified Firebase UID", async () => {
  const previousFetch = globalThis.fetch;
  let accountKey = null;
  let loginKey = null;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) return Response.json({ users: [{ localId: "verified-user-1" }] });
    throw new Error("Unexpected fetch: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer valid-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "recordLogin", appKey: "customer" })
    }), {
      ...env,
      FIREBASE_WEB_API_KEY: "test-api-key",
      ACCOUNT_RATE_LIMITER: { limit: async ({ key }) => { accountKey = key; return { success: true }; } },
      LOGIN_EVENT_RATE_LIMITER: { limit: async ({ key }) => { loginKey = key; return { success: false }; } }
    });
    assert.equal(response.status, 429);
    assert.equal(accountKey, "verified-user-1");
    assert.equal(loginKey, "verified-user-1");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("rejects non-JSON request content types", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "POST",
    headers: { origin: env.ADMIN_ORIGIN, "content-type": "text/plain" },
    body: '{"action":"health"}'
  }), env);
  assert.equal(response.status, 415);
  assert.match((await response.json()).error, /Content-Type/);
});

test("rejects malformed JSON and non-object JSON bodies", async () => {
  for (const body of ["{broken", "null", "[]"]) {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: { origin: env.ADMIN_ORIGIN, "content-type": "application/json" },
      body
    }), env);
    assert.equal(response.status, 400);
  }
});

test("rejects request bodies larger than 16 KiB before processing actions", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "POST",
    headers: { origin: env.ADMIN_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ action: "health", padding: "x".repeat(17 * 1024) })
  }), env);
  assert.equal(response.status, 413);
  assert.match((await response.json()).error, /too large/i);
});

test("projects only allowlisted roles from known account profile collections", async () => {
  const { resolveAccountRoles, normalizeLegacyRole } = await import("../src/role-projection.js");
  assert.equal(normalizeLegacyRole("support_admin"), "support_admin");
  assert.equal(normalizeLegacyRole("ride"), "ride");
  assert.equal(normalizeLegacyRole("old_superuser"), "unassigned");
  assert.equal(normalizeLegacyRole(""), "unassigned");
  assert.deepEqual(resolveAccountRoles([
    { collection: "adminAccounts", fields: { role: "support" } },
    { collection: "driverApplications", fields: { status: "approved" } },
    { collection: "driverApplications", fields: { status: "pending" } },
    { collection: "driverApplications", fields: { status: "rejected" } },
    { collection: "foodRiderProfiles", fields: { role: "food_rider" } },
    { collection: "parcelRiderProfiles", fields: { role: "parcel_rider" } },
    { collection: "merchantProfiles", fields: { role: "merchant" } },
    { collection: "passengerProfiles", fields: { role: "passenger" } },
    { collection: "foodCustomerProfiles", fields: { role: "food_customer" } },
    { collection: "adminAccounts", fields: { role: "unexpected_role" } }
  ]), ["customer", "food_customer", "food_rider", "merchant", "parcel_rider", "ride_rider", "support_admin"]);
});

test("rejects password reset requests for the protected Super Admin UID", async () => {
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
      body: JSON.stringify({ action: "sendPasswordReset", uid: "fINwRzYnqVUy6to1ZBvHzvACyqm1" })
    }), await serviceAccountEnv());
    assert.equal(response.status, 400);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("password reset resolves the destination server-side and never returns the email", async () => {
  const previousFetch = globalThis.fetch;
  let resetDestination = "";
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) return Response.json({ users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1" }] });
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "test-access-token" });
    if (url.includes("accounts:batchGet")) return Response.json({
      users: [{ localId: "target-user", email: "actual@example.test" }]
    });
    if (url.includes("accounts:sendOobCode")) {
      resetDestination = JSON.parse(init.body).email;
      return Response.json({ email: "actual@example.test" });
    }
    if (url.includes("documents")) return Response.json({ name: "auditEvents/reset-1" });
    throw new Error("Unexpected test fetch: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer super-admin-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({
        action: "sendPasswordReset",
        uid: "target-user",
        email: "attacker-controlled@example.test"
      })
    }), await serviceAccountEnv());
    assert.equal(response.status, 200);
    const responseBody = await response.json();
    assert.deepEqual(responseBody, { success: true, requestAccepted: true });
    assert.equal(JSON.stringify(responseBody).includes("@"), false);
    assert.equal(resetDestination, "actual@example.test");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("health endpoint reports safe deployment configuration without authentication", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "POST",
    headers: {
      origin: env.ADMIN_ORIGIN,
      "content-type": "application/json"
    },
    body: JSON.stringify({ action: "health" })
  }), {
    ...env,
    FIREBASE_PROJECT_ID: "blazing-way-test"
  });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), {
    ok: true,
    service: "blazing-way-global-account-control",
    projectConfigured: true,
    adminOriginConfigured: true,
    firebaseWebApiKeyConfigured: false,
    serviceAccountSecretConfigured: false
  });
});

test("API responses include defensive security and no-cache headers", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "POST",
    headers: { origin: env.ADMIN_ORIGIN, "content-type": "application/json" },
    body: JSON.stringify({ action: "health" })
  }), { ...env, FIREBASE_PROJECT_ID: "blazing-way-test" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store, max-age=0");
  assert.equal(response.headers.get("pragma"), "no-cache");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "DENY");
  assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'none'/);
});

test("preflight allows only the configured dashboard origin", async () => {
  const response = await worker.fetch(new Request("https://worker.example.com", {
    method: "OPTIONS",
    headers: { origin: env.ADMIN_ORIGIN }
  }), env);
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), env.ADMIN_ORIGIN);
  assert.match(response.headers.get("access-control-allow-headers") || "", /x-firebase-appcheck/i);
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

test("rejects disabled Firebase accounts even when the supplied ID token resolves", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ users: [{ localId: "disabled-user", disabled: true, validSince: "100" }] });
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer disabled-user-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "list" })
    }), { ...env, FIREBASE_WEB_API_KEY: "test-api-key" });
    assert.equal(response.status, 401);
    assert.match((await response.json()).error, /account is disabled/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("rejects Firebase ID tokens at or before the server revocation boundary", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ users: [{ localId: "revoked-user", disabled: false, validSince: "101" }] });
  try {
    const payload = btoa(JSON.stringify({ auth_time: 100 })).replace(/=/g, "");
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer header." + payload + ".signature",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "list" })
    }), { ...env, FIREBASE_WEB_API_KEY: "test-api-key" });
    assert.equal(response.status, 401);
    assert.match((await response.json()).error, /session has been revoked/);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("rejects Firebase ID tokens exactly at the session revocation boundary", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ users: [{ localId: "boundary-user", disabled: false, validSince: "100" }] });
  try {
    const payload = btoa(JSON.stringify({ auth_time: 100 })).replace(/=/g, "");
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer header." + payload + ".signature",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "list" })
    }), { ...env, FIREBASE_WEB_API_KEY: "test-api-key" });
    assert.equal(response.status, 401);
    assert.match((await response.json()).error, /session has been revoked/);
  } finally {
    globalThis.fetch = previousFetch;
  }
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

async function serviceAccountEnv() {
  const pair = await globalThis.crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5",
    modulusLength: 2048,
    publicExponent: Uint8Array.of(1, 0, 1),
    hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const der = await globalThis.crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const encoded = Buffer.from(der).toString("base64").match(/.{1,64}/g).join("\n");
  const privateKey = "-----BEGIN PRIVATE KEY-----\n" + encoded + "\n-----END PRIVATE KEY-----";
  return {
    ...env,
    FIREBASE_WEB_API_KEY: "test-api-key",
    FIREBASE_PROJECT_ID: "blazing-way-test",
    FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
      client_email: "worker-test@blazing-way-test.iam.gserviceaccount.com",
      private_key: privateKey,
      token_uri: "https://oauth2.googleapis.com/token"
    })
  };
}

test("lists a disabled Firebase Auth account as suspended even if its Firestore status says active", async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) {
      return Response.json({ users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1" }] });
    }
    if (url.includes("oauth2.googleapis.com/token")) {
      return Response.json({ access_token: "test-access-token" });
    }
    if (url.includes("/accounts:batchGet")) {
      return Response.json({
        users: [{ localId: "held-user", email: "held@example.test", disabled: true }]
      });
    }
    if (url.includes("/documents:batchGet")) {
      const requested = JSON.parse(init.body).documents;
      if (requested.some(name => name.endsWith("/accountControlStates/held-user"))) {
        assert.deepEqual(requested, [
          "projects/blazing-way-test/databases/(default)/documents/accountControlStates/held-user"
        ]);
        return Response.json([{
          found: {
            name: requested[0],
            fields: { status: { stringValue: "active" } }
          }
        }]);
      }
      return Response.json([]);
    }
    throw new Error("Unexpected test fetch: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer super-admin-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "list", limit: 10 })
    }), await serviceAccountEnv());
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.users[0].disabled, true);
    assert.equal(result.users[0].status, "suspended");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("recordLogin writes only to the UID verified from Firebase", async () => {
  const previousFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) return Response.json({ users: [{ localId: "ordinary-user" }] });
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "test-access-token" });
    if (url.includes("/documents/loginEvents/")) {
      calls.push({ url, body: JSON.parse(init.body) });
      return Response.json({ name: "projects/blazing-way-test/databases/(default)/documents/loginEvents/ordinary-user/loginHistory/event-1" });
    }
    throw new Error("Unexpected test fetch: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer ordinary-user-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "recordLogin", appKey: "customer", uid: "victim-user" })
    }), await serviceAccountEnv());
    assert.equal(response.status, 201);
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.includes("/loginEvents/ordinary-user/loginHistory"));
    assert.equal(calls[0].body.fields.uid.stringValue, "ordinary-user");
    assert.equal(calls[0].body.fields.appKey.stringValue, "customer");
    assert.notEqual(calls[0].body.fields.uid.stringValue, "victim-user");
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Super Admin loginHistory returns collection-group events", async () => {
  const previousFetch = globalThis.fetch;
  let queryBody = null;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) return Response.json({ users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1" }] });
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "test-access-token" });
    if (url.includes("/documents:runQuery")) {
      queryBody = JSON.parse(init.body);
      return Response.json([{
        document: {
          name: "projects/blazing-way-test/databases/(default)/documents/loginEvents/customer-1/loginHistory/login-1",
          fields: {
            uid: { stringValue: "customer-1" },
            appKey: { stringValue: "customer" },
            eventType: { stringValue: "sign_in" },
            createdAt: { timestampValue: "2026-12-15T12:00:00.000Z" }
          }
        }
      }]);
    }
    throw new Error("Unexpected test fetch: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer super-admin-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "loginHistory", limit: 50 })
    }), await serviceAccountEnv());
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.events.length, 1);
    assert.equal(data.events[0].uid, "customer-1");
    assert.equal(data.events[0].appKey, "customer");
    assert.equal(queryBody.structuredQuery.from[0].allDescendants, true);
    assert.equal(queryBody.structuredQuery.limit, 50);
    assert.equal(queryBody.structuredQuery.orderBy[1].field.fieldPath, "__name__");
    assert.equal(data.nextPageToken, null);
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


test("failed Auth deletion never records account removal as completed", async () => {
  const previousFetch = globalThis.fetch;
  const operations = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) return Response.json({ users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1" }] });
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "test-access-token" });
    if (url.includes("accounts:batchGet")) return Response.json({
      users: [{ localId: "target-user", email: "target@example.test", disabled: false }]
    });
    if (url.includes("/documents/accountControlStates/target-user")) {
      operations.push("revoke");
      return Response.json({ name: "accountControlStates/target-user" });
    }
    if (url.includes("/documents/accountControlArchives/target-user")) {
      operations.push("archive");
      return Response.json({ name: "accountControlArchives/target-user" });
    }
    if (url.includes("/documents/accountControlAuditLogs")) {
      operations.push(JSON.parse(init.body).fields.action.stringValue);
      return Response.json({ name: "accountControlAuditLogs/audit-1" });
    }
    if (url.includes("accounts:delete")) {
      operations.push("delete-auth-failed");
      return Response.json({ error: { message: "Auth deletion denied" } }, { status: 403 });
    }
    throw new Error("Unexpected test fetch: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer super-admin-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "remove", uid: "target-user" })
    }), await serviceAccountEnv());
    assert.equal(response.status, 400);
    assert.deepEqual(operations, [
      "revoke",
      "archive",
      "auth_account_removal_requested",
      "delete-auth-failed"
    ]);
    assert.ok(!operations.includes("auth_account_removed_archived"));
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("account removal records intent before and completion after Auth deletion", async () => {
  const previousFetch = globalThis.fetch;
  const operations = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) return Response.json({ users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1" }] });
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "test-access-token" });
    if (url.includes("accounts:batchGet")) return Response.json({
      users: [{ localId: "target-user", email: "target@example.test", disabled: false }]
    });
    if (url.includes("/documents/accountControlStates/target-user")) {
      operations.push("revoke");
      assert.equal(JSON.parse(init.body).fields.status.stringValue, "suspended");
      assert.equal(JSON.parse(init.body).fields.disabled.booleanValue, true);
      return Response.json({ name: "accountControlStates/target-user" });
    }
    if (url.includes("/documents/accountControlArchives/target-user")) {
      operations.push("archive");
      return Response.json({ name: "accountControlArchives/target-user" });
    }
    if (url.includes("/documents/accountControlAuditLogs")) {
      const action = JSON.parse(init.body).fields.action.stringValue;
      operations.push("audit:" + action);
      return Response.json({ name: "accountControlAuditLogs/audit-1" });
    }
    if (url.includes("accounts:delete")) {
      operations.push("delete-auth");
      return Response.json({ kind: "identitytoolkit#DeleteAccountResponse" });
    }
    throw new Error("Unexpected test fetch: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer super-admin-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "remove", uid: "target-user" })
    }), await serviceAccountEnv());
    assert.equal(response.status, 200);
    assert.deepEqual(operations, [
      "revoke",
      "archive",
      "audit:auth_account_removal_requested",
      "delete-auth",
      "audit:auth_account_removed_archived"
    ]);
    assert.deepEqual(await response.json(), { success: true, archived: true });
  } finally {
    globalThis.fetch = previousFetch;
  }
});


test("Hold blocks Firestore sessions before disabling Firebase Auth", async () => {
  const previousFetch = globalThis.fetch;
  const operations = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) return Response.json({ users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1" }] });
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "test-access-token" });
    if (url.includes("/documents/accountControlStates/target-user")) {
      operations.push("firestore-block");
      assert.equal(JSON.parse(init.body).fields.status.stringValue, "hold");
      assert.equal(JSON.parse(init.body).fields.disabled.booleanValue, true);
      return Response.json({ name: "accountControlStates/target-user" });
    }
    if (url.includes("accounts:update")) {
      operations.push("auth-disable");
      assert.equal(JSON.parse(init.body).disableUser, true);
      return Response.json({ localId: "target-user", disabled: true });
    }
    if (url.includes("/documents/accountControlAuditLogs")) {
      operations.push("audit");
      return Response.json({ name: "accountControlAuditLogs/audit-1" });
    }
    throw new Error("Unexpected test fetch: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer super-admin-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "setStatus", uid: "target-user", status: "hold" })
    }), await serviceAccountEnv());
    assert.equal(response.status, 200);
    assert.deepEqual(operations, ["firestore-block", "auth-disable", "audit"]);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("Restore enables Auth before opening Firestore access", async () => {
  const previousFetch = globalThis.fetch;
  const operations = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) return Response.json({ users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1" }] });
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "test-access-token" });
    if (url.includes("accounts:update")) {
      operations.push("auth-enable");
      assert.equal(JSON.parse(init.body).disableUser, false);
      return Response.json({ localId: "target-user", disabled: false });
    }
    if (url.includes("/documents/accountControlStates/target-user")) {
      operations.push("firestore-restore");
      assert.equal(JSON.parse(init.body).fields.status.stringValue, "active");
      assert.equal(JSON.parse(init.body).fields.disabled.booleanValue, false);
      return Response.json({ name: "accountControlStates/target-user" });
    }
    if (url.includes("/documents/accountControlAuditLogs")) {
      operations.push("audit");
      return Response.json({ name: "accountControlAuditLogs/audit-1" });
    }
    throw new Error("Unexpected test fetch: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer super-admin-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "setStatus", uid: "target-user", status: "active" })
    }), await serviceAccountEnv());
    assert.equal(response.status, 200);
    assert.deepEqual(operations, ["auth-enable", "firestore-restore", "audit"]);
  } finally {
    globalThis.fetch = previousFetch;
  }
});


test("loginHistory paginates with a stable timestamp and document cursor", async () => {
  const previousFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) return Response.json({ users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1" }] });
    if (url.includes("oauth2.googleapis.com/token")) return Response.json({ access_token: "test-access-token" });
    if (url.includes("/documents:runQuery")) {
      const query = JSON.parse(init.body).structuredQuery;
      requests.push(query);
      if (requests.length === 1) return Response.json([{
        document: {
          name: "projects/blazing-way-test/databases/(default)/documents/loginEvents/customer-1/loginHistory/event-2",
          fields: { uid: { stringValue: "customer-1" }, appKey: { stringValue: "customer" }, createdAt: { timestampValue: "2026-12-18T12:00:00.000Z" } }
        }
      }]);
      return Response.json([]);
    }
    throw new Error("Unexpected test fetch: " + url);
  };
  try {
    const makeRequest = async pageToken => worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: { origin: env.ADMIN_ORIGIN, authorization: "Bearer super-admin-token", "content-type": "application/json" },
      body: JSON.stringify({ action: "loginHistory", limit: 1, ...(pageToken ? { pageToken } : {}) })
    }), await serviceAccountEnv());
    const first = await (await makeRequest()).json();
    assert.ok(first.nextPageToken);
    const secondResponse = await makeRequest(first.nextPageToken);
    assert.equal(secondResponse.status, 200);
    assert.deepEqual(requests[1].startAt.values, [
      { timestampValue: "2026-12-18T12:00:00.000Z" },
      { referenceValue: "projects/blazing-way-test/databases/(default)/documents/loginEvents/customer-1/loginHistory/event-2" }
    ]);
    assert.equal(requests[1].startAt.before, false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});


test("enforced App Check rejects a missing token before Firebase authentication", async () => {
  const previousFetch = globalThis.fetch;
  let firebaseLookupCalled = false;
  globalThis.fetch = async (input) => {
    if (String(input).includes("accounts:lookup")) firebaseLookupCalled = true;
    throw new Error("Firebase lookup must not run for a missing App Check token");
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer deliberately-invalid-id-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "recordLogin", appKey: "customer" })
    }), {
      ...env,
      APP_CHECK_ENFORCEMENT: "true",
      FIREBASE_PROJECT_NUMBER: "100523779075",
      FIREBASE_PROJECT_ID: "blazing-way",
      APP_CHECK_ALLOWED_APP_IDS: "1:100523779075:web:732df54a1b0565f02e1a36"
    });
    assert.equal(response.status, 401);
    assert.equal(firebaseLookupCalled, false);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("verifyConfig checks service-account Auth and Firestore read access without returning data", async () => {
  const previousFetch = globalThis.fetch;
  const operations = [];
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url.includes("accounts:lookup")) {
      return Response.json({ users: [{ localId: "fINwRzYnqVUy6to1ZBvHzvACyqm1" }] });
    }
    if (url.includes("oauth2.googleapis.com/token")) {
      return Response.json({ access_token: "test-access-token" });
    }
    if (url.includes("accounts:batchGet")) {
      operations.push("auth-read");
      return Response.json({ users: [] });
    }
    if (url.includes("/documents:runQuery")) {
      operations.push("firestore-read");
      return Response.json([]);
    }
    throw new Error("Unexpected test fetch: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://worker.example.com", {
      method: "POST",
      headers: {
        origin: env.ADMIN_ORIGIN,
        authorization: "Bearer super-admin-token",
        "content-type": "application/json"
      },
      body: JSON.stringify({ action: "verifyConfig" })
    }), await serviceAccountEnv());
    assert.equal(response.status, 200);
    assert.deepEqual(operations, ["auth-read", "firestore-read"]);
    assert.deepEqual(await response.json(), {
      success: true,
      projectId: "blazing-way-test",
      serviceAccountToken: "valid",
      firebaseAuthAdminRead: "valid",
      firestoreRead: "valid"
    });
  } finally {
    globalThis.fetch = previousFetch;
  }
});
