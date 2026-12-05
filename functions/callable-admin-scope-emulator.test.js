"use strict";

const assert = require("node:assert/strict");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const PROJECT_ID = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "blazing-way";
const FUNCTIONS_BASE = process.env.FUNCTIONS_EMULATOR_BASE ||
  `http://127.0.0.1:5001/${PROJECT_ID}/asia-south1`;
const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
const SUPER_ADMIN_UID = "fINwRzYnqVUy6to1ZBvHzvACyqm1";
const TARGET_UID = "food-admin-emulator";
const OTHER_UID = "other-admin-emulator";
const PASSWORD = "EmulatorPass123!";

if (!getApps().length) initializeApp({ projectId: PROJECT_ID });
const auth = getAuth();
const db = getFirestore();

async function resetAuthUser(uid, email) {
  try { await auth.deleteUser(uid); } catch (error) {
    if (error.code !== "auth/user-not-found") throw error;
  }
  return auth.createUser({ uid, email, password: PASSWORD, disabled: false });
}

async function seed() {
  await resetAuthUser(SUPER_ADMIN_UID, "super-admin@emulator.test");
  await resetAuthUser(TARGET_UID, "food-admin@emulator.test");
  await resetAuthUser(OTHER_UID, "other-admin@emulator.test");

  await db.collection("adminAccounts").doc(TARGET_UID).set({
    uid: TARGET_UID, email: "food-admin@emulator.test", displayName: "Food Admin",
    role: "food", status: "active"
  });
  await db.collection("adminAccounts").doc(OTHER_UID).set({
    uid: OTHER_UID, email: "other-admin@emulator.test", displayName: "Other Admin",
    role: "food", status: "active"
  });

  await db.collection("platformConfig").doc("countryServiceRegistry").set({
    schemaVersion: 2,
    countryCodes: ["BD"],
    updatedBy: SUPER_ADMIN_UID,
    updatedAt: FieldValue.serverTimestamp()
  });
  await db.collection("platformConfig").doc("countryServiceRegistryCountries")
    .collection("items").doc("BD").set({
      countryCode: "BD",
      schemaVersion: 2,
      updatedBy: SUPER_ADMIN_UID,
      country: {
        countryCode: "BD",
        status: "active",
        currencyCode: "BDT",
        services: { food: { enabled: true, status: "active" } },
        serviceAreas: [
          { areaId: "dhaka-core", status: "active", serviceKeys: ["food"] }
        ]
      }
    });
}

async function idTokenFor(uid, email) {
  const response = await fetch(
    `http://${AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`,
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true })
    }
  );
  const body = await response.json();
  if (!response.ok) throw new Error(`Auth emulator sign-in failed for ${uid}: ${JSON.stringify(body)}`);
  return body.idToken;
}

async function call(name, token, data) {
  const response = await fetch(`${FUNCTIONS_BASE}/${name}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`
    },
    body: JSON.stringify({ data })
  });
  const body = await response.json();
  return { status: response.status, body };
}

async function main() {
  await seed();

  const superToken = await idTokenFor(SUPER_ADMIN_UID, "super-admin@emulator.test");
  const otherToken = await idTokenFor(OTHER_UID, "other-admin@emulator.test");

  const validScope = {
    countryCodes: ["BD"],
    serviceKeys: ["food"],
    serviceAreas: { BD: ["dhaka-core"] }
  };

  const success = await call("setServiceAdminAccessScope", superToken, {
    uid: TARGET_UID,
    accessScope: validScope
  });
  assert.equal(success.status, 200, JSON.stringify(success.body));
  assert.equal(success.body.result?.success, true);
  assert.equal(success.body.result?.enforcementStatus,
    "read_scope_enforced_metadata_stamping_pending");

  const saved = await db.collection("adminAccounts").doc(TARGET_UID).get();
  assert.deepEqual(saved.data().accessScope, validScope);

  const audits = await db.collection("adminAuditLogs")
    .where("targetUid", "==", TARGET_UID).get();
  assert.equal(audits.size, 1);

  const badUid = await call("setServiceAdminAccessScope", superToken, {
    uid: " bad/path ",
    accessScope: validScope
  });
  assert.equal(badUid.status, 400);
  assert.equal(badUid.body.error?.status, "INVALID_ARGUMENT");

  const crossRole = await call("setServiceAdminAccessScope", superToken, {
    uid: TARGET_UID,
    accessScope: {
      countryCodes: ["BD"],
      serviceKeys: ["parcel"],
      serviceAreas: { BD: ["dhaka-core"] }
    }
  });
  assert.equal(crossRole.status, 400);
  assert.equal(crossRole.body.error?.status, "INVALID_ARGUMENT");

  const nonSuperAdmin = await call("setServiceAdminAccessScope", otherToken, {
    uid: TARGET_UID,
    accessScope: validScope
  });
  assert.equal(nonSuperAdmin.status, 403);
  assert.equal(nonSuperAdmin.body.error?.status, "PERMISSION_DENIED");

  await db.collection("adminAccounts").doc(TARGET_UID).update({ status: "disabled" });
  const disabled = await call("setServiceAdminAccessScope", superToken, {
    uid: TARGET_UID,
    accessScope: validScope
  });
  assert.equal(disabled.status, 400);
  assert.equal(disabled.body.error?.status, "FAILED_PRECONDITION");

  await db.collection("adminAccounts").doc(TARGET_UID).update({ status: "active" });
  const badArea = await call("setServiceAdminAccessScope", superToken, {
    uid: TARGET_UID,
    accessScope: {
      countryCodes: ["BD"],
      serviceKeys: ["food"],
      serviceAreas: { BD: ["not-registered"] }
    }
  });
  assert.equal(badArea.status, 400);
  assert.equal(badArea.body.error?.status, "FAILED_PRECONDITION");

  console.log("Callable Admin Scope Emulator: PASS");
  console.log("Validated: Super Admin auth, real callable write+audit, invalid UID, role mismatch, non-Super Admin denial, disabled target, invalid area.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
