import { webcrypto as crypto } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { verifyFirebaseAppCheckToken } from "../src/app-check.js";

const PROJECT_NUMBER = "100523779075";
const PROJECT_ID = "blazing-way";
const APP_ID = "1:100523779075:web:732df54a1b0565f02e1a36";
const NOW = 1_800_000_000;

function base64url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}
async function fixture(overrides = {}) {
  const pair = await crypto.subtle.generateKey({
    name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256"
  }, true, ["sign", "verify"]);
  const jwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwk.kid = "test-key";
  jwk.use = "sig";
  const header = { alg: "RS256", typ: "JWT", kid: "test-key" };
  const claims = {
    iss: "https://firebaseappcheck.googleapis.com/" + PROJECT_NUMBER,
    aud: ["projects/" + PROJECT_NUMBER, PROJECT_ID],
    exp: NOW + 300, iat: NOW - 10, sub: APP_ID, ...overrides
  };
  const first = base64url(Buffer.from(JSON.stringify(header)));
  const second = base64url(Buffer.from(JSON.stringify(claims)));
  const unsigned = first + "." + second;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5", pair.privateKey, new TextEncoder().encode(unsigned)
  );
  const token = unsigned + "." + base64url(signature);
  const fetchImpl = async () => new Response(JSON.stringify({ keys: [jwk] }), {
    status: 200, headers: { "content-type": "application/json", "cache-control": "public, max-age=300" }
  });
  return { token, fetchImpl, jwk };
}

test("accepts a signed App Check token for the configured project and app", async () => {
  const { token, fetchImpl } = await fixture();
  const result = await verifyFirebaseAppCheckToken(token, {
    projectNumber: PROJECT_NUMBER, projectId: PROJECT_ID,
    allowedAppIds: [APP_ID], nowSeconds: NOW, fetchImpl
  });
  assert.equal(result.appId, APP_ID);
  assert.equal(result.expiresAt, NOW + 300);
});

for (const [name, claims] of [
  ["wrong issuer", { iss: "https://attacker.example/100523779075" }],
  ["wrong audience", { aud: ["projects/999999999999", "other-project"] }],
  ["expired token", { exp: NOW - 1 }],
  ["future issued-at", { iat: NOW + 120 }],
  ["future not-before", { nbf: NOW + 120 }],
  ["unapproved app id", { sub: "1:100523779075:android:unregistered" }]
]) {
  test("rejects App Check token with " + name, async () => {
    const { token, fetchImpl } = await fixture(claims);
    await assert.rejects(
      verifyFirebaseAppCheckToken(token, {
        projectNumber: PROJECT_NUMBER, projectId: PROJECT_ID,
        allowedAppIds: [APP_ID], nowSeconds: NOW, fetchImpl
      }),
      error => error.status === 401
    );
  });
}

test("fails closed when App Check allowlist configuration is missing", async () => {
  await assert.rejects(
    verifyFirebaseAppCheckToken("a.b.c", {
      projectNumber: PROJECT_NUMBER, projectId: PROJECT_ID,
      allowedAppIds: [], nowSeconds: NOW
    }),
    error => error.status === 503
  );
});


test("rejects a missing App Check token", async () => {
  await assert.rejects(
    verifyFirebaseAppCheckToken("", {
      projectNumber: PROJECT_NUMBER, projectId: PROJECT_ID,
      allowedAppIds: [APP_ID], nowSeconds: NOW, fetchImpl: async () => {
        throw new Error("JWKS must not be fetched for a missing token");
      }
    }),
    error => error.status === 401
  );
});

test("rejects malformed App Check token segments", async () => {
  await assert.rejects(
    verifyFirebaseAppCheckToken("not-a-jwt", {
      projectNumber: PROJECT_NUMBER, projectId: PROJECT_ID,
      allowedAppIds: [APP_ID], nowSeconds: NOW
    }),
    error => error.status === 401
  );
});

test("rejects a token with a tampered signature", async () => {
  const { token, fetchImpl } = await fixture();
  const parts = token.split(".");
  parts[2] = base64url(new Uint8Array(256).fill(7));
  await assert.rejects(
    verifyFirebaseAppCheckToken(parts.join("."), {
      projectNumber: PROJECT_NUMBER, projectId: PROJECT_ID,
      allowedAppIds: [APP_ID], nowSeconds: NOW, fetchImpl
    }),
    error => error.status === 401
  );
});


test("returns a service-unavailable error when Firebase JWKS cannot be fetched", async () => {
  const { token } = await fixture({ exp: NOW + 20_000 });
  await assert.rejects(
    verifyFirebaseAppCheckToken(token, {
      projectNumber: PROJECT_NUMBER, projectId: PROJECT_ID,
      allowedAppIds: [APP_ID], nowSeconds: NOW + 10_000,
      fetchImpl: async () => { throw new Error("network unavailable"); }
    }),
    error => error.status === 503
  );
});

test("fails closed when Firebase JWKS contains malformed signing keys", async () => {
  const { token } = await fixture({ exp: NOW + 40_000 });
  await assert.rejects(
    verifyFirebaseAppCheckToken(token, {
      projectNumber: PROJECT_NUMBER, projectId: PROJECT_ID,
      allowedAppIds: [APP_ID], nowSeconds: NOW + 30_000,
      fetchImpl: async () => new Response(JSON.stringify({ keys: [{ kid: "bad", kty: "oct" }] }), {
        status: 200, headers: { "cache-control": "public, max-age=60" }
      })
    }),
    error => error.status === 503
  );
});
