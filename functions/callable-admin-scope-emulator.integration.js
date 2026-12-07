"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { initializeApp, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");

const PROJECT_ID = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || "blazing-way";
const FUNCTIONS_BASE = process.env.FUNCTIONS_EMULATOR_BASE || `http://127.0.0.1:5001/${PROJECT_ID}/asia-south1`;
const AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
// Ensure Admin SDK traffic is routed to local emulators, never production.
process.env.GCLOUD_PROJECT = PROJECT_ID;
process.env.GOOGLE_CLOUD_PROJECT = PROJECT_ID;
process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_EMULATOR_HOST;
process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8080";
const SUPER_ADMIN_UID = "fINwRzYnqVUy6to1ZBvHzvACyqm1";
const TARGET_UID = "food-admin-emulator";
const OTHER_UID = "other-admin-emulator";
const SUPPORT_UID = "support-admin-emulator";
const CUSTOMER_UID = "support-customer-emulator";
const OUTSIDER_UID = "support-outsider-emulator";
const FOOD_RIDER_UID = "food-rider-otp-emulator";
const OTHER_FOOD_RIDER_UID = "other-food-rider-otp-emulator";
const RIDE_DRIVER_UID = "ride-driver-stop-emulator";
const PROVIDER_UIDS = { driver: "gps-driver-application-emulator", foodRider: "gps-food-rider-application-emulator", merchant: "gps-merchant-application-emulator", parcelRider: "gps-parcel-rider-application-emulator", outsideMerchant: "gps-outside-merchant-emulator", unmappedMerchant: "gps-unmapped-merchant-emulator" };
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
  await resetAuthUser(SUPPORT_UID, "support-admin@emulator.test");
  await resetAuthUser(CUSTOMER_UID, "support-customer@emulator.test");
  await resetAuthUser(OUTSIDER_UID, "support-outsider@emulator.test");
  await resetAuthUser(FOOD_RIDER_UID, "food-rider-otp@emulator.test");
  await resetAuthUser(OTHER_FOOD_RIDER_UID, "other-food-rider-otp@emulator.test");
  await resetAuthUser(RIDE_DRIVER_UID, "ride-driver-stop@emulator.test");
  await resetAuthUser(PROVIDER_UIDS.driver, "gps-driver-application@emulator.test");
  await resetAuthUser(PROVIDER_UIDS.foodRider, "gps-food-rider-application@emulator.test");
  await resetAuthUser(PROVIDER_UIDS.merchant, "gps-merchant-application@emulator.test");
  await resetAuthUser(PROVIDER_UIDS.parcelRider, "gps-parcel-rider-application@emulator.test");
  await resetAuthUser(PROVIDER_UIDS.outsideMerchant, "gps-outside-merchant@emulator.test");
  await resetAuthUser(PROVIDER_UIDS.unmappedMerchant, "gps-unmapped-merchant@emulator.test");
  await db.collection("foodRiderProfiles").doc(FOOD_RIDER_UID).set({ uid: FOOD_RIDER_UID, role: "food_rider", status: "approved" });
  await db.collection("foodRiderProfiles").doc(OTHER_FOOD_RIDER_UID).set({ uid: OTHER_FOOD_RIDER_UID, role: "food_rider", status: "approved" });
  await db.collection("adminAccounts").doc(TARGET_UID).set({
    uid: TARGET_UID, email: "food-admin@emulator.test", displayName: "Food Admin",
    role: "food", status: "active"
  });
  await db.collection("adminAccounts").doc(OTHER_UID).set({
    uid: OTHER_UID, email: "other-admin@emulator.test", displayName: "Other Admin",
    role: "food", status: "active"
  });
  await db.collection("adminAccounts").doc(SUPPORT_UID).set({
    uid: SUPPORT_UID, email: "support-admin@emulator.test", displayName: "Support Admin",
    role: "support", status: "active"
  });
  await db.collection("securityReviewTickets").doc("appeal-unassigned-emulator").set({
    customerUid: "appeal-customer-unassigned", reason: "Unassigned appeal", status: "pending", assignedSupportUid: null
  });
  await db.collection("securityReviewTickets").doc("appeal-assigned-emulator").set({
    customerUid: "appeal-customer-assigned", reason: "Assigned appeal", status: "pending", assignedSupportUid: SUPPORT_UID
  });
  await db.collection("platformConfig").doc("countryServiceRegistry").set({
    schemaVersion: 2, countryCodes: ["BD"], updatedBy: SUPER_ADMIN_UID,
    updatedAt: FieldValue.serverTimestamp()
  });
  await db.collection("platformConfig").doc("countryServiceRegistryCountries").collection("items").doc("BD").set({
    countryCode: "BD", schemaVersion: 2, updatedBy: SUPER_ADMIN_UID,
    country: {
      countryCode: "BD", status: "active", currencyCode: "BDT",
      launchGates: { phoneVerification: true, payments: true, providerOnboarding: true, compliance: true, support: true, localization: true },
      phone: { otpProviderConfigRef: "emulator-otp-bd" },
      paymentMethods: [{ methodKey: "cash", status: "active", currencyCode: "BDT" }],
      services: {
        food: { enabled: true, status: "active" },
        food_delivery: { enabled: true, status: "active" },
        parcel: { enabled: true, status: "active" },
        bike_ride: { enabled: true, status: "active" },
        car_ride: { enabled: true, status: "active" }
      },
      serviceAreas: [
        { areaId: "dhaka-core", status: "active", serviceKeys: ["food", "food_delivery", "parcel", "bike_ride", "car_ride"], boundaryPolygon: [{ longitude: 90, latitude: 23 }, { longitude: 91, latitude: 23 }, { longitude: 91, latitude: 24 }, { longitude: 90, latitude: 24 }] },
        { areaId: "chattogram-core", status: "active", serviceKeys: ["food", "food_delivery", "parcel", "bike_ride", "car_ride"], boundaryPolygon: [{ longitude: 91.7, latitude: 22.2 }, { longitude: 92, latitude: 22.2 }, { longitude: 92, latitude: 22.5 }, { longitude: 91.7, latitude: 22.5 }] }
      ]
    }
  });
}

async function idTokenFor(email) {
  const response = await fetch(`http://${AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true })
  });
  const body = await response.json();
  if (!response.ok) throw new Error(`Auth emulator sign-in failed: ${JSON.stringify(body)}`);
  return body.idToken;
}

async function call(name, token, data) {
  const response = await fetch(`${FUNCTIONS_BASE}/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ data })
  });
  return { status: response.status, body: await response.json() };
}

async function main() {
  await seed();
  const superToken = await idTokenFor("super-admin@emulator.test");
  const otherToken = await idTokenFor("other-admin@emulator.test");
  const supportToken = await idTokenFor("support-admin@emulator.test");
  const customerToken = await idTokenFor("support-customer@emulator.test");
  const outsiderToken = await idTokenFor("support-outsider@emulator.test");
  const foodRiderToken = await idTokenFor("food-rider-otp@emulator.test");
  const otherFoodRiderToken = await idTokenFor("other-food-rider-otp@emulator.test");
  const rideDriverToken = await idTokenFor("ride-driver-stop@emulator.test");
  // Security Appeal review is limited to Super Admin or the specifically assigned active Support Admin.
  const unassignedAppeal = await call("reviewSecurityReviewRequest", supportToken, {
    ticketId: "appeal-unassigned-emulator", decision: "monitor", note: "Must be assigned first"
  });
  assert.equal(unassignedAppeal.status, 403, JSON.stringify(unassignedAppeal.body));
  assert.equal(unassignedAppeal.body.error?.status, "PERMISSION_DENIED");

  const nonSupportAppeal = await call("reviewSecurityReviewRequest", otherToken, {
    ticketId: "appeal-assigned-emulator", decision: "monitor", note: "Food Admin cannot review"
  });
  assert.equal(nonSupportAppeal.status, 403, JSON.stringify(nonSupportAppeal.body));
  assert.equal(nonSupportAppeal.body.error?.status, "PERMISSION_DENIED");

  const assignedAppeal = await call("reviewSecurityReviewRequest", supportToken, {
    ticketId: "appeal-assigned-emulator", decision: "monitor", note: "Assigned Support review"
  });
  assert.equal(assignedAppeal.status, 200, JSON.stringify(assignedAppeal.body));
  assert.equal(assignedAppeal.body.result?.decision, "monitor");
  assert.equal((await db.collection("securityRestrictions").doc("appeal-customer-assigned").get()).data().status, "monitoring");

  const replayAppeal = await call("reviewSecurityReviewRequest", supportToken, {
    ticketId: "appeal-assigned-emulator", decision: "restore", note: "Replay must fail"
  });
  assert.equal(replayAppeal.status, 400, JSON.stringify(replayAppeal.body));
  assert.equal(replayAppeal.body.error?.status, "FAILED_PRECONDITION");

  const makeFoodOrder = async (orderId) => db.collection("foodOrders").doc(orderId).set({
    customerId: CUSTOMER_UID, riderId: FOOD_RIDER_UID, assignedRiderId: FOOD_RIDER_UID,
    riderAcceptedAt: new Date(), status: "picked_up", createdAt: FieldValue.serverTimestamp()
  });
  await makeFoodOrder("food-otp-valid-order");
  await makeFoodOrder("food-otp-lock-order");
  await makeFoodOrder("food-otp-expired-order");
  await makeFoodOrder("food-otp-wrong-rider-order");

  const ownOtp = await call("createFoodDeliveryOtp", customerToken, { orderId: "food-otp-valid-order" });
  assert.equal(ownOtp.status, 200, JSON.stringify(ownOtp.body));
  assert.match(ownOtp.body.result?.otp || "", /^\d{6}$/);
  const cooldownOtp = await call("createFoodDeliveryOtp", customerToken, { orderId: "food-otp-valid-order" });
  assert.equal(cooldownOtp.status, 429, JSON.stringify(cooldownOtp.body));
  const outsiderOtp = await call("createFoodDeliveryOtp", outsiderToken, { orderId: "food-otp-valid-order" });
  assert.equal(outsiderOtp.status, 403);
  const noOtpDelivered = await call("updateFoodDeliveryStatus", foodRiderToken, { orderId: "food-otp-valid-order", status: "delivered" });
  assert.equal(noOtpDelivered.status, 400, JSON.stringify(noOtpDelivered.body));
  const wrongOtp = ownOtp.body.result.otp === "999999" ? "999998" : "999999";
  for (let attempt = 0; attempt < 4; attempt++) {
    const wrong = await call("completeFoodDeliveryWithOtp", foodRiderToken, { orderId: "food-otp-valid-order", otp: wrongOtp });
    assert.equal(wrong.status, 403);
  }
  const correctOtp = await call("completeFoodDeliveryWithOtp", foodRiderToken, {
    orderId: "food-otp-valid-order", otp: ownOtp.body.result.otp
  });
  assert.equal(correctOtp.status, 200, JSON.stringify(correctOtp.body));
  assert.equal(correctOtp.body.result?.status, "delivered");
  const completedFoodOrder = await db.collection("foodOrders").doc("food-otp-valid-order").get();
  assert.equal(completedFoodOrder.data().completionMethod, "customer_otp");
  assert.equal((await db.collection("foodDeliveryCompletionSecrets").doc("food-otp-valid-order").get()).exists, false);

  const lockOtp = await call("createFoodDeliveryOtp", customerToken, { orderId: "food-otp-lock-order" });
  assert.equal(lockOtp.status, 200, JSON.stringify(lockOtp.body));
  const lockWrongOtp = lockOtp.body.result.otp === "999999" ? "999998" : "999999";
  for (let attempt = 0; attempt < 5; attempt++) {
    const wrong = await call("completeFoodDeliveryWithOtp", foodRiderToken, { orderId: "food-otp-lock-order", otp: lockWrongOtp });
    assert.equal(wrong.status, 403);
  }
  assert.equal((await db.collection("foodDeliveryCompletionSecrets").doc("food-otp-lock-order").get()).exists, false);
  const afterLock = await db.collection("foodOrders").doc("food-otp-lock-order").get();
  assert.equal(afterLock.data().status, "picked_up");

  // An OTP is bound to the assigned rider; another approved rider cannot use it.
  const wrongRiderOtp = await call("createFoodDeliveryOtp", customerToken, { orderId: "food-otp-wrong-rider-order" });
  assert.equal(wrongRiderOtp.status, 200, JSON.stringify(wrongRiderOtp.body));
  const wrongRiderAttempt = await call("completeFoodDeliveryWithOtp", otherFoodRiderToken, {
    orderId: "food-otp-wrong-rider-order", otp: wrongRiderOtp.body.result.otp
  });
  assert.equal(wrongRiderAttempt.status, 403, JSON.stringify(wrongRiderAttempt.body));
  const assignedRiderCompletion = await call("completeFoodDeliveryWithOtp", foodRiderToken, {
    orderId: "food-otp-wrong-rider-order", otp: wrongRiderOtp.body.result.otp
  });
  assert.equal(assignedRiderCompletion.status, 200, JSON.stringify(assignedRiderCompletion.body));

  // Expired OTPs are rejected and their secret is deleted.
  const expiredOtp = await call("createFoodDeliveryOtp", customerToken, { orderId: "food-otp-expired-order" });
  assert.equal(expiredOtp.status, 200, JSON.stringify(expiredOtp.body));
  await db.collection("foodDeliveryCompletionSecrets").doc("food-otp-expired-order").update({ expiresAtMs: Date.now() - 1 });
  const expiredAttempt = await call("completeFoodDeliveryWithOtp", foodRiderToken, {
    orderId: "food-otp-expired-order", otp: expiredOtp.body.result.otp
  });
  assert.equal(expiredAttempt.body.error?.status, "DEADLINE_EXCEEDED", JSON.stringify(expiredAttempt.body));
  assert.equal((await db.collection("foodDeliveryCompletionSecrets").doc("food-otp-expired-order").get()).exists, false);
  assert.equal((await db.collection("foodOrders").doc("food-otp-expired-order").get()).data().status, "picked_up");

  const validScope = { countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: { BD: ["dhaka-core"] } };

  const success = await call("setServiceAdminAccessScope", superToken, { uid: TARGET_UID, accessScope: validScope });
  assert.equal(success.status, 200, JSON.stringify(success.body));
  assert.equal(success.body.result?.success, true);
  const saved = await db.collection("adminAccounts").doc(TARGET_UID).get();
  assert.deepEqual(saved.data().accessScope, validScope);
  const audits = await db.collection("adminAuditLogs").where("targetUid", "==", TARGET_UID).get();
  assert.equal(audits.size, 1);

  // Provider onboarding resolves all market identifiers from GPS and the server registry.
  const providerTokens = {
    driver: await idTokenFor("gps-driver-application@emulator.test"),
    foodRider: await idTokenFor("gps-food-rider-application@emulator.test"),
    merchant: await idTokenFor("gps-merchant-application@emulator.test"),
    parcelRider: await idTokenFor("gps-parcel-rider-application@emulator.test"),
    outsideMerchant: await idTokenFor("gps-outside-merchant@emulator.test"),
    unmappedMerchant: await idTokenFor("gps-unmapped-merchant@emulator.test")
  };
  const gps = { lat: 23.5, lng: 90.5, accuracy: 24 };
  const providerCases = [
    ["driver", providerTokens.driver, { providerType: "driver", vehicleType: "bike", fullName: "GPS Driver", phone: "01700000001", ...gps }, "driverApplications", PROVIDER_UIDS.driver, "bike_ride"],
    ["food rider", providerTokens.foodRider, { providerType: "food_rider", fullName: "GPS Food Rider", phone: "01700000002", ...gps }, "foodRiderProfiles", PROVIDER_UIDS.foodRider, "food_delivery"],
    ["merchant", providerTokens.merchant, { providerType: "merchant", businessName: "GPS Restaurant", ownerName: "GPS Owner", phone: "01700000003", ...gps }, "merchantProfiles", PROVIDER_UIDS.merchant, "food"],
    ["parcel rider", providerTokens.parcelRider, { providerType: "parcel_rider", fullName: "GPS Parcel Rider", phone: "01700000004", ...gps }, "parcelRiderProfiles", PROVIDER_UIDS.parcelRider, "parcel"]
  ];
  for (const [label, token, payload, collectionName, uid, serviceKey] of providerCases) {
    const submitted = await call("submitProviderApplication", token, payload);
    assert.equal(submitted.status, 200, label + ": " + JSON.stringify(submitted.body));
    assert.equal(submitted.body.result?.countryCode, "BD");
    assert.equal(submitted.body.result?.serviceKey, serviceKey);
    assert.equal(submitted.body.result?.serviceAreaId, "dhaka-core");
    const savedProfile = (await db.collection(collectionName).doc(uid).get()).data();
    assert.equal(savedProfile.marketMetadataSource, "server_registry");
    assert.equal(savedProfile.marketMetadataVersion, 1);
    assert.equal(savedProfile.countryCode, "BD");
    assert.equal(savedProfile.serviceAreaId, "dhaka-core");
    assert.equal("lat" in savedProfile, false);
    assert.equal("lng" in savedProfile, false);
  }
  // Legacy approved Drivers are re-scoped from live GPS when they first go online.
  await db.collection("driverApplications").doc(RIDE_DRIVER_UID).set({
    uid: RIDE_DRIVER_UID, role: "driver", status: "approved",
    vehicleType: "bike", fullName: "Legacy GPS Driver"
  });
  const refreshedPresence = await call("updateDriverPresence", rideDriverToken, {
    online: true, lat: 23.5, lng: 90.5, accuracy: 18
  });
  assert.equal(refreshedPresence.status, 200, JSON.stringify(refreshedPresence.body));
  assert.equal(refreshedPresence.body.result?.serviceAreaId, "dhaka-core");
  const refreshedDriverProfile = (await db.collection("driverApplications").doc(RIDE_DRIVER_UID).get()).data();
  assert.equal(refreshedDriverProfile.marketMetadataSource, "server_registry");
  assert.equal(refreshedDriverProfile.serviceAreaId, "dhaka-core");
  const refreshedPresenceDoc = (await db.collection("driverPresence").doc(RIDE_DRIVER_UID).get()).data();
  assert.equal(refreshedPresenceDoc.marketMetadataSource, "server_registry");

  // Legacy Food Rider, Merchant and Parcel Rider profiles can self-revalidate from GPS.
  for (const [label, token, collectionName, uid] of [
    ["food rider", providerTokens.foodRider, "foodRiderProfiles", PROVIDER_UIDS.foodRider],
    ["merchant", providerTokens.merchant, "merchantProfiles", PROVIDER_UIDS.merchant],
    ["parcel rider", providerTokens.parcelRider, "parcelRiderProfiles", PROVIDER_UIDS.parcelRider]
  ]) {
    await db.collection(collectionName).doc(uid).update({
      countryCode: FieldValue.delete(), serviceKey: FieldValue.delete(),
      serviceAreaId: FieldValue.delete(), currencyCode: FieldValue.delete(),
      marketMetadataVersion: FieldValue.delete(), marketMetadataSource: FieldValue.delete(),
      marketMetadataResolvedAt: FieldValue.delete()
    });
    const revalidated = await call("revalidateProviderMarket", token, {
      lat: 23.5, lng: 90.5, accuracy: 22, providerType: "customer", countryCode: "US"
    });
    assert.equal(revalidated.status, 200, label + ": " + JSON.stringify(revalidated.body));
    assert.equal(revalidated.body.result?.serviceAreaId, "dhaka-core");
    const saved = (await db.collection(collectionName).doc(uid).get()).data();
    assert.equal(saved.marketMetadataSource, "server_registry");
    assert.equal(saved.countryCode, "BD");
    assert.equal(saved.serviceAreaId, "dhaka-core");
    assert.equal("lat" in saved, false);
    assert.equal("lng" in saved, false);
  }
  const invalidRevalidation = await call("revalidateProviderMarket", providerTokens.foodRider, {
    lat: 0, lng: 0, accuracy: 20
  });
  assert.equal(invalidRevalidation.status, 400, JSON.stringify(invalidRevalidation.body));

  const outsideMarket = await call("submitProviderApplication", providerTokens.outsideMerchant, {
    providerType: "merchant", businessName: "Chattogram Restaurant", ownerName: "Chattogram Owner",
    phone: "01700000005", lat: 22.3, lng: 91.8, accuracy: 20
  });
  assert.equal(outsideMarket.status, 200, JSON.stringify(outsideMarket.body));
  assert.equal(outsideMarket.body.result?.serviceAreaId, "chattogram-core");
  const outsideAreaReview = await call("reviewProviderApplication", await idTokenFor("food-admin@emulator.test"), {
    providerType: "merchant", uid: PROVIDER_UIDS.outsideMerchant, status: "approved"
  });
  assert.equal(outsideAreaReview.status, 403, JSON.stringify(outsideAreaReview.body));
  assert.equal((await db.collection("merchantProfiles").doc(PROVIDER_UIDS.outsideMerchant).get()).data().status, "pending");

  const unmappedMarket = await call("submitProviderApplication", providerTokens.unmappedMerchant, {
    providerType: "merchant", businessName: "Unmapped Restaurant", ownerName: "Unmapped Owner",
    phone: "01700000006", lat: 0, lng: 0, accuracy: 20
  });
  assert.equal(unmappedMarket.status, 400, JSON.stringify(unmappedMarket.body));
  assert.equal(unmappedMarket.body.error?.status, "FAILED_PRECONDITION");
  assert.equal((await db.collection("merchantProfiles").doc(PROVIDER_UIDS.unmappedMerchant).get()).exists, false);

  // Food Admin can review only a Merchant in its assigned area; another service role cannot review Driver.
  const merchantReview = await call("reviewProviderApplication", otherToken, {
    providerType: "merchant", uid: PROVIDER_UIDS.merchant, status: "approved"
  });
  assert.equal(merchantReview.status, 403);
  const scopedMerchantReview = await call("reviewProviderApplication", await idTokenFor("food-admin@emulator.test"), {
    providerType: "merchant", uid: PROVIDER_UIDS.merchant, status: "approved"
  });
  assert.equal(scopedMerchantReview.status, 200, JSON.stringify(scopedMerchantReview.body));
  assert.equal((await db.collection("merchantProfiles").doc(PROVIDER_UIDS.merchant).get()).data().status, "approved");
  const wrongRoleReview = await call("reviewProviderApplication", await idTokenFor("food-admin@emulator.test"), {
    providerType: "driver", uid: PROVIDER_UIDS.driver, status: "approved"
  });
  assert.equal(wrongRoleReview.status, 403, JSON.stringify(wrongRoleReview.body));
  const superDriverReview = await call("reviewProviderApplication", superToken, {
    providerType: "driver", uid: PROVIDER_UIDS.driver, status: "approved"
  });
  assert.equal(superDriverReview.status, 200, JSON.stringify(superDriverReview.body));

  const badUid = await call("setServiceAdminAccessScope", superToken, { uid: " bad/path ", accessScope: validScope });
  assert.equal(badUid.status, 400);
  assert.equal(badUid.body.error?.status, "INVALID_ARGUMENT");

  const crossRole = await call("setServiceAdminAccessScope", superToken, {
    uid: TARGET_UID, accessScope: { countryCodes: ["BD"], serviceKeys: ["parcel"], serviceAreas: { BD: ["dhaka-core"] } }
  });
  assert.equal(crossRole.status, 400);
  assert.equal(crossRole.body.error?.status, "INVALID_ARGUMENT");

  const nonSuperAdmin = await call("setServiceAdminAccessScope", otherToken, { uid: TARGET_UID, accessScope: validScope });
  assert.equal(nonSuperAdmin.status, 403);
  assert.equal(nonSuperAdmin.body.error?.status, "PERMISSION_DENIED");

  await db.collection("adminAccounts").doc(TARGET_UID).update({ status: "disabled" });
  const disabled = await call("setServiceAdminAccessScope", superToken, { uid: TARGET_UID, accessScope: validScope });
  assert.equal(disabled.status, 400);
  assert.equal(disabled.body.error?.status, "FAILED_PRECONDITION");

  await db.collection("adminAccounts").doc(TARGET_UID).update({ status: "active" });
  const badArea = await call("setServiceAdminAccessScope", superToken, {
    uid: TARGET_UID, accessScope: { countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: { BD: ["not-registered"] } }
  });
  assert.equal(badArea.status, 400);
  assert.equal(badArea.body.error?.status, "FAILED_PRECONDITION");


  // Exercise the scoped Support ticket create/reply callables against real emulators.
  await db.collection("adminAccounts").doc(TARGET_UID).update({ role: "support" });
  const supportScope = { countryCodes: ["BD"], serviceKeys: ["bike_ride"], serviceAreas: { BD: ["dhaka-core"] } };
  const supportScopeResult = await call("setServiceAdminAccessScope", superToken, { uid: TARGET_UID, accessScope: supportScope });
  assert.equal(supportScopeResult.status, 200, JSON.stringify(supportScopeResult.body));
  await db.collection("adminAccounts").doc(OTHER_UID).set({
    uid: OTHER_UID, role: "support", status: "active",
    accessScope: { countryCodes: ["BD"], serviceKeys: ["bike_ride"], serviceAreas: { BD: ["outside-area"] } }
  });
  await db.collection("rideBookings").doc("support-order-1").set({
    passengerId: CUSTOMER_UID, serviceKey: "bike_ride",
    countryCode: "BD", serviceAreaId: "dhaka-core",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry",
    marketMetadataResolvedAt: FieldValue.serverTimestamp()
  });
  const createdTicket = await call("createSupportTicket", customerToken, {
    orderCollection: "rideBookings", orderId: "support-order-1", body: "Please help me"
  });
  assert.equal(createdTicket.status, 200, JSON.stringify(createdTicket.body));
  const ticketId = createdTicket.body.result?.ticketId;
  assert.ok(ticketId);
  const deniedReply = await call("sendSupportTicketMessage", otherToken, { ticketId, body: "Out of scope reply" });
  assert.equal(deniedReply.status, 403);
  assert.equal(deniedReply.body.error?.status, "PERMISSION_DENIED");

  // Matching market scope alone is insufficient: only the Support role may reply.
  await db.collection("adminAccounts").doc(OTHER_UID).set({
    uid: OTHER_UID, role: "ride", status: "active",
    accessScope: supportScope
  });
  const wrongRoleReply = await call("sendSupportTicketMessage", otherToken, {
    ticketId, body: "Wrong role despite matching scope"
  });
  assert.equal(wrongRoleReply.status, 403);
  assert.equal(wrongRoleReply.body.error?.status, "PERMISSION_DENIED");
  await db.collection("adminAccounts").doc(OTHER_UID).set({
    uid: OTHER_UID, role: "support", status: "active",
    accessScope: { countryCodes: ["BD"], serviceKeys: ["bike_ride"], serviceAreas: { BD: ["outside-area"] } }
  });
  const customerReply = await call("sendSupportTicketMessage", customerToken, { ticketId, body: "More details" });
  assert.equal(customerReply.status, 200, JSON.stringify(customerReply.body));
  assert.equal(customerReply.body.result?.senderRole, "customer");
  const supportReply = await call("sendSupportTicketMessage", superToken, { ticketId, body: "We are checking" });
  assert.equal(supportReply.status, 200, JSON.stringify(supportReply.body));
  assert.equal(supportReply.body.result?.senderRole, "super_admin");
  const scopedSupportToken = await idTokenFor("food-admin@emulator.test");
  const scopedSupportReply = await call("sendSupportTicketMessage", scopedSupportToken, { ticketId, body: "We are checking too" });
  assert.equal(scopedSupportReply.status, 200, JSON.stringify(scopedSupportReply.body));
  assert.equal(scopedSupportReply.body.result?.senderRole, "support");
  const ticketMessages = await db.collection("supportTickets").doc(ticketId).collection("messages").get();
  assert.equal(ticketMessages.size, 4);
  const supportAudits = await db.collection("adminAuditLogs").where("action", "==", "support_ticket_reply").where("targetId", "==", ticketId).get();
  assert.equal(supportAudits.size, 2);

  // A different customer cannot open a ticket on another customer's order or reply to it.
  const outsiderCreate = await call("createSupportTicket", outsiderToken, {
    orderCollection: "rideBookings", orderId: "support-order-1", body: "This is not my order"
  });
  assert.equal(outsiderCreate.status, 403);
  assert.equal(outsiderCreate.body.error?.status, "PERMISSION_DENIED");
  const outsiderReply = await call("sendSupportTicketMessage", outsiderToken, {
    ticketId, body: "I am not the ticket owner"
  });
  assert.equal(outsiderReply.status, 403);
  assert.equal(outsiderReply.body.error?.status, "PERMISSION_DENIED");

  // A disabled Support Admin loses access immediately.
  await db.collection("adminAccounts").doc(TARGET_UID).update({ status: "disabled" });
  const disabledSupportReply = await call("sendSupportTicketMessage", scopedSupportToken, {
    ticketId, body: "Disabled account attempt"
  });
  assert.equal(disabledSupportReply.status, 403);
  assert.equal(disabledSupportReply.body.error?.status, "PERMISSION_DENIED");
  await db.collection("adminAccounts").doc(TARGET_UID).update({ status: "active" });

  // Closed tickets cannot receive new messages from any role.
  await db.collection("supportTickets").doc(ticketId).update({ status: "closed" });
  const closedReply = await call("sendSupportTicketMessage", superToken, {
    ticketId, body: "Reply after close"
  });
  assert.equal(closedReply.body.error?.status, "FAILED_PRECONDITION");


  // Exercise the v1 -> v2 registry migration, exact backup, idempotency and role gate.
  const plannedCountry = (label) => ({
    countryCode: "BD",
    status: "planned",
    currencyCode: "BDT",
    defaultLanguage: "bn",
    supportedLanguages: ["bn"],
    timeZone: "Asia/Dhaka",
    launchGates: {
      phoneVerification: false, payments: false, providerOnboarding: false,
      compliance: false, support: false, localization: false
    },
    phone: { countryCallingCode: "+880", otpProviderConfigRef: null },
    paymentMethods: [],
    policyVersion: "draft-v1",
    serviceAreas: [{ areaId: "draft-area", status: "planned", serviceKeys: [], label }],
    services: {}
  });
  const legacyRegistry = {
    legacyNote: "preserve-this-exact-v1-payload",
    countries: { BD: plannedCountry("Legacy draft area") }
  };
  await db.collection("platformConfig").doc("countryServiceRegistry").set(legacyRegistry);

  const dryRun = await call("dryRunCountryServiceRegistryMigration", superToken, {});
  assert.equal(dryRun.status, 200, JSON.stringify(dryRun.body));
  assert.equal(dryRun.body.result?.migrationRequired, true);
  assert.equal(dryRun.body.result?.writePerformed, false);
  assert.equal(dryRun.body.result?.activationPerformed, false);

  const deniedDryRun = await call("dryRunCountryServiceRegistryMigration", otherToken, {});
  assert.equal(deniedDryRun.status, 403);
  assert.equal(deniedDryRun.body.error?.status, "PERMISSION_DENIED");
  const deniedMigration = await call("migrateCountryServiceRegistryToV2", otherToken, {});
  assert.equal(deniedMigration.status, 403);
  assert.equal(deniedMigration.body.error?.status, "PERMISSION_DENIED");

  const migrated = await call("migrateCountryServiceRegistryToV2", superToken, {});
  assert.equal(migrated.status, 200, JSON.stringify(migrated.body));
  assert.equal(migrated.body.result?.migrated, true);
  assert.equal(migrated.body.result?.writePerformed, true);
  assert.equal(migrated.body.result?.activationPerformed, false);
  const migratedRoot = await db.collection("platformConfig").doc("countryServiceRegistry").get();
  assert.equal(migratedRoot.data().schemaVersion, 2);
  assert.deepEqual(migratedRoot.data().countryCodes, ["BD"]);
  const migratedShard = await db.collection("platformConfig").doc("countryServiceRegistryCountries")
    .collection("items").doc("BD").get();
  assert.equal(migratedShard.exists, true);
  assert.equal(migratedShard.data().country.serviceAreas[0].label, "Legacy draft area");

  const backups = await db.collection("platformConfig").doc("countryServiceRegistryBackups")
    .collection("items").get();
  // Migration preserves both the exact legacy v1 document and a
  // checksum-verifiable snapshot of the complete pre-migration registry.
  assert.equal(backups.size, 2);
  assert.ok(backups.docs.some((doc) => doc.data().legacyNote === legacyRegistry.legacyNote));
  assert.ok(backups.docs.some((doc) => doc.data().backupType === "country_service_registry_snapshot"));
  const migrationAudits = await db.collection("adminAuditLogs")
    .where("action", "==", "country_service_registry_migrated_v2").get();
  assert.equal(migrationAudits.size, 1);

  const idempotent = await call("migrateCountryServiceRegistryToV2", superToken, {});
  assert.equal(idempotent.status, 200, JSON.stringify(idempotent.body));
  assert.equal(idempotent.body.result?.migrated, false);
  assert.equal(idempotent.body.result?.alreadyV2, true);
  assert.equal(idempotent.body.result?.writePerformed, false);
  const backupsAfterRetry = await db.collection("platformConfig").doc("countryServiceRegistryBackups")
    .collection("items").get();
  assert.equal(backupsAfterRetry.size, 2);
  const migrationAuditsAfterRetry = await db.collection("adminAuditLogs")
    .where("action", "==", "country_service_registry_migrated_v2").get();
  assert.equal(migrationAuditsAfterRetry.size, 1);

  // Two concurrent registry saves must both commit their own audit record,
  // while the root pointer and final shard remain a consistent v2 snapshot.
  const [saveA, saveB] = await Promise.all([
    call("saveCountryServiceRegistry", superToken, { countries: { BD: plannedCountry("Concurrent save A") } }),
    call("saveCountryServiceRegistry", superToken, { countries: { BD: plannedCountry("Concurrent save B") } })
  ]);
  assert.equal(saveA.status, 200, JSON.stringify(saveA.body));
  assert.equal(saveB.status, 200, JSON.stringify(saveB.body));
  const concurrentRoot = await db.collection("platformConfig").doc("countryServiceRegistry").get();
  assert.equal(concurrentRoot.data().schemaVersion, 2);
  assert.deepEqual(concurrentRoot.data().countryCodes, ["BD"]);
  const concurrentShard = await db.collection("platformConfig").doc("countryServiceRegistryCountries")
    .collection("items").doc("BD").get();
  assert.ok(["Concurrent save A", "Concurrent save B"].includes(concurrentShard.data().country.serviceAreas[0].label));
  const saveAudits = await db.collection("adminAuditLogs")
    .where("action", "==", "country_service_registry_saved_v2").get();
  assert.equal(saveAudits.size, 2);

  // Oversized shards must fail before any root/shard/audit write is committed.
  const rootBeforeOversized = await db.collection("platformConfig").doc("countryServiceRegistry").get();
  const shardBeforeOversized = await db.collection("platformConfig").doc("countryServiceRegistryCountries")
    .collection("items").doc("BD").get();
  const oversizedCountry = plannedCountry("Oversized draft");
  oversizedCountry.serviceAreas = [{
    areaId: "huge-draft",
    status: "planned",
    serviceKeys: [],
    // Non-active draft boundary is retained as draft data, but shard-size
    // preflight must reject the payload before the transaction writes.
    boundaryPolygon: [Array(12000).fill("x".repeat(64))]
  }];
  const oversizedSave = await call("saveCountryServiceRegistry", superToken, {
    countries: { BD: oversizedCountry }
  });
  assert.equal(oversizedSave.status, 400);
  assert.equal(oversizedSave.body.error?.status, "INVALID_ARGUMENT");
  const rootAfterOversized = await db.collection("platformConfig").doc("countryServiceRegistry").get();
  const shardAfterOversized = await db.collection("platformConfig").doc("countryServiceRegistryCountries")
    .collection("items").doc("BD").get();
  assert.deepEqual(rootAfterOversized.data(), rootBeforeOversized.data());
  assert.deepEqual(shardAfterOversized.data(), shardBeforeOversized.data());
  const saveAuditsAfterOversized = await db.collection("adminAuditLogs")
    .where("action", "==", "country_service_registry_saved_v2").get();
  assert.equal(saveAuditsAfterOversized.size, 2);

  // Passenger deposit approval is Super Admin-only and atomically credits
  // the wallet, records an immutable ledger entry, and writes an audit event.
  await db.collection("passengerWallets").doc(CUSTOMER_UID).set({ balance: 50 });
  await db.collection("depositRequests").doc("deposit-review-1").set({
    passengerId: CUSTOMER_UID, amount: 100, method: "bKash",
    transactionId: "EMULATOR-DEP-123", status: "pending",
    createdAt: FieldValue.serverTimestamp()
  });
  const deniedDepositReview = await call("reviewPassengerDeposit", otherToken, {
    requestId: "deposit-review-1", status: "approved"
  });
  assert.equal(deniedDepositReview.status, 403);
  assert.equal(deniedDepositReview.body.error?.status, "PERMISSION_DENIED");
  const approvedDeposit = await call("reviewPassengerDeposit", superToken, {
    requestId: "deposit-review-1", status: "approved"
  });
  assert.equal(approvedDeposit.status, 200, JSON.stringify(approvedDeposit.body));
  assert.equal(approvedDeposit.body.result?.balance, 150);
  const approvedWallet = await db.collection("passengerWallets").doc(CUSTOMER_UID).get();
  assert.equal(approvedWallet.data().balance, 150);
  const depositLedger = await db.collection("walletTransactions").doc("deposit-review-1").get();
  assert.equal(depositLedger.exists, true);
  assert.equal(depositLedger.data().amount, 100);
  assert.equal(depositLedger.data().depositRequestId, "deposit-review-1");
  const depositAudits = await db.collection("adminAuditLogs")
    .where("action", "==", "passenger_deposit_reviewed")
    .where("targetId", "==", "deposit-review-1").get();
  assert.equal(depositAudits.size, 1);
  const duplicateDepositReview = await call("reviewPassengerDeposit", superToken, {
    requestId: "deposit-review-1", status: "approved"
  });
  assert.equal(duplicateDepositReview.status, 400);
  assert.equal(duplicateDepositReview.body.error?.status, "FAILED_PRECONDITION");
  const unchangedWallet = await db.collection("passengerWallets").doc(CUSTOMER_UID).get();
  assert.equal(unchangedWallet.data().balance, 150);

  await db.collection("depositRequests").doc("deposit-review-reject").set({
    passengerId: CUSTOMER_UID, amount: 200, method: "Nagad",
    transactionId: "EMULATOR-DEP-456", status: "pending",
    createdAt: FieldValue.serverTimestamp()
  });
  const rejectedDeposit = await call("reviewPassengerDeposit", superToken, {
    requestId: "deposit-review-reject", status: "rejected"
  });
  assert.equal(rejectedDeposit.status, 200, JSON.stringify(rejectedDeposit.body));
  assert.equal((await db.collection("passengerWallets").doc(CUSTOMER_UID).get()).data().balance, 150);
  assert.equal((await db.collection("walletTransactions").doc("deposit-review-reject").get()).exists, false);
  const rejectedDepositDoc = await db.collection("depositRequests").doc("deposit-review-reject").get();
  assert.equal(rejectedDepositDoc.data().status, "rejected");

  // Driver Payment recording is Super Admin-only, due-limited and idempotent.
  const paymentDriverId = "driver-payment-emulator";
  await db.collection("driverApplications").doc(paymentDriverId).set({
    fullName: "Emulator Driver", status: "approved", vehicleType: "bike"
  });
  await db.collection("rideBookings").doc("completed-payment-ride").set({
    driverId: paymentDriverId, status: "completed", vehicleType: "bike",
    actualFare: 100, driverEarnings: 97.5
  });
  const paymentInput = {
    driverId: paymentDriverId, amount: 50, method: "bKash",
    reference: "EMULATOR-PAY-001", idempotencyKey: "aabbccddeeff00112233445566778899"
  };
  const deniedDriverPayment = await call("recordDriverPayment", otherToken, paymentInput);
  assert.equal(deniedDriverPayment.status, 403);
  assert.equal(deniedDriverPayment.body.error?.status, "PERMISSION_DENIED");
  const recordedDriverPayment = await call("recordDriverPayment", superToken, paymentInput);
  assert.equal(recordedDriverPayment.status, 200, JSON.stringify(recordedDriverPayment.body));
  assert.equal(recordedDriverPayment.body.result?.remainingDue, 47.5);
  const driverPaymentDoc = await db.collection("driverPayments").doc("admin_" + paymentInput.idempotencyKey).get();
  assert.equal(driverPaymentDoc.exists, true);
  assert.equal(driverPaymentDoc.data().recordedBy, SUPER_ADMIN_UID);
  const driverPaymentAudits = await db.collection("adminAuditLogs")
    .where("action", "==", "driver_payment_recorded")
    .where("targetId", "==", driverPaymentDoc.id).get();
  assert.equal(driverPaymentAudits.size, 1);
  const duplicateDriverPayment = await call("recordDriverPayment", superToken, paymentInput);
  assert.equal(duplicateDriverPayment.status, 409);
  assert.equal(duplicateDriverPayment.body.error?.status, "ALREADY_EXISTS");
  const reusedReference = await call("recordDriverPayment", superToken, {
    ...paymentInput, idempotencyKey: "bbccddeeff00112233445566778899aa"
  });
  assert.equal(reusedReference.status, 409);
  assert.equal(reusedReference.body.error?.status, "ALREADY_EXISTS");
  const overpaidDriverPayment = await call("recordDriverPayment", superToken, {
    ...paymentInput, amount: 47.51, reference: "EMULATOR-PAY-002",
    idempotencyKey: "ccddeeff00112233445566778899aabb"
  });
  assert.equal(overpaidDriverPayment.status, 400);
  assert.equal(overpaidDriverPayment.body.error?.status, "FAILED_PRECONDITION");
  assert.equal((await db.collection("driverPayments").where("driverId", "==", paymentDriverId).get()).size, 1);

  // Driver withdrawal requests must use the saved payout destination and are idempotent.
  const withdrawalRequestDriverId = "driver-withdrawal-request-emulator";
  await resetAuthUser(withdrawalRequestDriverId, "withdrawal-driver@emulator.test");
  const withdrawalDriverToken = await idTokenFor("withdrawal-driver@emulator.test");
  await db.collection("driverApplications").doc(withdrawalRequestDriverId).set({
    fullName: "Withdrawal Request Driver", status: "approved", vehicleType: "bike"
  });
  await db.collection("driverWallets").doc(withdrawalRequestDriverId).set({
    driverId: withdrawalRequestDriverId, balance: 500
  });
  await db.collection("driverPayoutPreferences").doc(withdrawalRequestDriverId).set({
    driverId: withdrawalRequestDriverId, preference: "instant", method: "bkash",
    accountNumber: "01711111111", status: "saved"
  });
  const withdrawalRequestInput = {
    amount: 100, method: "bkash", accountNumber: "01711111111", walletType: "driver",
    idempotencyKey: "1234567890abcdef1234567890abcdef"
  };
  const mismatchedWithdrawalDestination = await call("requestWalletWithdrawal", withdrawalDriverToken, {
    ...withdrawalRequestInput, accountNumber: "01822222222",
    idempotencyKey: "2234567890abcdef1234567890abcdef"
  });
  assert.equal(mismatchedWithdrawalDestination.status, 400);
  assert.equal(mismatchedWithdrawalDestination.body.error?.status, "FAILED_PRECONDITION");
  const createdWithdrawalRequest = await call("requestWalletWithdrawal", withdrawalDriverToken, withdrawalRequestInput);
  assert.equal(createdWithdrawalRequest.status, 200, JSON.stringify(createdWithdrawalRequest.body));
  assert.equal(createdWithdrawalRequest.body.result?.totalDebited, 100);
  const withdrawalRequestId = createdWithdrawalRequest.body.result.withdrawalRequestId;
  assert.equal((await db.collection("driverWallets").doc(withdrawalRequestDriverId).get()).data().balance, 400);
  assert.equal((await db.collection("withdrawalRequests").doc(withdrawalRequestId).get()).data().accountNumber, "01711111111");
  const withdrawalRequestLedger = await db.collection("walletTransactions")
    .doc("withdrawal_request_" + withdrawalRequestId).get();
  assert.equal(withdrawalRequestLedger.exists, true);
  const retriedWithdrawalRequest = await call("requestWalletWithdrawal", withdrawalDriverToken, withdrawalRequestInput);
  assert.equal(retriedWithdrawalRequest.status, 200, JSON.stringify(retriedWithdrawalRequest.body));
  assert.equal(retriedWithdrawalRequest.body.result?.withdrawalRequestId, withdrawalRequestId);
  assert.equal((await db.collection("driverWallets").doc(withdrawalRequestDriverId).get()).data().balance, 400);
  const reusedWithdrawalKey = await call("requestWalletWithdrawal", withdrawalDriverToken, {
    ...withdrawalRequestInput, amount: 110
  });
  assert.equal(reusedWithdrawalKey.status, 409);
  assert.equal(reusedWithdrawalKey.body.error?.status, "ALREADY_EXISTS");

  // Driver withdrawal review: only Super Admin can mark paid or reject/refund.
  const withdrawalDriverId = "driver-withdrawal-emulator";
  await db.collection("driverApplications").doc(withdrawalDriverId).set({
    fullName: "Withdrawal Driver", status: "approved", vehicleType: "bike"
  });
  await db.collection("driverWallets").doc(withdrawalDriverId).set({
    driverId: withdrawalDriverId, balance: 500, updatedAt: FieldValue.serverTimestamp()
  });
  await db.collection("withdrawalRequests").doc("withdrawal-paid-1").set({
    userId: withdrawalDriverId, walletType: "driver", amount: 100, fee: 0,
    totalDebited: 100, method: "bkash", accountNumber: "01700000001",
    status: "pending", createdAt: FieldValue.serverTimestamp()
  });
  await db.collection("withdrawalRequests").doc("withdrawal-passenger-paid-1").set({
    userId: CUSTOMER_UID, walletType: "passenger", amount: 50, fee: 5,
    totalDebited: 55, method: "bkash", accountNumber: "01700000003",
    status: "pending", createdAt: FieldValue.serverTimestamp()
  });
  const paidPassengerWithdrawal = await call("reviewDriverWithdrawal", superToken, {
    requestId: "withdrawal-passenger-paid-1", decision: "paid", payoutReference: "EXT-PAYOUT-PASSENGER"
  });
  assert.equal(paidPassengerWithdrawal.status, 200, JSON.stringify(paidPassengerWithdrawal.body));
  assert.equal(paidPassengerWithdrawal.body.result?.status, "paid");
  const paidPassengerWithdrawalDoc = await db.collection("withdrawalRequests").doc("withdrawal-passenger-paid-1").get();
  assert.equal(paidPassengerWithdrawalDoc.data().status, "paid");
  assert.equal(paidPassengerWithdrawalDoc.data().walletType, "passenger");
  assert.equal(paidPassengerWithdrawalDoc.data().payoutReference, "EXT-PAYOUT-PASSENGER");
  const passengerPayoutLockId = crypto.createHash("sha256").update("EXT-PAYOUT-PASSENGER").digest("hex");
  const passengerPayoutLock = await db.collection("withdrawalPayoutReferences").doc(passengerPayoutLockId).get();
  assert.equal(passengerPayoutLock.exists, true);
  assert.equal(passengerPayoutLock.data().withdrawalRequestId, "withdrawal-passenger-paid-1");

  const deniedWithdrawalReview = await call("reviewDriverWithdrawal", otherToken, {
    requestId: "withdrawal-paid-1", decision: "paid", payoutReference: "EXT-PAYOUT-001"
  });
  assert.equal(deniedWithdrawalReview.status, 403);
  const paidWithdrawal = await call("reviewDriverWithdrawal", superToken, {
    requestId: "withdrawal-paid-1", decision: "paid", payoutReference: "EXT-PAYOUT-001"
  });
  assert.equal(paidWithdrawal.status, 200, JSON.stringify(paidWithdrawal.body));
  assert.equal(paidWithdrawal.body.result?.status, "paid");
  assert.equal((await db.collection("driverWallets").doc(withdrawalDriverId).get()).data().balance, 500);
  const paidWithdrawalDoc = await db.collection("withdrawalRequests").doc("withdrawal-paid-1").get();
  assert.equal(paidWithdrawalDoc.data().status, "paid");
  assert.equal(paidWithdrawalDoc.data().payoutReference, "EXT-PAYOUT-001");
  const paidAudits = await db.collection("adminAuditLogs")
    .where("action", "==", "withdrawal_marked_paid")
    .where("targetId", "==", "withdrawal-paid-1").get();
  assert.equal(paidAudits.size, 1);
  await db.collection("withdrawalRequests").doc("withdrawal-duplicate-reference").set({
    userId: withdrawalDriverId, walletType: "driver", amount: 50, fee: 0,
    totalDebited: 50, method: "bkash", accountNumber: "01700000001",
    status: "pending", createdAt: FieldValue.serverTimestamp()
  });
  const reusedPayoutReference = await call("reviewDriverWithdrawal", superToken, {
    requestId: "withdrawal-duplicate-reference", decision: "paid", payoutReference: "EXT-PAYOUT-001"
  });
  assert.equal(reusedPayoutReference.status, 409);
  assert.equal(reusedPayoutReference.body.error?.status, "ALREADY_EXISTS");
  assert.equal((await db.collection("withdrawalRequests").doc("withdrawal-duplicate-reference").get()).data().status, "pending");

  // Concurrent Super Admin reviews cannot claim the same external payout reference.
  for (const requestId of ["withdrawal-race-a", "withdrawal-race-b"]) {
    await db.collection("withdrawalRequests").doc(requestId).set({
      userId: withdrawalDriverId, walletType: "driver", amount: 25, fee: 0,
      totalDebited: 25, method: "bkash", accountNumber: "01700000001",
      status: "pending", createdAt: FieldValue.serverTimestamp()
    });
  }
  const concurrentPayoutReviews = await Promise.all([
    call("reviewDriverWithdrawal", superToken, {
      requestId: "withdrawal-race-a", decision: "paid", payoutReference: "EXT-PAYOUT-RACE"
    }),
    call("reviewDriverWithdrawal", superToken, {
      requestId: "withdrawal-race-b", decision: "paid", payoutReference: "EXT-PAYOUT-RACE"
    })
  ]);
  assert.equal(concurrentPayoutReviews.filter((response) => response.status === 200).length, 1);
  assert.equal(concurrentPayoutReviews.filter((response) => response.status === 409).length, 1);
  const raceStatuses = await Promise.all(["withdrawal-race-a", "withdrawal-race-b"].map(async (requestId) =>
    (await db.collection("withdrawalRequests").doc(requestId).get()).data().status
  ));
  assert.equal(raceStatuses.filter((status) => status === "paid").length, 1);
  assert.equal(raceStatuses.filter((status) => status === "pending").length, 1);

  const duplicatePaidWithdrawal = await call("reviewDriverWithdrawal", superToken, {
    requestId: "withdrawal-paid-1", decision: "paid", payoutReference: "EXT-PAYOUT-002"
  });
  assert.equal(duplicatePaidWithdrawal.status, 400);
  assert.equal(duplicatePaidWithdrawal.body.error?.status, "FAILED_PRECONDITION");

  await db.collection("withdrawalRequests").doc("withdrawal-reject-1").set({
    userId: withdrawalDriverId, walletType: "driver", amount: 120, fee: 0,
    totalDebited: 120, method: "nagad", accountNumber: "01800000002",
    status: "pending", createdAt: FieldValue.serverTimestamp()
  });
  await db.collection("driverWallets").doc(withdrawalDriverId).update({ balance: 380 });
  const rejectedWithdrawal = await call("reviewDriverWithdrawal", superToken, {
    requestId: "withdrawal-reject-1", decision: "rejected", reason: "Provider unavailable"
  });
  assert.equal(rejectedWithdrawal.status, 200, JSON.stringify(rejectedWithdrawal.body));
  assert.equal(rejectedWithdrawal.body.result?.refunded, 120);
  assert.equal((await db.collection("driverWallets").doc(withdrawalDriverId).get()).data().balance, 500);
  assert.equal((await db.collection("withdrawalRequests").doc("withdrawal-reject-1").get()).data().status, "rejected");
  const refundLedger = await db.collection("walletTransactions").doc("withdrawal_refund_withdrawal-reject-1").get();
  assert.equal(refundLedger.exists, true);
  assert.equal(refundLedger.data().amount, 120);
  const rejectedAudits = await db.collection("adminAuditLogs")
    .where("action", "==", "withdrawal_rejected_refunded")
    .where("targetId", "==", "withdrawal-reject-1").get();
  assert.equal(rejectedAudits.size, 1);
  const duplicateRejectedWithdrawal = await call("reviewDriverWithdrawal", superToken, {
    requestId: "withdrawal-reject-1", decision: "rejected"
  });
  assert.equal(duplicateRejectedWithdrawal.status, 400);
  assert.equal(duplicateRejectedWithdrawal.body.error?.status, "FAILED_PRECONDITION");

  // Backup-restore recovery drill: restore the exact pre-migration v1 payload
  // from the immutable backup in one emulator transaction. This is test-only
  // recovery validation; no public restore callable or production write is made.
  const backupCollection = db.collection("platformConfig").doc("countryServiceRegistryBackups")
    .collection("items");
  const backupSnapshot = await backupCollection.get();
  const legacyBackupDoc = backupSnapshot.docs.find((doc) =>
    doc.data().legacyNote === legacyRegistry.legacyNote);
  assert.ok(legacyBackupDoc, "expected exact legacy v1 backup to remain available");
  const backupRef = legacyBackupDoc.ref;
  const currentRootRef = db.collection("platformConfig").doc("countryServiceRegistry");
  const currentShardRef = db.collection("platformConfig").doc("countryServiceRegistryCountries")
    .collection("items").doc("BD");
  const restoreAuditRef = db.collection("adminAuditLogs").doc();
  await db.runTransaction(async (tx) => {
    const [backupSnap, rootSnap, shardSnap] = await Promise.all([
      tx.get(backupRef), tx.get(currentRootRef), tx.get(currentShardRef)
    ]);
    assert.equal(backupSnap.exists, true);
    assert.equal(rootSnap.data().schemaVersion, 2);
    assert.equal(shardSnap.exists, true);
    tx.set(currentRootRef, backupSnap.data());
    tx.delete(currentShardRef);
    tx.create(restoreAuditRef, {
      actorUid: SUPER_ADMIN_UID,
      action: "country_service_registry_backup_restore_drill",
      sourceBackupPath: backupRef.path,
      createdAt: FieldValue.serverTimestamp()
    });
  });
  const restoredRoot = await currentRootRef.get();
  assert.deepEqual(restoredRoot.data(), legacyRegistry);
  assert.equal((await currentShardRef.get()).exists, false);
  const restoreAudit = await restoreAuditRef.get();
  assert.equal(restoreAudit.exists, true);
  assert.equal(restoreAudit.data().action, "country_service_registry_backup_restore_drill");

  // Exercise the public Super Admin restore callables: role gate, confirmation,
  // checksum, missing/corrupt backup rejection, audit, and rollback snapshot.
  const snapshotBackups = await backupCollection.where("backupType", "==", "country_service_registry_snapshot").get();
  const legacySnapshot = snapshotBackups.docs.find((doc) => doc.data().registrySchemaVersion === 1);
  assert.ok(legacySnapshot, "expected migration to create a v1 registry snapshot");
  const restoreBackupId = legacySnapshot.id;
  const restoreBackupRoot = legacySnapshot.data();
  const restorePreviewDenied = await call("previewCountryServiceRegistryRestore", otherToken, { backupId: restoreBackupId });
  assert.equal(restorePreviewDenied.status, 403);
  assert.equal(restorePreviewDenied.body.error?.status, "PERMISSION_DENIED");
  const restorePreview = await call("previewCountryServiceRegistryRestore", superToken, { backupId: restoreBackupId });
  assert.equal(restorePreview.status, 200, JSON.stringify(restorePreview.body));
  assert.equal(restorePreview.body.result?.writePerformed, false);
  assert.equal(restorePreview.body.result?.activationPerformed, false);
  assert.deepEqual(restorePreview.body.result?.countryCodes, ["BD"]);

  const restoreDenied = await call("restoreCountryServiceRegistry", otherToken, {
    backupId: restoreBackupId, checksum: restoreBackupRoot.checksum,
    confirmation: "RESTORE " + restoreBackupId
  });
  assert.equal(restoreDenied.status, 403);
  assert.equal(restoreDenied.body.error?.status, "PERMISSION_DENIED");

  const badConfirmation = await call("restoreCountryServiceRegistry", superToken, {
    backupId: restoreBackupId, checksum: restoreBackupRoot.checksum,
    confirmation: "RESTORE WRONG-ID"
  });
  assert.equal(badConfirmation.status, 400);
  assert.equal(badConfirmation.body.error?.status, "INVALID_ARGUMENT");

  const badChecksum = await call("restoreCountryServiceRegistry", superToken, {
    backupId: restoreBackupId, checksum: "0".repeat(64),
    confirmation: "RESTORE " + restoreBackupId
  });
  assert.equal(badChecksum.status, 400);
  assert.equal(badChecksum.body.error?.status, "FAILED_PRECONDITION");

  const missingRestoreBackup = await call("restoreCountryServiceRegistry", superToken, {
    backupId: "missing-restore-backup", checksum: "0".repeat(64),
    confirmation: "RESTORE missing-restore-backup"
  });
  assert.equal(missingRestoreBackup.status, 400);
  assert.equal(missingRestoreBackup.body.error?.status, "FAILED_PRECONDITION");

  const restoreShardRef = backupCollection.doc(restoreBackupId).collection("countries").doc("BD");
  const restoreShardSnapshot = await restoreShardRef.get();
  assert.equal(restoreShardSnapshot.exists, true);
  await restoreShardRef.update({ country: { ...restoreShardSnapshot.data().country, status: "tampered" } });
  const corruptRestoreBackup = await call("restoreCountryServiceRegistry", superToken, {
    backupId: restoreBackupId, checksum: restoreBackupRoot.checksum,
    confirmation: "RESTORE " + restoreBackupId
  });
  assert.equal(corruptRestoreBackup.status, 400);
  assert.equal(corruptRestoreBackup.body.error?.status, "FAILED_PRECONDITION");
  await restoreShardRef.set(restoreShardSnapshot.data());

  const restoreResult = await call("restoreCountryServiceRegistry", superToken, {
    backupId: restoreBackupId, checksum: restoreBackupRoot.checksum,
    confirmation: "RESTORE " + restoreBackupId
  });
  assert.equal(restoreResult.status, 200, JSON.stringify(restoreResult.body));
  assert.equal(restoreResult.body.result?.writePerformed, true);
  assert.equal(restoreResult.body.result?.activationPerformed, false);
  assert.equal(restoreResult.body.result?.restoredFromBackupId, restoreBackupId);
  assert.ok(restoreResult.body.result?.rollbackBackupId);
  const restoredByCallable = await currentRootRef.get();
  assert.equal(restoredByCallable.data().schemaVersion, 2);
  const restoredCountryShard = await currentShardRef.get();
  assert.equal(restoredCountryShard.exists, true);
  assert.equal(restoredCountryShard.data().country.serviceAreas[0].label, "Legacy draft area");
  assert.equal(restoredCountryShard.data().country.serviceAreas[0].status, "planned");
  const restoreAuditQuery = await db.collection("adminAuditLogs")
    .where("action", "==", "country_service_registry_restored_from_backup").get();
  assert.equal(restoreAuditQuery.size, 1);
  assert.equal(restoreAuditQuery.docs[0].data().actorUid, SUPER_ADMIN_UID);
  const rollbackSnapshot = await backupCollection.doc(restoreResult.body.result.rollbackBackupId).get();
  assert.equal(rollbackSnapshot.exists, true);
  assert.equal(rollbackSnapshot.data().backupType, "country_service_registry_snapshot");

  // Wallet withdrawal review: exercise Passenger and Driver paid/rejected paths
  // through the callable emulator, including fee validation, refund ledger and replay guards.
  const withdrawalSeed = async ({ id, userId, walletType, amount, fee, balance }) => {
    const totalDebited = Number((amount + fee).toFixed(2));
    const walletCollection = walletType === "driver" ? "driverWallets" : "passengerWallets";
    await db.collection(walletCollection).doc(userId).set({ balance });
    await db.collection("withdrawalRequests").doc(id).set({
      userId, walletType, amount, fee, totalDebited,
      method: "bkash", accountNumber: "01712345678",
      status: "pending", createdAt: FieldValue.serverTimestamp()
    });
    return { totalDebited, walletCollection };
  };
  const passengerPaid = await withdrawalSeed({
    id: "emulator-passenger-paid", userId: "withdraw-passenger-paid",
    walletType: "passenger", amount: 100, fee: 5, balance: 20
  });
  const passengerPaidResult = await call("reviewDriverWithdrawal", superToken, {
    requestId: "emulator-passenger-paid", decision: "paid", payoutReference: "BW-EMU-PASS-PAID-001"
  });
  assert.equal(passengerPaidResult.status, 200, JSON.stringify(passengerPaidResult.body));
  assert.equal(passengerPaidResult.body.result?.status, "paid");
  const passengerPaidDoc = await db.collection("withdrawalRequests").doc("emulator-passenger-paid").get();
  assert.equal(passengerPaidDoc.data().walletType, "passenger");
  assert.equal(passengerPaidDoc.data().payoutReference, "BW-EMU-PASS-PAID-001");

  const passengerRejected = await withdrawalSeed({
    id: "emulator-passenger-rejected", userId: "withdraw-passenger-rejected",
    walletType: "passenger", amount: 100, fee: 5, balance: 10
  });
  const passengerRejectedResult = await call("reviewDriverWithdrawal", superToken, {
    requestId: "emulator-passenger-rejected", decision: "rejected", reason: "Emulator refund test"
  });
  assert.equal(passengerRejectedResult.status, 200, JSON.stringify(passengerRejectedResult.body));
  assert.equal(passengerRejectedResult.body.result?.refunded, 105);
  assert.equal((await db.collection(passengerRejected.walletCollection).doc("withdraw-passenger-rejected").get()).data().balance, 115);
  assert.equal((await db.collection("withdrawalRequests").doc("emulator-passenger-rejected").get()).data().status, "rejected");
  const passengerRefund = await db.collection("walletTransactions").doc("withdrawal_refund_emulator-passenger-rejected").get();
  assert.equal(passengerRefund.data().passengerId, "withdraw-passenger-rejected");
  assert.equal(passengerRefund.data().amount, 105);

  await db.collection("driverApplications").doc("withdraw-driver-paid").set({ status: "approved" });
  const driverPaid = await withdrawalSeed({
    id: "emulator-driver-paid", userId: "withdraw-driver-paid",
    walletType: "driver", amount: 250, fee: 0, balance: 0
  });
  const driverPaidResult = await call("reviewDriverWithdrawal", superToken, {
    requestId: "emulator-driver-paid", decision: "paid", payoutReference: "BW-EMU-DRIVER-PAID-001"
  });
  assert.equal(driverPaidResult.status, 200, JSON.stringify(driverPaidResult.body));
  assert.equal(driverPaidResult.body.result?.status, "paid");

  await db.collection("driverApplications").doc("withdraw-driver-rejected").set({ status: "approved" });
  const driverRejected = await withdrawalSeed({
    id: "emulator-driver-rejected", userId: "withdraw-driver-rejected",
    walletType: "driver", amount: 250, fee: 0, balance: 15
  });
  const driverRejectedResult = await call("reviewDriverWithdrawal", superToken, {
    requestId: "emulator-driver-rejected", decision: "rejected", reason: "Driver refund emulator test"
  });
  assert.equal(driverRejectedResult.status, 200, JSON.stringify(driverRejectedResult.body));
  assert.equal(driverRejectedResult.body.result?.refunded, 250);
  assert.equal((await db.collection(driverRejected.walletCollection).doc("withdraw-driver-rejected").get()).data().balance, 265);
  const driverRefund = await db.collection("walletTransactions").doc("withdrawal_refund_emulator-driver-rejected").get();
  assert.equal(driverRefund.data().driverId, "withdraw-driver-rejected");
  assert.equal(driverRefund.data().amount, 250);

  const invalidPayoutReference = await call("reviewDriverWithdrawal", superToken, {
    requestId: "emulator-passenger-paid", decision: "paid", payoutReference: "x"
  });
  assert.equal(invalidPayoutReference.status, 400);
  assert.equal(invalidPayoutReference.body.error?.status, "INVALID_ARGUMENT");

  const duplicateReferenceSeed = await withdrawalSeed({
    id: "emulator-passenger-duplicate-ref", userId: "withdraw-passenger-duplicate",
    walletType: "passenger", amount: 50, fee: 5, balance: 0
  });
  const duplicateReference = await call("reviewDriverWithdrawal", superToken, {
    requestId: "emulator-passenger-duplicate-ref", decision: "paid",
    payoutReference: "BW-EMU-PASS-PAID-001"
  });
  assert.equal(duplicateReference.status, 409);
  assert.equal(duplicateReference.body.error?.status, "ALREADY_EXISTS");

  const replayedReview = await call("reviewDriverWithdrawal", superToken, {
    requestId: "emulator-passenger-paid", decision: "paid", payoutReference: "BW-EMU-PASS-PAID-REPLAY"
  });
  assert.equal(replayedReview.status, 400);
  assert.equal(replayedReview.body.error?.status, "FAILED_PRECONDITION");

  const nonSuperWithdrawalReview = await call("reviewDriverWithdrawal", otherToken, {
    requestId: "emulator-passenger-paid", decision: "rejected"
  });
  assert.equal(nonSuperWithdrawalReview.status, 403);
  assert.equal(nonSuperWithdrawalReview.body.error?.status, "PERMISSION_DENIED");

  // Global operations controls: immutable Super Admin gate, strict input validation,
  // preservation of omitted service switches, and an append-only audit per change.
  const deniedGlobalControl = await call("updateGlobalPlatformControl", otherToken, {
    platformEnabled: true, emergencyStop: false, serviceEnabled: {}
  });
  assert.equal(deniedGlobalControl.status, 403);
  assert.equal(deniedGlobalControl.body.error?.status, "PERMISSION_DENIED");

  const invalidGlobalControl = await call("updateGlobalPlatformControl", superToken, {
    platformEnabled: true, emergencyStop: false, serviceEnabled: { unknown_service: false }
  });
  assert.equal(invalidGlobalControl.status, 400);
  assert.equal(invalidGlobalControl.body.error?.status, "INVALID_ARGUMENT");

  const missingGlobalFlags = await call("updateGlobalPlatformControl", superToken, {
    platformEnabled: true, serviceEnabled: {}
  });
  assert.equal(missingGlobalFlags.status, 400);
  assert.equal(missingGlobalFlags.body.error?.status, "INVALID_ARGUMENT");

  const setServiceSwitch = await call("updateGlobalPlatformControl", superToken, {
    platformEnabled: true, emergencyStop: false, serviceEnabled: { bike_ride: false }
  });
  assert.equal(setServiceSwitch.status, 200, JSON.stringify(setServiceSwitch.body));
  assert.equal(setServiceSwitch.body.result?.control?.serviceEnabled?.bike_ride, false);
  assert.equal(setServiceSwitch.body.result?.control?.serviceEnabled?.car_ride, true);
  assert.equal(setServiceSwitch.body.result?.control?.serviceEnabled?.food, true);

  const enableEmergencyStop = await call("updateGlobalPlatformControl", superToken, {
    platformEnabled: true, emergencyStop: true, serviceEnabled: {}
  });
  assert.equal(enableEmergencyStop.status, 200, JSON.stringify(enableEmergencyStop.body));
  assert.equal(enableEmergencyStop.body.result?.control?.emergencyStop, true);
  assert.equal(enableEmergencyStop.body.result?.control?.serviceEnabled?.bike_ride, false);

  // Emergency Stop must reject a pending Ride offer even when the driver is approved.
  await db.collection("driverApplications").doc(RIDE_DRIVER_UID).set({
    status: "approved", vehicleType: "bike", fullName: "Emulator Ride Driver"
  });
  await db.collection("rideBookings").doc("ride-emergency-stop-order").set({
    passengerId: CUSTOMER_UID, vehicleType: "bike", status: "pending",
    pickup: "A", destination: "B"
  });
  await db.collection("rideOffers").doc("ride-emergency-stop-order_" + RIDE_DRIVER_UID).set({
    rideId: "ride-emergency-stop-order", driverId: RIDE_DRIVER_UID,
    status: "pending"
  });
  const stoppedRideAcceptance = await call("acceptRideOffer", rideDriverToken, {
    rideId: "ride-emergency-stop-order"
  });
  assert.equal(stoppedRideAcceptance.status, 503, JSON.stringify(stoppedRideAcceptance.body));
  assert.equal(stoppedRideAcceptance.body.error?.status, "UNAVAILABLE");
  assert.equal((await db.collection("rideBookings").doc("ride-emergency-stop-order").get()).data().status, "pending");

  // Food acceptance is also blocked before any order or wallet mutation.
  const stoppedFoodAcceptance = await call("acceptFoodOrder", customerToken, {
    orderId: "food-emergency-stop-order"
  });
  assert.equal(stoppedFoodAcceptance.status, 503, JSON.stringify(stoppedFoodAcceptance.body));
  assert.equal(stoppedFoodAcceptance.body.error?.status, "UNAVAILABLE");
  
  const persistedGlobalControl = await db.collection("platformSettings").doc("globalOperations").get();
  assert.equal(persistedGlobalControl.data().updatedBy, SUPER_ADMIN_UID);
  assert.equal(persistedGlobalControl.data().emergencyStop, true);
  assert.equal(persistedGlobalControl.data().serviceEnabled.bike_ride, false);
  const globalControlAudits = await db.collection("adminAuditLogs")
    .where("action", "==", "global_platform_control_updated").get();
  assert.equal(globalControlAudits.size, 2);
  assert.ok(globalControlAudits.docs.every(doc => doc.data().actorUid === SUPER_ADMIN_UID));
  assert.ok(globalControlAudits.docs.some(doc =>
    doc.data().previous?.emergencyStop === false && doc.data().values?.emergencyStop === true),
    "expected an audit entry recording emergencyStop false -> true");

  console.log("Callable Admin Scope Emulator: PASS");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
