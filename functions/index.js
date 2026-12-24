const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { setGlobalOptions } = require("firebase-functions/v2");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const crypto = require("node:crypto");
const { calculateRideCommissionSplit } = require("./ride-settlement");
const { normalizeWithdrawalReviewRecord } = require("./withdrawal-review");
const { isSuperAdminUid } = require("./admin-auth");
const { normalizeAdminAccessScope, validateAdminScopeAgainstRegistry } = require("./admin-scope");
const { normalizeCountryServiceRegistry } = require("./country-registry");
const { buildRegistryDryRunReport } = require("./country-registry-shard-preflight");
const { readCountryRegistry, writeCountryRegistryV2, readRegistryBackup } = require("./country-registry-storage");
const { resolveOrderMarketForPoint, isPresenceInRideMarket, getOrderAdminScopeDecision } = require("./order-market-scope");
const { resolveProviderMarket, buildProviderMarketFields } = require("./provider-market");
const { buildMarketLedgerFields } = require("./market-ledger");
const { VALID_SERVICE_KEYS, getPlatformServiceDecision } = require("./platform-control");
const { resolveRoadDistanceKm } = require("./route-distance");
const { SUPPORT_ORDER_COLLECTIONS, validateSupportOrder, canSupportAdminAccessTicket, normalizeSupportMessage } = require("./support-inbox");
const { validateLocationConsent, validateCoordinates, canPublishLocation } = require("./device-location-sharing");
const { getDriverPresenceWriteDecision } = require("./driver-presence-policy");
const { sanitizeAdminAccount, sanitizeSecurityReviewTicket, sanitizeSuperAdminSupportTicket, isAdminAccountStatus } = require("./super-admin-monitoring");

initializeApp();
const db = getFirestore();

setGlobalOptions({ region: "asia-south1", maxInstances: 10 });

async function requireUser(request, options = {}) {
  if (!request.auth) throw new HttpsError("unauthenticated", "লগইন করুন।");
  const uid = request.auth.uid;
  // The fixed Super Admin identity must retain full platform access even if a risk record is misapplied.
  if (!isSuperAdminUid(uid) && !options.allowRestricted) {
    const restriction = await db.collection("securityRestrictions").doc(uid).get();
    if (restriction.exists && restriction.data()?.status === "restricted") {
      throw new HttpsError("permission-denied", "নিরাপত্তাজনিত কারণে অ্যাকাউন্টের কিছু কাজ সাময়িক সীমিত। Customer Service-এ Review Request দিন।");
    }
  }
  return uid;
}

/**
 * Server-enforced global platform and per-service emergency controls.
 * Missing config preserves the existing operating state; explicit false or
 * emergencyStop=true blocks new intake/dispatch. Existing active jobs remain
 * available for safe completion and emergency handling.
 */
async function assertPlatformServiceEnabled(serviceKey) {
  const snap = await db.collection("platformSettings").doc("globalOperations").get();
  if (!snap.exists) return;
  const decision = getPlatformServiceDecision(snap.data() || {}, serviceKey);
  if (!decision.allowed) {
    const message = decision.reason === "global_emergency_stop"
      ? "BLAZING-WAY-এ জরুরি বিরতি চালু আছে। নতুন Order/Dispatch সাময়িক বন্ধ।"
      : decision.reason === "service_disabled"
        ? "এই Service Super Admin সাময়িক বন্ধ রেখেছেন।"
        : "Service identifier সঠিক নয়।";
    throw new HttpsError("unavailable", message);
  }
}

function hashOtp(otp) {
  return crypto.createHash("sha256").update(String(otp)).digest("hex");
}
function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new HttpsError("invalid-argument", "অবৈধ টাকার পরিমাণ।");
  return Math.round(n * 100) / 100;
}

/**
 * RIDE COMMISSION SETTINGS: only Super Admin can change the Bike and Car rates.
 * Rates are stored as fractions (1% = 0.01); the server reads them at settlement.
 */

/**
 * Global Super Admin kill switch and service controls.
 * Only the immutable Super Admin UID can change these settings.
 */
exports.updateGlobalPlatformControl = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const input = request.data || {};
  if (typeof input.platformEnabled !== "boolean" || typeof input.emergencyStop !== "boolean") {
    throw new HttpsError("invalid-argument", "Platform ও Emergency Stop-এর অবস্থা নির্বাচন করুন।");
  }
  const allowed = VALID_SERVICE_KEYS;
  const supplied = input.serviceEnabled || {};
  if (!supplied || typeof supplied !== "object" || Array.isArray(supplied) ||
      Object.keys(supplied).some(key => !allowed.includes(key) || typeof supplied[key] !== "boolean")) {
    throw new HttpsError("invalid-argument", "Service Control-এর তথ্য সঠিক নয়।");
  }
  const ref = db.collection("platformSettings").doc("globalOperations");
  const auditRef = db.collection("adminAuditLogs").doc();
  const before = await ref.get();
  const previous = before.exists ? before.data() : {};
  const next = {
    platformEnabled: input.platformEnabled,
    emergencyStop: input.emergencyStop,
    serviceEnabled: Object.fromEntries(allowed.map(key => [key,
      Object.prototype.hasOwnProperty.call(supplied,key) ? supplied[key] :
      (previous.serviceEnabled && typeof previous.serviceEnabled[key] === "boolean" ? previous.serviceEnabled[key] : true)
    ])),
    updatedBy: actorUid,
    updatedAt: FieldValue.serverTimestamp()
  };
  await db.runTransaction(async tx => {
    tx.set(ref, next);
    tx.create(auditRef, {
      actorUid, action: "global_platform_control_updated",
      previous: { platformEnabled: previous.platformEnabled ?? true, emergencyStop: previous.emergencyStop ?? false,
        serviceEnabled: previous.serviceEnabled || {} },
      values: { platformEnabled: next.platformEnabled, emergencyStop: next.emergencyStop,
        serviceEnabled: next.serviceEnabled },
      createdAt: FieldValue.serverTimestamp()
    });
  });
  return { success: true, control: { platformEnabled: next.platformEnabled,
    emergencyStop: next.emergencyStop, serviceEnabled: next.serviceEnabled } };
});

/**
 * Read-only Super Admin projections for private platform settings.
 * Browser Firestore reads are intentionally avoided; each read is authenticated
 * against the immutable Super Admin identity and emits an audit event.
 */
exports.getGlobalPlatformControl = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const snap = await db.collection("platformSettings").doc("globalOperations").get();
  const data = snap.exists ? snap.data() || {} : {};
  const serviceEnabled = {};
  for (const key of VALID_SERVICE_KEYS) {
    serviceEnabled[key] = !(data.serviceEnabled && data.serviceEnabled[key] === false);
  }
  await db.collection("adminAuditLogs").add({
    actorUid, action: "global_platform_control_read",
    createdAt: FieldValue.serverTimestamp()
  });
  return {
    platformEnabled: data.platformEnabled !== false,
    emergencyStop: data.emergencyStop === true,
    serviceEnabled
  };
});

exports.getRideCommissionRates = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const snap = await db.collection("platformSettings").doc("rideCommission").get();
  const data = snap.exists ? snap.data() || {} : {};
  const bike = Number(data.bike), car = Number(data.car);
  const rates = {
    bike: Number.isFinite(bike) ? Math.min(0.5, Math.max(0.05, bike)) : 0.05,
    car: Number.isFinite(car) ? Math.min(0.5, Math.max(0.05, car)) : 0.05
  };
  await db.collection("adminAuditLogs").add({
    actorUid, action: "ride_commission_rates_read",
    createdAt: FieldValue.serverTimestamp()
  });
  return rates;
});

exports.updateRideCommissionRates = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const bike = Number(request.data?.bike);
  const car = Number(request.data?.car);
  if (!Number.isFinite(bike) || !Number.isFinite(car) || bike < 0.05 || car < 0.05 || bike > 0.5 || car > 0.5) {
    throw new HttpsError("invalid-argument", "Bike ও Car কমিশন ৫% থেকে ৫০%-এর মধ্যে দিন।");
  }
  const rates = { bike: Math.round(bike * 10000) / 10000, car: Math.round(car * 10000) / 10000 };
  await db.collection("platformSettings").doc("rideCommission").set({
    ...rates, updatedBy: actorUid, updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  await db.collection("adminAuditLogs").add({
    actorUid, action: "ride_commission_rates_updated", rates,
    createdAt: FieldValue.serverTimestamp()
  });
  return { success: true, ...rates };
});

/**
 * RIDE OPERATIONS SETTINGS: Super Admin only.
 * These values are centrally stored for the ride-pricing/dispatch rollout.
 * Existing production flows must be migrated to consume each field before
 * the corresponding operational feature is considered live.
 */
exports.getPublishedRidePricing = onCall(async (request) => {
  await requireUser(request);
  const snap = await db.collection("platformSettings").doc("rideOperations").get();
  const data = snap.exists ? snap.data() || {} : {};
  const numericOr = (key, fallback) => {
    const value = Number(data[key]);
    return Number.isFinite(value) ? value : fallback;
  };
  return {
    bikeBaseFare: numericOr("bikeBaseFare", 0),
    bikePerKm: numericOr("bikePerKm", 0),
    carBaseFare: numericOr("carBaseFare", 0),
    carPerKm: numericOr("carPerKm", 0),
    minimumFare: numericOr("minimumFare", 0),
    surgeEnabled: data.surgeEnabled === true,
    surgeMultiplier: numericOr("surgeMultiplier", 1)
  };
});

exports.getRideOperationsSettings = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const snap = await db.collection("platformSettings").doc("rideOperations").get();
  const data = snap.exists ? snap.data() || {} : {};
  const numericOr = (key, fallback) => {
    const value = Number(data[key]);
    return Number.isFinite(value) ? value : fallback;
  };
  const settings = {
    bikeBaseFare: numericOr("bikeBaseFare", 0),
    bikePerKm: numericOr("bikePerKm", 0),
    carBaseFare: numericOr("carBaseFare", 0),
    carPerKm: numericOr("carPerKm", 0),
    minimumFare: numericOr("minimumFare", 0),
    requestTimeoutSeconds: numericOr("requestTimeoutSeconds", 30),
    driverSearchRadiusKm: numericOr("driverSearchRadiusKm", 5),
    surgeEnabled: data.surgeEnabled === true,
    surgeMultiplier: numericOr("surgeMultiplier", 1),
    liveGpsEnabled: data.liveGpsEnabled !== false,
    sosEnabled: data.sosEnabled !== false
  };
  await db.collection("adminAuditLogs").add({
    actorUid, action: "ride_operations_settings_read",
    createdAt: FieldValue.serverTimestamp()
  });
  return settings;
});

exports.updateRideOperationsSettings = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const input = request.data || {};
  const numeric = (key, min, max) => {
    const value = Number(input[key]);
    if (!Number.isFinite(value) || value < min || value > max) {
      throw new HttpsError("invalid-argument", key + " এর মান " + min + " থেকে " + max + " এর মধ্যে দিন।");
    }
    return value;
  };
  const settings = {
    bikeBaseFare: money(numeric("bikeBaseFare", 0.01, 10000)),
    bikePerKm: money(numeric("bikePerKm", 0.01, 1000)),
    carBaseFare: money(numeric("carBaseFare", 0.01, 20000)),
    carPerKm: money(numeric("carPerKm", 0.01, 2000)),
    minimumFare: money(numeric("minimumFare", 0, 10000)),
    requestTimeoutSeconds: Math.round(numeric("requestTimeoutSeconds", 10, 180)),
    driverSearchRadiusKm: Number(numeric("driverSearchRadiusKm", 1, 50).toFixed(1)),
    surgeEnabled: input.surgeEnabled === true,
    surgeMultiplier: Number(numeric("surgeMultiplier", 1, 5).toFixed(2)),
    liveGpsEnabled: input.liveGpsEnabled === true,
    sosEnabled: input.sosEnabled === true,
    updatedBy: actorUid,
    updatedAt: FieldValue.serverTimestamp()
  };
  const ref = db.collection("platformSettings").doc("rideOperations");
  const previousSnap = await ref.get();
  const previous = previousSnap.exists ? previousSnap.data() : null;
  await ref.set(settings, { merge: true });
  await db.collection("adminAuditLogs").add({
    actorUid,
    action: "ride_operations_settings_updated",
    previous: previous ? {
      bikeBaseFare: previous.bikeBaseFare ?? null,
      bikePerKm: previous.bikePerKm ?? null,
      carBaseFare: previous.carBaseFare ?? null,
      carPerKm: previous.carPerKm ?? null,
      minimumFare: previous.minimumFare ?? null,
      requestTimeoutSeconds: previous.requestTimeoutSeconds ?? null,
      driverSearchRadiusKm: previous.driverSearchRadiusKm ?? null,
      surgeEnabled: previous.surgeEnabled ?? null,
      surgeMultiplier: previous.surgeMultiplier ?? null,
      liveGpsEnabled: previous.liveGpsEnabled ?? null,
      sosEnabled: previous.sosEnabled ?? null
    } : null,
    values: settings,
    createdAt: FieldValue.serverTimestamp()
  });
  return { success: true, settings };
});

/**
 * Broadcast a newly created ride to online, approved drivers of matching vehicle type.
 * The first driver to accept wins through a Firestore transaction.
 */

function rideDistanceKm(aLat,aLng,bLat,bLng) {
  const rad = value => value * Math.PI / 180;
  const dLat = rad(bLat - aLat), dLng = rad(bLng - aLng);
  const x = Math.sin(dLat / 2) ** 2
    + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

// Enforce the inclusive 200 km service-route limit again at every server dispatch boundary.
function assertRideWithinServiceDistance(ride) {
  const distanceKm = Number(ride?.routeDistanceKm ?? ride?.distanceKm);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 200) {
    throw new HttpsError("failed-precondition", "Ride route distance must be greater than 0 and no more than 200 km.");
  }
  return distanceKm;
}

function assertFoodOrderWithinServiceDistance(order) {
  const distanceKm = Number(order?.routeDistanceKm);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > 200) {
    throw new HttpsError("failed-precondition", "Food Delivery route must be greater than 0 and no more than 200 km.");
  }
  return distanceKm;
}


/**
 * Creates a Ride Booking with server-resolved market metadata.
 * Pickup GPS is mandatory; client-supplied market identifiers are never trusted.
 */
exports.createRideBooking = onCall(async (request) => {
  const uid = await requireUser(request);
  const p = request.data || {};
  const pickup = String(p.pickup || "").trim();
  const destination = String(p.destination || "").trim();
  const vehicleType = String(p.vehicleType || "").trim().toLowerCase();
  const estimatedFare = money(p.estimatedFare);
  const pickupLat = Number(p.pickupLat);
  const pickupLng = Number(p.pickupLng);
  const destinationLat = Number(p.destinationLat);
  const destinationLng = Number(p.destinationLng);
  const serviceKey = vehicleType === "bike" ? "bike_ride" : vehicleType === "car" ? "car_ride" : "";
  if (serviceKey) await assertPlatformServiceEnabled(serviceKey);
  if (pickup.length < 2 || pickup.length > 300 || destination.length < 2 || destination.length > 300 ||
      !serviceKey || estimatedFare <= 0 || !Number.isFinite(pickupLat) || pickupLat < -90 || pickupLat > 90 ||
      !Number.isFinite(pickupLng) || pickupLng < -180 || pickupLng > 180 ||
      !Number.isFinite(destinationLat) || destinationLat < -90 || destinationLat > 90 ||
      !Number.isFinite(destinationLng) || destinationLng < -180 || destinationLng > 180) {
    throw new HttpsError("invalid-argument", "Ride-এর Pickup GPS, গন্তব্য, দূরত্ব ও ভাড়া সঠিকভাবে দিন।");
  }
  let distanceKm;
  try {
    distanceKm = await resolveRoadDistanceKm(
      { lat: pickupLat, lng: pickupLng },
      { lat: destinationLat, lng: destinationLng }
    );
  } catch (error) {
    if (error?.code === "route-too-long") {
      throw new HttpsError("failed-precondition", "রুটের দূরত্ব ২০০ কিলোমিটারের বেশি; এই Ride নেওয়া যাবে না।");
    }
    throw new HttpsError("unavailable", "রাস্তার রুট যাচাই করা যাচ্ছে না। পরে আবার চেষ্টা করুন।");
  }
  const ref = db.collection("rideBookings").doc();
  let market;
  await db.runTransaction(async (tx) => {
    const loaded = await readCountryRegistry(tx, db);
    if (!loaded.exists || loaded.valid === false) throw new HttpsError("failed-precondition", "সার্ভিস এলাকার Registry এখনো প্রস্তুত নয়।");
    market = resolveOrderMarketForPoint(loaded.registry, serviceKey, pickupLat, pickupLng);
    if (!market.allowed) throw new HttpsError("failed-precondition", "এই Pickup Location-এ Ride Service চালু নেই (" + market.reason + ")।");
    tx.create(ref, {
      passengerId: uid, pickup, destination, vehicleType, distanceKm,
      estimatedFare: money(estimatedFare), pickupLat, pickupLng,
      destinationLat, destinationLng,
      routeDistanceKm: distanceKm,
      countryCode: market.countryCode, serviceKey: market.serviceKey,
      serviceAreaId: market.serviceAreaId, currencyCode: market.currencyCode,
      marketMetadataVersion: market.marketMetadataVersion,
      marketMetadataSource: market.marketMetadataSource,
      marketMetadataResolvedAt: FieldValue.serverTimestamp(),
      status: "pending", createdAt: FieldValue.serverTimestamp()
    });
  });
  return { success: true, rideId: ref.id, countryCode: market.countryCode,
    serviceKey: market.serviceKey, serviceAreaId: market.serviceAreaId, currencyCode: market.currencyCode };
});

/**
 * Driver GPS presence is stamped by the server against the active Country Registry.
 * Client writes to driverPresence are disabled; coordinates and market IDs are never trusted from the browser.
 */
/**
 * Provider approval is server-side and constrained to the profile's verified
 * Country/Service/Area tuple. Super Admin retains global control.
 */
exports.reviewProviderApplication = onCall(async (request) => {
  const actorUid = await requireUser(request);
  const providerType = String(request.data?.providerType || "");
  const targetUid = String(request.data?.uid || "").trim();
  const status = String(request.data?.status || "");
  const collectionByType = {
    driver: "driverApplications",
    merchant: "merchantProfiles",
    food_rider: "foodRiderProfiles",
    parcel_rider: "parcelRiderProfiles"
  };
  const collectionName = collectionByType[providerType];
  if (!collectionName || !targetUid || targetUid.includes("/") || targetUid.length > 128 ||
      !["approved", "rejected", "suspended"].includes(status)) {
    throw new HttpsError("invalid-argument", "Provider Type, UID অথবা Review Status সঠিক নয়।");
  }
  if (providerType === "driver" && status === "suspended") {
    // Driver suspension is represented by the same explicit status as other provider profiles.
  }
  const profileRef = db.collection(collectionName).doc(targetUid);
  const adminRef = db.collection("adminAccounts").doc(actorUid);
  const auditRef = db.collection("adminAuditLogs").doc();
  let market;
  await db.runTransaction(async (tx) => {
    const profileSnap = await tx.get(profileRef);
    if (!profileSnap.exists) throw new HttpsError("not-found", "Provider আবেদন পাওয়া যায়নি।");
    const profile = profileSnap.data() || {};
    const expectedProfile = {
      driver: { role: "driver", serviceKeys: ["bike_ride", "car_ride"] },
      merchant: { role: "merchant", serviceKeys: ["food"] },
      food_rider: { role: "food_rider", serviceKeys: ["food_delivery"] },
      parcel_rider: { role: "parcel_rider", serviceKeys: ["parcel"] }
    }[providerType];
    if (!expectedProfile || profile.role !== expectedProfile.role ||
        !expectedProfile.serviceKeys.includes(profile.serviceKey) ||
        (providerType === "driver" && profile.serviceKey !== (profile.vehicleType === "bike" ? "bike_ride" : profile.vehicleType === "car" ? "car_ride" : ""))) {
      throw new HttpsError("failed-precondition", "Provider Profile-এর Role/Service তথ্য সঠিক নয়।");
    }
    if (profile.marketMetadataVersion !== 1 || profile.marketMetadataSource !== "server_registry" ||
        !profile.marketMetadataResolvedAt || !profile.countryCode || !profile.serviceKey || !profile.serviceAreaId) {
      throw new HttpsError("failed-precondition", "এই Provider-এর verified Country/Service/Area Metadata নেই। Super Admin Registry Review প্রয়োজন।");
    }
    if (!isSuperAdminUid(actorUid)) {
      const adminSnap = await tx.get(adminRef);
      const admin = adminSnap.exists ? adminSnap.data() : null;
      const loaded = await readCountryRegistry(tx, db);
      if (!loaded.exists || loaded.valid === false) {
        throw new HttpsError("failed-precondition", "Country Registry যাচাই করা যাচ্ছে না।");
      }
      const decision = getOrderAdminScopeDecision(profile, admin, loaded.registry);
      if (!decision.allowed) {
        throw new HttpsError("permission-denied", "এই Provider আপনার Admin Country/Service/Area Scope-এর বাইরে (" + decision.reason + ")।");
      }
      market = { countryCode: decision.countryCode, serviceKey: decision.serviceKey, serviceAreaId: decision.serviceAreaId };
    } else {
      market = { countryCode: profile.countryCode, serviceKey: profile.serviceKey, serviceAreaId: profile.serviceAreaId };
    }
    tx.update(profileRef, {
      status, reviewedBy: actorUid, reviewedAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, {
      actorUid, action: "provider_application_reviewed", targetUid,
      providerType, status, ...market, createdAt: FieldValue.serverTimestamp()
    });
  });
  return { success: true, uid: targetUid, providerType, status, market };
});

exports.updateDriverPresence = onCall(async (request) => {
  const uid = await requireUser(request);
  const profileSnap = await db.collection("driverApplications").doc(uid).get();
  if (!profileSnap.exists || profileSnap.data()?.status !== "approved") {
    throw new HttpsError("permission-denied", "অনুমোদিত Driver অ্যাকাউন্ট প্রয়োজন।");
  }
  const online = request.data?.online;
  if (typeof online !== "boolean") {
    throw new HttpsError("invalid-argument", "Online Status সঠিক নয়।");
  }
  const ref = db.collection("driverPresence").doc(uid);
  const profileRef = db.collection("driverApplications").doc(uid);
  if (!online) {
    await ref.set({ uid, online: false, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { success: true, online: false };
  }
  const lat = Number(request.data?.lat);
  const lng = Number(request.data?.lng);
  const accuracy = Number(request.data?.accuracy);
  const serviceKey = profileSnap.data().vehicleType === "bike" ? "bike_ride"
    : profileSnap.data().vehicleType === "car" ? "car_ride" : "";
  if (!serviceKey || !Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lng) || lng < -180 || lng > 180 ||
      !Number.isFinite(accuracy) || accuracy < 0) {
    throw new HttpsError("invalid-argument", "GPS Location বা Accuracy সঠিক নয়।");
  }
  await assertPlatformServiceEnabled(serviceKey);
  let market;
  await db.runTransaction(async (tx) => {
    const [currentProfileSnap, currentPresenceSnap] = await Promise.all([
      tx.get(profileRef), tx.get(ref)
    ]);
    if (!currentProfileSnap.exists || currentProfileSnap.data()?.status !== "approved" ||
        currentProfileSnap.data()?.vehicleType !== profileSnap.data()?.vehicleType) {
      throw new HttpsError("permission-denied", "অনুমোদিত Driver Profile পরিবর্তিত হয়েছে; আবার Login করুন।");
    }
    const previousUpdatedAt = currentPresenceSnap.data()?.updatedAt;
    const previousUpdatedAtMs = typeof previousUpdatedAt?.toMillis === "function"
      ? previousUpdatedAt.toMillis() : null;
    const writeDecision = getDriverPresenceWriteDecision({
      lastUpdatedAtMs: previousUpdatedAtMs, nowMs: Date.now()
    });
    if (!writeDecision.allowed) {
      throw new HttpsError("resource-exhausted", "GPS Presence খুব দ্রুত আপডেট হচ্ছে। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।");
    }
    const loaded = await readCountryRegistry(tx, db);
    if (!loaded.exists || loaded.valid === false) {
      throw new HttpsError("failed-precondition", "Country Registry প্রস্তুত নয়; GPS Presence নিরাপদে সংরক্ষণ করা যায়নি।");
    }
    market = resolveOrderMarketForPoint(loaded.registry, serviceKey, lat, lng);
    if (!market.allowed) {
      throw new HttpsError("failed-precondition", "এই GPS Location-এ Driver Service চালু নেই (" + market.reason + ")।");
    }
    const resolvedAt = FieldValue.serverTimestamp();
    const trustedMarketFields = {
      countryCode: market.countryCode, serviceKey: market.serviceKey,
      serviceAreaId: market.serviceAreaId, currencyCode: market.currencyCode,
      marketMetadataVersion: market.marketMetadataVersion,
      marketMetadataSource: market.marketMetadataSource,
      marketMetadataResolvedAt: resolvedAt
    };
    tx.set(ref, {
      uid, online: true, lat, lng, accuracy: Math.round(accuracy),
      ...trustedMarketFields, updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    // Existing approved Driver profiles are re-scoped from fresh GPS on first
    // online transition; never infer their market from legacy profile fields.
    tx.set(profileRef, trustedMarketFields, { merge: true });
  });
  return { success: true, online: true, countryCode: market.countryCode,
    serviceKey: market.serviceKey, serviceAreaId: market.serviceAreaId };
});

/**
 * Provider applications are created only by this callable.
 * The browser submits GPS coordinates; market identifiers are resolved from
 * the server-managed Country Registry and cannot be selected by the applicant.
 */
exports.submitProviderApplication = onCall(async (request) => {
  const uid = await requireUser(request);
  const input = request.data || {};
  const providerType = String(input.providerType || "");
  const vehicleType = providerType === "driver" ? String(input.vehicleType || "") : null;
  const lat = Number(input.lat);
  const lng = Number(input.lng);
  const accuracy = Number(input.accuracy);
  const phone = String(input.phone || "").trim();
  const collectionByType = {
    driver: "driverApplications",
    food_rider: "foodRiderProfiles",
    merchant: "merchantProfiles",
    parcel_rider: "parcelRiderProfiles"
  };
  const collectionName = collectionByType[providerType];
  if (!collectionName ||
      !Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lng) || lng < -180 || lng > 180 ||
      !Number.isFinite(accuracy) || accuracy < 0 ||
      !/^01[3-9][0-9]{8}$/.test(phone)) {
    throw new HttpsError("invalid-argument", "আবেদনের তথ্য বা GPS সঠিক নয়।");
  }
  if (providerType === "driver" && !["bike", "car"].includes(vehicleType)) {
    throw new HttpsError("invalid-argument", "Bike অথবা Car নির্বাচন করুন।");
  }
  const fullName = String(input.fullName || "").trim();
  const businessName = String(input.businessName || "").trim();
  const ownerName = String(input.ownerName || "").trim();
  if ((providerType === "merchant" && (businessName.length < 2 || ownerName.length < 2)) ||
      (providerType !== "merchant" && fullName.length < 2)) {
    throw new HttpsError("invalid-argument", "নাম বা ব্যবসার তথ্য সঠিক নয়।");
  }

  const serviceKey = providerType === "driver"
    ? (vehicleType === "bike" ? "bike_ride" : "car_ride")
    : providerType === "food_rider" ? "food_delivery"
      : providerType === "merchant" ? "food" : "parcel";
  await assertPlatformServiceEnabled(serviceKey);

  const profileRef = db.collection(collectionName).doc(uid);
  let market;
  await db.runTransaction(async (tx) => {
    const existing = await tx.get(profileRef);
    if (existing.exists) throw new HttpsError("already-exists", "এই Account-এর আবেদন আগে থেকেই আছে।");
    const loaded = await readCountryRegistry(tx, db);
    if (!loaded.exists || loaded.valid === false) {
      throw new HttpsError("failed-precondition", "Country Registry প্রস্তুত নয়। আবেদন জমা নেওয়া যাচ্ছে না।");
    }
    market = resolveProviderMarket(loaded.registry, providerType, vehicleType, lat, lng);
    if (!market.allowed) {
      throw new HttpsError("failed-precondition", "আপনার GPS Location-এ এই Service Area সক্রিয় নেই (" + market.reason + ")।");
    }
    const profile = {
      uid,
      ...(providerType === "merchant" ? { businessName, ownerName } : { fullName }),
      phone,
      role: providerType === "driver" ? "driver" : providerType,
      status: "pending",
      ...(providerType === "driver" ? { vehicleType, submittedAt: FieldValue.serverTimestamp() } : { createdAt: FieldValue.serverTimestamp() }),
      ...(providerType === "merchant" ? { providerGpsLat: lat, providerGpsLng: lng } : {}),
      ...buildProviderMarketFields(market),
      marketMetadataResolvedAt: FieldValue.serverTimestamp(),
      applicationGpsAccuracyMeters: Math.round(accuracy)
    };
    tx.create(profileRef, profile);
  });
  return {
    success: true,
    providerType,
    countryCode: market.countryCode,
    serviceKey: market.serviceKey,
    serviceAreaId: market.serviceAreaId,
    currencyCode: market.currencyCode
  };
});


/**
 * Revalidates a legacy provider profile using fresh GPS and the server-owned
 * Country Registry. Provider type and vehicle type are derived from the stored
 * profile; the caller cannot choose a different role or market tuple.
 */
exports.revalidateProviderMarket = onCall(async (request) => {
  const uid = await requireUser(request);
  const lat = Number(request.data?.lat);
  const lng = Number(request.data?.lng);
  const accuracy = Number(request.data?.accuracy);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lng) || lng < -180 || lng > 180 ||
      !Number.isFinite(accuracy) || accuracy < 0) {
    throw new HttpsError("invalid-argument", "GPS Location বা Accuracy সঠিক নয়।");
  }

  const candidates = [
    { providerType: "driver", collectionName: "driverApplications" },
    { providerType: "food_rider", collectionName: "foodRiderProfiles" },
    { providerType: "merchant", collectionName: "merchantProfiles" },
    { providerType: "parcel_rider", collectionName: "parcelRiderProfiles" }
  ].map(item => ({ ...item, ref: db.collection(item.collectionName).doc(uid) }));
  const auditRef = db.collection("adminAuditLogs").doc();
  let result;

  await db.runTransaction(async (tx) => {
    const snapshots = await Promise.all(candidates.map(item => tx.get(item.ref)));
    const matches = candidates.filter((item, index) => snapshots[index].exists);
    if (matches.length !== 1) {
      throw new HttpsError("failed-precondition", matches.length
        ? "একাধিক Provider Profile পাওয়া গেছে; Support Review প্রয়োজন।"
        : "এই Account-এর Provider Profile পাওয়া যায়নি।");
    }
    const selected = matches[0];
    const profileSnap = snapshots[candidates.indexOf(selected)];
    const profile = profileSnap.data() || {};
    if (profile.uid && profile.uid !== uid) {
      throw new HttpsError("failed-precondition", "Provider Profile-এর UID মেলেনি।");
    }
    if (!["pending", "approved"].includes(profile.status)) {
      throw new HttpsError("failed-precondition", "শুধু Pending অথবা Approved Provider Profile পুনরায় যাচাই করা যাবে।");
    }
    if (selected.providerType === "driver" &&
        !["bike", "car"].includes(String(profile.vehicleType || ""))) {
      throw new HttpsError("failed-precondition", "Driver-এর Vehicle Type সঠিক নয়।");
    }

    const loaded = await readCountryRegistry(tx, db);
    if (!loaded.exists || loaded.valid === false) {
      throw new HttpsError("failed-precondition", "Country Registry প্রস্তুত নয়; GPS পুনরায় যাচাই করা যায়নি।");
    }
    const market = resolveProviderMarket(
      loaded.registry, selected.providerType, profile.vehicleType || null, lat, lng
    );
    if (!market.allowed) {
      throw new HttpsError("failed-precondition", "এই GPS Location-এ Provider Service চালু নেই (" + market.reason + ")।");
    }
    const trustedFields = {
      ...buildProviderMarketFields(market),
      ...(selected.providerType === "merchant" ? { providerGpsLat: lat, providerGpsLng: lng } : {}),
      marketMetadataResolvedAt: FieldValue.serverTimestamp(),
      marketMetadataRevalidatedAt: FieldValue.serverTimestamp()
    };
    tx.update(selected.ref, trustedFields);
    tx.create(auditRef, {
      actorUid: uid,
      action: "provider_market_revalidated",
      providerType: selected.providerType,
      ...buildProviderMarketFields(market),
      createdAt: FieldValue.serverTimestamp()
    });
    result = {
      success: true, providerType: selected.providerType,
      countryCode: market.countryCode, serviceKey: market.serviceKey,
      serviceAreaId: market.serviceAreaId, currencyCode: market.currencyCode
    };
  });
  return result;
});

exports.dispatchRideRequest = onCall(async (request) => {
  const passengerId = await requireUser(request);
  const rideId = String(request.data?.rideId || "").trim();
  if (!rideId) throw new HttpsError("invalid-argument", "Ride ID প্রয়োজন।");
  const rideRef = db.collection("rideBookings").doc(rideId);
  const [rideSnap, settingsSnap] = await Promise.all([
    rideRef.get(),
    db.collection("platformSettings").doc("rideOperations").get()
  ]);
  if (!rideSnap.exists) throw new HttpsError("not-found", "Ride পাওয়া যায়নি।");
  const ride = rideSnap.data();
  await assertPlatformServiceEnabled(ride.vehicleType === "car" ? "car_ride" : "bike_ride");
  if (ride.passengerId !== passengerId) throw new HttpsError("permission-denied", "এটি আপনার Ride নয়।");
  if (ride.status !== "pending" || ride.driverId) throw new HttpsError("failed-precondition", "Ride আর Dispatch করা যাবে না।");

  const settings = settingsSnap.exists ? settingsSnap.data() : {};
  const radiusKm = Math.max(1, Math.min(50, Number(settings.driverSearchRadiusKm ?? 5)));
  const hasPickupGps = Number.isFinite(ride.pickupLat) && Number.isFinite(ride.pickupLng);
  const presenceSnap = await db.collection("driverPresence").where("online", "==", true).get();
  const eligible = [];
  for (const presence of presenceSnap.docs) {
    const driverId = presence.id;
    const p = presence.data();
    if (driverId === passengerId || typeof p.lat !== "number" || typeof p.lng !== "number" ||
        !isPresenceInRideMarket(p, ride)) continue;
    const updatedMs = p.updatedAt?.toMillis ? p.updatedAt.toMillis() : 0;
    if (!updatedMs || Date.now() - updatedMs > 120000) continue;
    const profileSnap = await db.collection("driverApplications").doc(driverId).get();
    if (!profileSnap.exists) continue;
    const profile = profileSnap.data();
    if (profile.status !== "approved" || profile.vehicleType !== ride.vehicleType) continue;
    const distanceKm = hasPickupGps
      ? rideDistanceKm(ride.pickupLat, ride.pickupLng, p.lat, p.lng)
      : null;
    if (hasPickupGps && distanceKm > radiusKm) continue;
    eligible.push({ driverId, driverName: profile.fullName || "Driver", distanceKm });
  }
  eligible.sort((a,b) => {
    if (a.distanceKm === null) return 0;
    if (b.distanceKm === null) return 0;
    return a.distanceKm - b.distanceKm;
  });
  const selected = eligible.slice(0, 5);
  if (!selected.length) return {
    success: true, offersSent: 0,
    message: hasPickupGps
      ? "নির্ধারিত Search Radius-এর মধ্যে কোনো সক্রিয় উপযুক্ত Driver পাওয়া যায়নি।"
      : "সাম্প্রতিক GPS-সহ কোনো উপযুক্ত Online Driver পাওয়া যায়নি।"
  };

  const batch = db.batch();
  for (const driver of selected) {
    const offerRef = db.collection("rideOffers").doc(rideId + "_" + driver.driverId);
    batch.set(offerRef, {
      rideId, driverId: driver.driverId, passengerId,
      vehicleType: ride.vehicleType, pickup: ride.pickup,
      destination: ride.destination, distanceKm: ride.distanceKm,
      estimatedFare: ride.estimatedFare,
      driverDistanceKm: driver.distanceKm,
      status: "pending",
      createdAt: FieldValue.serverTimestamp()
    });
  }
  batch.update(rideRef, {
    dispatchStartedAt: FieldValue.serverTimestamp(),
    dispatchOfferCount: selected.length,
    dispatchRadiusKm: radiusKm,
    dispatchMode: hasPickupGps ? "nearest_gps" : "gps_unavailable_fallback"
  });
  await batch.commit();
  return {
    success: true, offersSent: selected.length,
    dispatchMode: hasPickupGps ? "nearest_gps" : "gps_unavailable_fallback",
    message: hasPickupGps
      ? "নিকটতম উপযুক্ত Driver-দের কাছে Request পাঠানো হয়েছে।"
      : "Pickup GPS না থাকায় নিকটতম অনুযায়ী সাজানো সম্ভব হয়নি।"
  };
});


/**
 * Every minute, escalate pending rides whose current driver-offer wave timed out.
 * Sends the next five nearest eligible drivers, excluding drivers already offered.
 * Cloud Scheduler is provisioned automatically by Firebase on deployment.
 */
exports.escalateTimedOutRideRequests = onSchedule("every 1 minutes", async () => {
  const globalControlSnap = await db.collection("platformSettings").doc("globalOperations").get();
  const globalControl = globalControlSnap.exists ? globalControlSnap.data() : {};
  if (globalControl.platformEnabled === false || globalControl.emergencyStop === true) return;

  const pendingSnap = await db.collection("rideBookings")
    .where("status", "==", "pending")
    .limit(50)
    .get();

  for (const rideDoc of pendingSnap.docs) {
    const ride = rideDoc.data();
    try { assertRideWithinServiceDistance(ride); } catch (_) { continue; }
    if (ride.driverId || !ride.dispatchStartedAt?.toMillis) continue;

    const settingsSnap = await db.collection("platformSettings").doc("rideOperations").get();
    const settings = settingsSnap.exists ? settingsSnap.data() : {};
    const timeoutSeconds = Math.max(30, Math.min(180, Number(settings.requestTimeoutSeconds ?? 30)));
    const startedAt = ride.dispatchStartedAt.toMillis();
    if (Date.now() - startedAt < timeoutSeconds * 1000) continue;

    const rideRef = rideDoc.ref;
    const claim = await db.runTransaction(async tx => {
      const fresh = await tx.get(rideRef);
      if (!fresh.exists) return false;
      const current = fresh.data();
      try { assertRideWithinServiceDistance(current); } catch (_) { return false; }
      const controlSnap = await tx.get(db.collection("platformSettings").doc("globalOperations"));
      const serviceKey = current.vehicleType === "car" ? "car_ride" : "bike_ride";
      const decision = getPlatformServiceDecision(controlSnap.exists ? controlSnap.data() : {}, serviceKey);
      if (!decision.allowed || current.status !== "pending" || current.driverId
          || !current.dispatchStartedAt?.toMillis
          || current.dispatchStartedAt.toMillis() !== startedAt
          || current.dispatchExhausted === true) return false;
      tx.update(rideRef, {
        dispatchStartedAt: FieldValue.serverTimestamp(),
        dispatchWave: Number(current.dispatchWave || 1) + 1
      });
      return true;
    });
    if (!claim) continue;

    const oldOffersSnap = await db.collection("rideOffers").where("rideId", "==", rideDoc.id).get();
    const alreadyOffered = new Set(oldOffersSnap.docs.map(doc => doc.data().driverId));
    const radiusKm = Math.max(1, Math.min(50, Number(settings.driverSearchRadiusKm ?? 5)));
    const hasPickupGps = Number.isFinite(ride.pickupLat) && Number.isFinite(ride.pickupLng);
    const presenceSnap = await db.collection("driverPresence").where("online", "==", true).get();
    const candidates = [];

    for (const presence of presenceSnap.docs) {
      const driverId = presence.id;
      const p = presence.data();
      if (alreadyOffered.has(driverId) || driverId === ride.passengerId
          || typeof p.lat !== "number" || typeof p.lng !== "number" ||
          !isPresenceInRideMarket(p, ride)) continue;
      const updatedMs = p.updatedAt?.toMillis ? p.updatedAt.toMillis() : 0;
      if (!updatedMs || Date.now() - updatedMs > 120000) continue;
      const profileSnap = await db.collection("driverApplications").doc(driverId).get();
      if (!profileSnap.exists) continue;
      const profile = profileSnap.data();
      if (profile.status !== "approved" || profile.vehicleType !== ride.vehicleType) continue;
      const distanceKm = hasPickupGps
        ? rideDistanceKm(ride.pickupLat, ride.pickupLng, p.lat, p.lng)
        : null;
      if (hasPickupGps && distanceKm > radiusKm) continue;
      candidates.push({driverId, distanceKm});
    }

    candidates.sort((a,b) => {
      if (a.distanceKm === null) return 0;
      if (b.distanceKm === null) return 0;
      return a.distanceKm - b.distanceKm;
    });
    const nextWave = candidates.slice(0, 5);

    if (!nextWave.length) {
      await rideRef.update({
        dispatchExhausted: true,
        dispatchExhaustedAt: FieldValue.serverTimestamp()
      });
      continue;
    }

    const batch = db.batch();
    for (const driver of nextWave) {
      const offerRef = db.collection("rideOffers").doc(rideDoc.id + "_" + driver.driverId);
      batch.set(offerRef, {
        rideId: rideDoc.id,
        driverId: driver.driverId,
        passengerId: ride.passengerId,
        vehicleType: ride.vehicleType,
        pickup: ride.pickup,
        destination: ride.destination,
        distanceKm: ride.distanceKm,
        estimatedFare: ride.estimatedFare,
        driverDistanceKm: driver.distanceKm,
        dispatchWave: Number(ride.dispatchWave || 1) + 1,
        status: "pending",
        createdAt: FieldValue.serverTimestamp()
      });
    }
    batch.update(rideRef, {
      dispatchOfferCount: FieldValue.increment(nextWave.length),
      dispatchLastEscalatedAt: FieldValue.serverTimestamp()
    });
    await batch.commit();
  }
});

exports.acceptRideOffer = onCall(async (request) => {
  const driverId = await requireUser(request);
  const rideId = String(request.data?.rideId || "").trim();
  if (!rideId) throw new HttpsError("invalid-argument", "Ride ID প্রয়োজন।");
  const driverSnap = await db.collection("driverApplications").doc(driverId).get();
  if (!driverSnap.exists || driverSnap.data().status !== "approved") throw new HttpsError("permission-denied", "অনুমোদিত Driver হতে হবে।");
  const rideRef = db.collection("rideBookings").doc(rideId);
  const offerRef = db.collection("rideOffers").doc(rideId + "_" + driverId);
  await db.runTransaction(async tx => {
    const [rideSnap, offerSnap, controlSnap] = await Promise.all([
      tx.get(rideRef), tx.get(offerRef), tx.get(db.collection("platformSettings").doc("globalOperations"))
    ]);
    if (!rideSnap.exists || !offerSnap.exists || offerSnap.data().status !== "pending") throw new HttpsError("not-found", "Ride Offer আর পাওয়া যাচ্ছে না।");
    const ride = rideSnap.data();
    const serviceKey = ride.vehicleType === "car" ? "car_ride" : "bike_ride";
    const decision = getPlatformServiceDecision(controlSnap.exists ? controlSnap.data() : {}, serviceKey);
    if (!decision.allowed) throw new HttpsError("unavailable", "BLAZING-WAY-এ জরুরি বিরতি বা Service বন্ধ আছে। নতুন Ride গ্রহণ করা যাচ্ছে না।");
    assertRideWithinServiceDistance(ride);
    if (ride.status !== "pending" || ride.driverId) throw new HttpsError("already-exists", "অন্য Driver ইতিমধ্যে Ride গ্রহণ করেছেন।");
    tx.update(rideRef, {
      driverId, driverName: driverSnap.data().fullName || "Driver",
      driverPhone: driverSnap.data().phone || "",
      status: "accepted", assignedAt: FieldValue.serverTimestamp(),
      acceptedAt: FieldValue.serverTimestamp(), driverResponse: "accepted"
    });
    tx.update(offerRef, { status: "accepted", acceptedAt: FieldValue.serverTimestamp() });
  });
  return { success: true, message: "Ride আপনার নামে Assign হয়েছে।" };
});

/**
 * Passenger requests a short-lived completion OTP.
 * The passenger shares this code with the assigned driver only after the trip.
 */
exports.createRideCompletionOtp = onCall(async (request) => {
  const uid = await requireUser(request);
  const rideId = String(request.data?.rideId || "").trim();
  if (!rideId) throw new HttpsError("invalid-argument", "rideId প্রয়োজন।");

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  const rideRef = db.collection("rideBookings").doc(rideId);

  await db.runTransaction(async (tx) => {
    const snap = await tx.get(rideRef);
    if (!snap.exists) throw new HttpsError("not-found", "Ride পাওয়া যায়নি।");
    const ride = snap.data();
    if (ride.passengerId !== uid) throw new HttpsError("permission-denied", "শুধু সংশ্লিষ্ট যাত্রী OTP নিতে পারবেন।");
    if (ride.status !== "accepted" || !ride.driverId) throw new HttpsError("failed-precondition", "চালক Ride গ্রহণ করার পর OTP নেওয়া যাবে।");
    tx.update(rideRef, {
      completionOtpHash: hashOtp(code),
      completionOtpExpiresAt: Date.now() + 10 * 60 * 1000,
      completionOtpCreatedAt: FieldValue.serverTimestamp()
    });
  });

  return { otp: code, expiresInSeconds: 600, message: "OTP চালককে যাত্রা শেষ হওয়ার পর দিন।" };
});

/**
 * Driver completes an assigned ride using the passenger's OTP.
 * Unused distance fare is returned to the passenger wallet.
 * Platform commission is 5% of the actual fare; half is driver incentive and half is platform net income.
 */
exports.completeRideWithOtp = onCall(async (request) => {
  const driverId = await requireUser(request);
  const rideId = String(request.data?.rideId || "").trim();
  const otp = String(request.data?.otp || "").trim();
  const completedDistanceKm = Number(request.data?.completedDistanceKm);

  if (!rideId || !/^\d{6}$/.test(otp)) throw new HttpsError("invalid-argument", "Ride ID ও ৬ সংখ্যার OTP দিন।");
  if (!Number.isFinite(completedDistanceKm) || completedDistanceKm <= 0) throw new HttpsError("invalid-argument", "সম্পন্ন দূরত্ব সঠিকভাবে দিন।");

  const rideRef = db.collection("rideBookings").doc(rideId);
  let outcome;

  await db.runTransaction(async (tx) => {
    const settingsRef = db.collection("platformSettings").doc("rideCommission");
    const operationsRef = db.collection("platformSettings").doc("rideOperations");
    const [snap, settingsSnap, operationsSnap] = await Promise.all([
      tx.get(rideRef), tx.get(settingsRef), tx.get(operationsRef)
    ]);
    if (!snap.exists) throw new HttpsError("not-found", "Ride পাওয়া যায়নি।");
    const ride = snap.data();

    if (ride.driverId !== driverId) throw new HttpsError("permission-denied", "এই Ride আপনার নামে বরাদ্দ নয়।");
    if (ride.status !== "accepted") throw new HttpsError("failed-precondition", "শুধু accepted Ride সম্পন্ন করা যাবে।");
    if (!ride.completionOtpHash || ride.completionOtpHash !== hashOtp(otp)) throw new HttpsError("permission-denied", "OTP সঠিক নয়।");
    if (Number(ride.completionOtpExpiresAt || 0) < Date.now()) throw new HttpsError("deadline-exceeded", "OTP-এর মেয়াদ শেষ। নতুন OTP নিন।");

    const plannedKm = Number(ride.distanceKm);
    const estimatedFare = money(ride.estimatedFare);
    if (!Number.isFinite(plannedKm) || plannedKm <= 0 || completedDistanceKm > plannedKm + 0.01) {
      throw new HttpsError("invalid-argument", "সম্পন্ন দূরত্ব বুক করা দূরত্বের চেয়ে বেশি হতে পারবে না।");
    }

    const vehicle = ride.vehicleType;
    const operations = operationsSnap.exists ? operationsSnap.data() : {};
    const baseFare = vehicle === "bike"
      ? Number(operations.bikeBaseFare ?? 0)
      : vehicle === "car" ? Number(operations.carBaseFare ?? 0) : null;
    const perKm = vehicle === "bike"
      ? Number(operations.bikePerKm ?? 0)
      : vehicle === "car" ? Number(operations.carPerKm ?? 0) : null;
    if (baseFare === null || !Number.isFinite(baseFare) || baseFare <= 0 || !Number.isFinite(perKm) || perKm <= 0) {
      throw new HttpsError("failed-precondition", "Ride ভাড়ার সেটিংস সঠিক নয়।");
    }
    const minimumFare = Number(operations.minimumFare ?? 0);
    const surgeMultiplier = operations.surgeEnabled === true ? Number(operations.surgeMultiplier ?? 1) : 1;
    if (!Number.isFinite(minimumFare) || minimumFare < 0 || !Number.isFinite(surgeMultiplier) || surgeMultiplier < 1 || surgeMultiplier > 5) {
      throw new HttpsError("failed-precondition", "Minimum Fare বা Surge সেটিংস সঠিক নয়।");
    }
    const calculatedActualFare = Math.max(minimumFare, baseFare + completedDistanceKm * perKm) * surgeMultiplier;
    const actualFare = money(Math.min(estimatedFare, calculatedActualFare));
    const passengerRefund = money(Math.max(0, estimatedFare - actualFare));
    const configuredRates = settingsSnap.exists ? settingsSnap.data() : {};
    const savedCommissionRate = Number(configuredRates[vehicle] ?? 0.05);
    let split;
    try {
      split = calculateRideCommissionSplit(actualFare, savedCommissionRate);
    } catch (error) {
      throw new HttpsError("failed-precondition", "Ride কমিশন সেটিংস সঠিক নয়।");
    }
    const {
      commissionRate, commission, driverIncentive,
      customerDiscountReport, platformNetIncome, driverNet
    } = split;

    const passengerWalletRef = db.collection("passengerWallets").doc(ride.passengerId);
    const driverWalletRef = db.collection("driverWallets").doc(driverId);
    const passengerWalletSnap = await tx.get(passengerWalletRef);
    const driverWalletSnap = await tx.get(driverWalletRef);

    const passengerBalance = money(passengerWalletSnap.exists ? passengerWalletSnap.data().balance || 0 : 0);
    const driverBalance = money(driverWalletSnap.exists ? driverWalletSnap.data().balance || 0 : 0);

    tx.set(passengerWalletRef, {
      balance: money(passengerBalance + passengerRefund),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    tx.set(driverWalletRef, {
      balance: money(driverBalance + driverNet),
      totalEarnings: FieldValue.increment(driverNet),
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });

    tx.update(rideRef, {
      status: "completed",
      completedDistanceKm,
      actualFare,
      passengerRefund,
      platformCommission: commission,
      platformCommissionRate: commissionRate,
      customerDiscountReport,
      customerDiscountReportRate: commissionRate * 0.5,
      driverIncentive,
      driverIncentiveRate: commissionRate * 0.5,
      platformNetIncome,
      commissionPolicyVersion: "commission-split-v1",
      driverEarnings: driverNet,
      completedAt: FieldValue.serverTimestamp(),
      completionOtpHash: FieldValue.delete(),
      completionOtpExpiresAt: FieldValue.delete()
    });

    const ledgerRef = db.collection("walletTransactions").doc();
    tx.set(ledgerRef, {
      passengerId: ride.passengerId,
      driverId,
      rideId,
      type: "ride_settlement",
      fare: actualFare,
      passengerRefund,
      platformCommission: commission,
      platformCommissionRate: commissionRate,
      customerDiscountReport,
      customerDiscountReportRate: commissionRate * 0.5,
      driverIncentive,
      driverIncentiveRate: commissionRate * 0.5,
      platformNetIncome,
      commissionPolicyVersion: "commission-split-v1",
      driverEarnings: driverNet,
      ...buildMarketLedgerFields(ride),
      createdAt: FieldValue.serverTimestamp()
    });

    outcome = {
      actualFare, passengerRefund, commission, customerDiscountReport,
      driverIncentive, platformNetIncome, driverEarnings: driverNet
    };
  });

  return { success: true, ...outcome };
});

/**
 * Drivers choose either a 24-hour payout cycle or instant-withdrawal preference.
 * This stores the preference only; actual transfers require a configured provider API.
 */
/**
 * Super Admin-only passenger deposit review. Balance credit, request state,
 * immutable ledger entry and audit event commit atomically on the server.
 */
exports.reviewPassengerDeposit = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const requestId = String(request.data?.requestId || "").trim();
  const status = String(request.data?.status || "").trim();
  if (!requestId || requestId.includes("/") || requestId.length > 160 ||
      !["approved", "rejected"].includes(status)) {
    throw new HttpsError("invalid-argument", "Deposit Request ID অথবা Review status সঠিক নয়।");
  }

  const requestRef = db.collection("depositRequests").doc(requestId);
  const auditRef = db.collection("adminAuditLogs").doc();
  const ledgerRef = db.collection("walletTransactions").doc(requestId);
  let result;

  await db.runTransaction(async (tx) => {
    const requestSnap = await tx.get(requestRef);
    if (!requestSnap.exists) throw new HttpsError("not-found", "Deposit Request পাওয়া যায়নি।");
    const deposit = requestSnap.data() || {};
    if (deposit.status !== "pending") {
      throw new HttpsError("failed-precondition", "এই Deposit Request আগেই Review করা হয়েছে।");
    }
    const passengerId = String(deposit.passengerId || "");
    const amount = Number(deposit.amount);
    const method = String(deposit.method || "");
    const transactionId = String(deposit.transactionId || "");
    if (!passengerId || passengerId.includes("/") || !Number.isInteger(amount) ||
        amount < 10 || amount > 50000 ||
        !["bKash", "Nagad", "Rocket", "Bank"].includes(method) ||
        transactionId.length < 5 || transactionId.length > 100) {
      throw new HttpsError("failed-precondition", "Deposit Request-এর তথ্য যাচাই করা যায়নি।");
    }

    if (status === "approved") {
      const walletRef = db.collection("passengerWallets").doc(passengerId);
      const [walletSnap, ledgerSnap] = await Promise.all([tx.get(walletRef), tx.get(ledgerRef)]);
      if (ledgerSnap.exists) throw new HttpsError("already-exists", "এই Request-এর Ledger Entry আগে থেকেই আছে।");
      const oldBalance = Number(walletSnap.exists ? walletSnap.data()?.balance ?? 0 : 0);
      if (!Number.isFinite(oldBalance) || oldBalance < 0) {
        throw new HttpsError("failed-precondition", "Passenger Wallet-এর Balance সঠিক নয়।");
      }
      const newBalance = money(oldBalance + amount);
      tx.set(walletRef, { balance: newBalance, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
      tx.create(ledgerRef, {
        userId: passengerId, passengerId, type: "deposit", amount, method,
        transactionId, depositRequestId: requestId,
        createdAt: FieldValue.serverTimestamp()
      });
      result = { success: true, requestId, status, amount, balance: newBalance };
    } else {
      result = { success: true, requestId, status, amount: 0 };
    }

    tx.update(requestRef, {
      status, reviewedBy: actorUid, reviewedAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, {
      actorUid, action: "passenger_deposit_reviewed", targetId: requestId,
      targetUid: passengerId, status, amount: status === "approved" ? amount : 0,
      createdAt: FieldValue.serverTimestamp()
    });
  });

  return result;
});

/**
 * Super Admin-only Driver Payment recording. Server recomputes completed ride
 * earnings and prior payments, enforces outstanding due, and atomically writes
 * an idempotent payment record and audit event. It records an external payment;
 * it does not initiate a bank/mobile-money transfer.
 */
exports.recordDriverPayment = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const driverId = String(request.data?.driverId || "").trim();
  const amount = Number(request.data?.amount);
  const method = String(request.data?.method || "").trim();
  const reference = String(request.data?.reference || "").trim();
  const idempotencyKey = String(request.data?.idempotencyKey || "").trim();
  if (!driverId || driverId.includes("/") || driverId.length > 128 ||
      !Number.isFinite(amount) || amount <= 0 || amount > 10000000 ||
      Math.round(amount * 100) !== amount * 100 ||
      !["bKash", "Nagad", "Rocket", "Bank", "Cash", "Other"].includes(method) ||
      reference.length < 2 || reference.length > 120 ||
      !/^[a-f0-9-]{16,64}$/i.test(idempotencyKey)) {
    throw new HttpsError("invalid-argument", "Driver, Amount, Method, Reference ও Payment Key সঠিকভাবে দিন।");
  }
  const driverRef = db.collection("driverApplications").doc(driverId);
  const rideQuery = db.collection("rideBookings").where("driverId", "==", driverId).where("status", "==", "completed");
  const paymentQuery = db.collection("driverPayments").where("driverId", "==", driverId);
  const paymentRef = db.collection("driverPayments").doc("admin_" + idempotencyKey);
  const auditRef = db.collection("adminAuditLogs").doc();
  const settingsRef = db.collection("platformSettings").doc("rideCommission");
  let result;
  await db.runTransaction(async (tx) => {
    const referenceQuery = reference.toUpperCase() === "N/A" ? null :
      db.collection("driverPayments").where("reference", "==", reference).limit(1);
    const reads = [tx.get(driverRef), tx.get(rideQuery), tx.get(paymentQuery), tx.get(paymentRef), tx.get(settingsRef)];
    if (referenceQuery) reads.push(tx.get(referenceQuery));
    const [driverSnap, ridesSnap, paymentsSnap, existingPaymentSnap, settingsSnap, duplicateReferenceSnap] = await Promise.all(reads);
    if (!driverSnap.exists || driverSnap.data()?.status !== "approved") {
      throw new HttpsError("failed-precondition", "অনুমোদিত Driver পাওয়া যায়নি।");
    }
    if (existingPaymentSnap.exists) throw new HttpsError("already-exists", "এই Payment ইতিমধ্যে সংরক্ষিত হয়েছে।");
    if (duplicateReferenceSnap?.size) throw new HttpsError("already-exists", "এই Transaction Reference আগে ব্যবহার করা হয়েছে।");
    const rates = settingsSnap.exists ? settingsSnap.data() : {};
    let earnings = 0;
    for (const rideDoc of ridesSnap.docs) {
      const ride = rideDoc.data();
      const fare = Number(ride.actualFare ?? ride.estimatedFare ?? 0);
      if (!Number.isFinite(fare) || fare < 0) throw new HttpsError("failed-precondition", "Completed Ride-এর Fare সঠিক নয়।");
      const configured = Number(rates[ride.vehicleType]);
      const rate = Number.isFinite(configured) && configured >= 0.05 && configured <= 0.5 ? configured : 0.05;
      const driverEarnings = Number(ride.driverEarnings ?? (fare * (1 - rate) + (fare * rate * 0.5)));
      if (!Number.isFinite(driverEarnings) || driverEarnings < 0) throw new HttpsError("failed-precondition", "Driver Earnings যাচাই করা যায়নি।");
      earnings += driverEarnings;
    }
    const paid = paymentsSnap.docs.reduce((sum, item) => sum + Number(item.data().amount || 0), 0);
    if (!Number.isFinite(paid) || paid < 0) throw new HttpsError("failed-precondition", "আগের Payment হিসাব সঠিক নয়।");
    const due = Math.round((earnings - paid) * 100) / 100;
    if (!Number.isFinite(due)) throw new HttpsError("failed-precondition", "Driver due হিসাব সঠিক নয়।");
    if (due <= 0 || amount > due + 0.001) {
      throw new HttpsError("failed-precondition", "Payment বকেয়ার বেশি হতে পারবে না। বর্তমান বকেয়া ৳" + Math.max(0, due).toFixed(2));
    }
    const driverName = String(driverSnap.data().fullName || "Driver").slice(0, 100);
    tx.create(paymentRef, {
      driverId, driverName, amount: money(amount), method, reference,
      paidAt: FieldValue.serverTimestamp(), recordedBy: actorUid,
      createdAt: FieldValue.serverTimestamp(), idempotencyKey
    });
    tx.create(auditRef, {
      actorUid, action: "driver_payment_recorded", targetId: paymentRef.id,
      targetUid: driverId, amount: money(amount), method, reference,
      createdAt: FieldValue.serverTimestamp()
    });
    result = { success: true, paymentId: paymentRef.id, driverId, amount: money(amount), remainingDue: money(due - amount) };
  });
  return result;
});

exports.setDriverPayoutPreference = onCall(async (request) => {
  const uid = await requireUser(request);
  const preference = String(request.data?.preference || "").trim();
  const method = String(request.data?.method || "").trim().toLowerCase();
  const accountNumber = String(request.data?.accountNumber || "").trim();
  if (!["daily_24h", "instant"].includes(preference)) {
    throw new HttpsError("invalid-argument", "২৪ ঘণ্টা অথবা Instant Withdrawal নির্বাচন করুন।");
  }
  if (!["bkash", "nagad", "rocket", "bank"].includes(method)
      || accountNumber.length < 5 || accountNumber.length > 80) {
    throw new HttpsError("invalid-argument", "সঠিক পেমেন্ট মাধ্যম ও অ্যাকাউন্ট নম্বর দিন।");
  }
  const profile = await db.collection("driverApplications").doc(uid).get();
  if (!profile.exists || profile.data().status !== "approved") {
    throw new HttpsError("permission-denied", "অনুমোদিত Driver অ্যাকাউন্ট প্রয়োজন।");
  }
  await db.collection("driverPayoutPreferences").doc(uid).set({
    driverId: uid,
    preference,
    method,
    accountNumber,
    updatedAt: FieldValue.serverTimestamp(),
    status: "saved"
  }, { merge: true });
  return { success: true, preference, method };
});

/**
 * Creates a withdrawal request. It does not send money automatically:
 * an administrator must review and pay it through the selected provider.
 * Driver withdrawals have no mandatory flat fee; passenger withdrawals
 * retain the existing BDT 5 fee until a separate passenger policy is approved.
 */
exports.requestWalletWithdrawal = onCall(async (request) => {
  const uid = await requireUser(request);
  const rawAmount = Number(request.data?.amount);
  const amount = money(rawAmount);
  const method = String(request.data?.method || "").trim().toLowerCase();
  const accountNumber = String(request.data?.accountNumber || "").trim();
  const walletType = String(request.data?.walletType || "passenger").trim();
  const idempotencyKey = String(request.data?.idempotencyKey || "").trim();

  const methods = ["bkash", "nagad", "rocket", "bank"];
  if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 10000000 ||
      Math.round(rawAmount * 100) !== rawAmount * 100 ||
      !methods.includes(method) || accountNumber.length < 5 || accountNumber.length > 80 ||
      !/^[a-f0-9-]{16,64}$/i.test(idempotencyKey)) {
    throw new HttpsError("invalid-argument", "টাকার পরিমাণ, পেমেন্ট মাধ্যম, অ্যাকাউন্ট নম্বর ও Request Key সঠিকভাবে দিন।");
  }
  if (!["passenger", "driver"].includes(walletType)) throw new HttpsError("invalid-argument", "অবৈধ walletType।");

  const requestId = "withdrawal_" + uid + "_" + idempotencyKey;
  const requestRef = db.collection("withdrawalRequests").doc(requestId);
  const walletRef = db.collection(walletType === "driver" ? "driverWallets" : "passengerWallets").doc(uid);
  const ledgerRef = db.collection("walletTransactions").doc("withdrawal_request_" + requestId);
  const fee = walletType === "driver" ? 0 : 5;
  const totalDebit = money(amount + fee);

  await db.runTransaction(async (tx) => {
    const reads = [tx.get(requestRef), tx.get(walletRef)];
    let profileRef = null;
    if (walletType === "driver") {
      profileRef = db.collection("driverApplications").doc(uid);
      reads.push(tx.get(profileRef));
      reads.push(tx.get(db.collection("driverPayoutPreferences").doc(uid)));
    }
    const snapshots = await Promise.all(reads);
    const [existingRequestSnap, walletSnap] = snapshots;
    if (existingRequestSnap.exists) {
      const previous = existingRequestSnap.data() || {};
      if (previous.userId !== uid || previous.walletType !== walletType ||
          Number(previous.amount) !== amount || previous.method !== method ||
          previous.accountNumber !== accountNumber) {
        throw new HttpsError("already-exists", "এই Request Key অন্য Withdrawal-এর জন্য ব্যবহার হয়েছে।");
      }
      return;
    }

    if (walletType === "driver") {
      const driverSnap = snapshots[2];
      const preferenceSnap = snapshots[3];
      if (!driverSnap.exists || driverSnap.data()?.status !== "approved") {
        throw new HttpsError("permission-denied", "অনুমোদিত Driver অ্যাকাউন্ট প্রয়োজন।");
      }
      if (!preferenceSnap.exists) {
        throw new HttpsError("failed-precondition", "আগে Driver Wallet-এ নিজের Payout Preference সংরক্ষণ করুন।");
      }
      const preference = preferenceSnap.data() || {};
      if (preference.status !== "saved" || preference.method !== method ||
          preference.accountNumber !== accountNumber) {
        throw new HttpsError("failed-precondition", "Withdrawal-এর মাধ্যম ও Account অবশ্যই সংরক্ষিত Payout Preference-এর সঙ্গে মিলতে হবে।");
      }
    }

    if (!walletSnap.exists) throw new HttpsError("failed-precondition", "Wallet পাওয়া যায়নি।");
    const balance = money(walletSnap.data().balance || 0);
    if (balance < totalDebit) {
      throw new HttpsError("failed-precondition", fee > 0
        ? "উত্তোলনের টাকা ও ৫ টাকা চার্জ দেওয়ার মতো পর্যাপ্ত ব্যালেন্স নেই।"
        : "উত্তোলনের জন্য পর্যাপ্ত ব্যালেন্স নেই।");
    }

    tx.update(walletRef, {
      balance: money(balance - totalDebit),
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(requestRef, {
      userId: uid,
      walletType,
      amount,
      fee,
      totalDebited: totalDebit,
      method,
      accountNumber,
      idempotencyKey,
      status: "pending",
      createdAt: FieldValue.serverTimestamp()
    });
    tx.create(ledgerRef, {
      userId: uid,
      ...(walletType === "driver" ? { driverId: uid } : { passengerId: uid }),
      walletType,
      type: "withdrawal_requested",
      amount,
      fee,
      totalDebited: totalDebit,
      withdrawalRequestId: requestRef.id,
      idempotencyKey,
      createdAt: FieldValue.serverTimestamp()
    });
  });

  return { success: true, withdrawalRequestId: requestRef.id, amount, fee, totalDebited: totalDebit, status: "pending" };
});


/**
 * Super Admin-only withdrawal review.
 * "paid" marks an already-executed external payout as paid; it does not
 * transfer money. "rejected" atomically refunds the previously debited wallet
 * amount and closes the request. Repeated transitions are rejected.
 */
exports.reviewDriverWithdrawal = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const requestId = String(request.data?.requestId || "").trim();
  const decision = String(request.data?.decision || "").trim();
  const payoutReference = String(request.data?.payoutReference || "").trim();

  if (!requestId || requestId.includes("/") || requestId.length > 160 ||
      !["paid", "rejected"].includes(decision) ||
      (decision === "paid" && (payoutReference.length < 2 || payoutReference.length > 120))) {
    throw new HttpsError("invalid-argument", "Withdrawal Request ID, সিদ্ধান্ত ও Payout Reference সঠিকভাবে দিন।");
  }

  const requestRef = db.collection("withdrawalRequests").doc(requestId);
  const payoutReferenceRef = decision === "paid"
    ? db.collection("withdrawalPayoutReferences").doc(crypto.createHash("sha256").update(payoutReference).digest("hex"))
    : null;
  const auditRef = db.collection("adminAuditLogs").doc();
  let result;

  await db.runTransaction(async (tx) => {
    const requestReads = [tx.get(requestRef)];
    if (decision === "paid") {
      requestReads.push(
        tx.get(db.collection("withdrawalRequests").where("payoutReference", "==", payoutReference).limit(1)),
        tx.get(payoutReferenceRef)
      );
    }
    const [requestSnap, duplicatePayoutReferenceSnap, payoutReferenceLockSnap] = await Promise.all(requestReads);
    if (!requestSnap.exists) throw new HttpsError("not-found", "Withdrawal Request পাওয়া যায়নি।");
    if (duplicatePayoutReferenceSnap?.size ||
        (payoutReferenceLockSnap?.exists && payoutReferenceLockSnap.data()?.withdrawalRequestId !== requestId)) {
      throw new HttpsError("already-exists", "এই External Payout Reference আগে ব্যবহার করা হয়েছে।");
    }
    const withdrawal = requestSnap.data() || {};
    if (withdrawal.status !== "pending") {
      throw new HttpsError("failed-precondition", "এই Withdrawal Request আগেই Review করা হয়েছে।");
    }

    const normalizedWithdrawal = normalizeWithdrawalReviewRecord(withdrawal);
    if (!normalizedWithdrawal) {
      throw new HttpsError("failed-precondition", "Withdrawal Request-এর তথ্য বা নির্ধারিত Fee যাচাই করা যায়নি।");
    }
    const { userId, walletType, amount, fee, totalDebited, method, accountNumber } = normalizedWithdrawal;
    if (walletType === "driver") {
      const driverSnap = await tx.get(db.collection("driverApplications").doc(userId));
      if (!driverSnap.exists || driverSnap.data()?.status !== "approved") {
        throw new HttpsError("failed-precondition", "Withdrawal-এর Driver অ্যাকাউন্ট আর অনুমোদিত নেই।");
      }
    }

    if (decision === "paid") {
      tx.create(payoutReferenceRef, {
        payoutReference,
        withdrawalRequestId: requestId,
        createdBy: actorUid,
        createdAt: FieldValue.serverTimestamp()
      });
      tx.update(requestRef, {
        status: "paid",
        reviewedBy: actorUid,
        reviewedAt: FieldValue.serverTimestamp(),
        payoutReference,
        paidAt: FieldValue.serverTimestamp()
      });
      tx.create(auditRef, {
        actorUid,
        action: "withdrawal_marked_paid",
        targetId: requestId,
        targetUid: userId,
        walletType,
        amount,
        totalDebited,
        method,
        payoutReference,
        createdAt: FieldValue.serverTimestamp()
      });
      result = { success: true, withdrawalRequestId: requestId, status: "paid", amount, totalDebited };
      return;
    }

    const walletRef = db.collection(walletType === "driver" ? "driverWallets" : "passengerWallets").doc(userId);
    const walletSnap = await tx.get(walletRef);
    if (!walletSnap.exists) throw new HttpsError("failed-precondition", "Refund-এর Wallet পাওয়া যায়নি।");
    const balance = money(walletSnap.data()?.balance || 0);
    tx.update(walletRef, {
      balance: money(balance + totalDebited),
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.update(requestRef, {
      status: "rejected",
      reviewedBy: actorUid,
      reviewedAt: FieldValue.serverTimestamp(),
      rejectionReason: String(request.data?.reason || "Rejected by Super Admin").slice(0, 300)
    });
    const refundLedgerRef = db.collection("walletTransactions").doc("withdrawal_refund_" + requestId);
    tx.create(refundLedgerRef, {
      userId,
      ...(walletType === "driver" ? { driverId: userId } : { passengerId: userId }),
      walletType,
      type: "withdrawal_refund",
      amount: totalDebited,
      withdrawalRequestId: requestId,
      createdAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, {
      actorUid,
      action: "withdrawal_rejected_refunded",
      targetId: requestId,
      targetUid: userId,
      walletType,
      amount,
      totalDebited,
      method,
      createdAt: FieldValue.serverTimestamp()
    });
    result = { success: true, withdrawalRequestId: requestId, status: "rejected", refunded: totalDebited };
  });

  return result;
});



/**
 * Creates Parcel and Business Delivery orders only after resolving the pickup
 * GPS point against the server-owned Country/Service/Area Registry.
 * Client-supplied country/service/area identifiers are deliberately ignored.
 */
async function createScopedDeliveryOrder(uid, serviceKey, collectionName, payload) {
  await assertPlatformServiceEnabled(serviceKey);
  const latitude = Number(payload.pickupLat);
  const longitude = Number(payload.pickupLng);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    throw new HttpsError("invalid-argument", "Pickup-এর GPS Location প্রয়োজন।");
  }
  const orderRef = db.collection(collectionName).doc();
  let market;
  await db.runTransaction(async (tx) => {
    const loaded = await readCountryRegistry(tx, db);
    if (!loaded.exists || loaded.valid === false) throw new HttpsError("failed-precondition", "সার্ভিস এলাকার Registry এখনো প্রস্তুত নয়।");
    market = resolveOrderMarketForPoint(loaded.registry, serviceKey, latitude, longitude);
    if (!market.allowed) throw new HttpsError("failed-precondition", "এই Pickup Location-এ সার্ভিস চালু নেই (" + market.reason + ")।");
    tx.create(orderRef, {
      ...payload.order,
      customerId: uid,
      pickupLat: latitude,
      pickupLng: longitude,
      countryCode: market.countryCode,
      serviceKey: market.serviceKey,
      serviceAreaId: market.serviceAreaId,
      currencyCode: market.currencyCode,
      marketMetadataVersion: market.marketMetadataVersion,
      marketMetadataSource: market.marketMetadataSource,
      marketMetadataResolvedAt: FieldValue.serverTimestamp(),
      status: "pending",
      assignedRiderId: null,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
  });
  return { success: true, orderId: orderRef.id, countryCode: market.countryCode,
    serviceKey: market.serviceKey, serviceAreaId: market.serviceAreaId, currencyCode: market.currencyCode };
}

exports.placeParcelOrder = onCall(async (request) => {
  const uid = await requireUser(request);
  const p = request.data || {};
  const pickupAddress = String(p.pickupAddress || "").trim();
  const deliveryAddress = String(p.deliveryAddress || "").trim();
  const receiverName = String(p.receiverName || "").trim();
  const receiverPhone = String(p.receiverPhone || "").trim();
  const parcelDescription = String(p.parcelDescription || "").trim();
  if (pickupAddress.length < 4 || pickupAddress.length > 500 ||
      deliveryAddress.length < 4 || deliveryAddress.length > 500 ||
      receiverName.length < 2 || receiverName.length > 120 ||
      !/^01[3-9][0-9]{8}$/.test(receiverPhone) ||
      parcelDescription.length < 2 || parcelDescription.length > 300) {
    throw new HttpsError("invalid-argument", "Parcel-এর তথ্য সঠিকভাবে পূরণ করুন।");
  }
  const profileSnap = await db.collection("passengerProfiles").doc(uid).get();
  const profile = profileSnap.exists ? profileSnap.data() : {};
  return createScopedDeliveryOrder(uid, "parcel", "parcelOrders", {
    pickupLat: p.pickupLat, pickupLng: p.pickupLng,
    order: {
      customerName: String(profile.fullName || request.auth.token.name || "Customer").slice(0, 120),
      customerPhone: String(profile.phone || "").slice(0, 20),
      pickupAddress, deliveryAddress, receiverName, receiverPhone, parcelDescription
    }
  });
});

exports.placeBusinessDeliveryOrder = onCall(async (request) => {
  const uid = await requireUser(request);
  const p = request.data || {};
  const businessName = String(p.businessName || "").trim();
  const contactName = String(p.contactName || "").trim();
  const contactPhone = String(p.contactPhone || "").trim();
  const pickupAddress = String(p.pickupAddress || "").trim();
  const deliveryAddress = String(p.deliveryAddress || "").trim();
  const productDescription = String(p.productDescription || "").trim();
  if (businessName.length < 2 || businessName.length > 160 ||
      contactName.length < 2 || contactName.length > 120 ||
      !/^01[3-9][0-9]{8}$/.test(contactPhone) ||
      pickupAddress.length < 4 || pickupAddress.length > 500 ||
      deliveryAddress.length < 4 || deliveryAddress.length > 500 ||
      productDescription.length < 2 || productDescription.length > 300) {
    throw new HttpsError("invalid-argument", "Business Delivery-এর তথ্য সঠিকভাবে পূরণ করুন।");
  }
  return createScopedDeliveryOrder(uid, "business_delivery", "businessDeliveryOrders", {
    pickupLat: p.pickupLat, pickupLng: p.pickupLng,
    order: { businessName, contactName, contactPhone, pickupAddress, deliveryAddress, productDescription }
  });
});

/**
 * FOOD DELIVERY: Merchant accepts a pending order.
 * A fixed BDT 1 fee is deducted once, atomically with the order update.
 */
exports.acceptFoodOrder = onCall(async (request) => {
  const uid = await requireUser(request);
  await assertPlatformServiceEnabled("food");
  const orderId = String(request.data?.orderId || "").trim();
  if (!orderId || orderId.includes("/")) {
    throw new HttpsError("invalid-argument", "সঠিক orderId দিন।");
  }

  const orderRef = db.collection("foodOrders").doc(orderId);
  const profileRef = db.collection("merchantProfiles").doc(uid);
  const walletRef = db.collection("merchantWallets").doc(uid);
  const feeId = crypto.createHash("sha256").update("merchant_accept:" + orderId).digest("hex");
  const feeRef = db.collection("foodWalletTransactions").doc(feeId);
  let result;

  await db.runTransaction(async (tx) => {
    const [orderSnap, profileSnap, walletSnap, feeSnap] = await Promise.all([
      tx.get(orderRef), tx.get(profileRef), tx.get(walletRef), tx.get(feeRef)
    ]);
    if (!orderSnap.exists) throw new HttpsError("not-found", "অর্ডার পাওয়া যায়নি।");
    if (!profileSnap.exists || profileSnap.data().role !== "merchant" || profileSnap.data().status !== "approved") {
      throw new HttpsError("permission-denied", "অনুমোদিত Merchant অ্যাকাউন্ট প্রয়োজন।");
    }
    const order = orderSnap.data();
    assertFoodOrderWithinServiceDistance(order);
    if (order.merchantId !== uid) throw new HttpsError("permission-denied", "এই অর্ডার আপনার Merchant অ্যাকাউন্টের নয়।");

    if (order.merchantAcceptedAt || feeSnap.exists) {
      result = { success: true, alreadyAccepted: true, fee: 1 };
      return;
    }
    if (order.status !== "pending") {
      throw new HttpsError("failed-precondition", "শুধু pending অর্ডার গ্রহণ করা যাবে।");
    }
    if (!walletSnap.exists) throw new HttpsError("failed-precondition", "Merchant Wallet পাওয়া যায়নি।");
    const balance = Number(walletSnap.data().balance);
    if (!Number.isFinite(balance) || balance < 1) {
      throw new HttpsError("failed-precondition", "অর্ডার গ্রহণের জন্য Wallet-এ কমপক্ষে ৳১ থাকতে হবে।");
    }

    tx.update(walletRef, {
      balance: Math.round((balance - 1) * 100) / 100,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.update(orderRef, {
      status: "accepted",
      merchantAcceptedAt: FieldValue.serverTimestamp(),
      merchantAcceptedBy: uid,
      merchantAcceptanceFee: 1,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(feeRef, {
      ownerId: uid,
      ownerRole: "merchant",
      orderId,
      type: "merchant_acceptance_fee",
      amount: 1,
      currency: order.currencyCode || "BDT",
      ...buildMarketLedgerFields(order),
      createdAt: FieldValue.serverTimestamp()
    });
    tx.create(db.collection("foodOrderEvents").doc(), {
      orderId,
      actorUid: uid,
      actorRole: "merchant",
      event: "merchant_accepted",
      fee: 1,
      createdAt: FieldValue.serverTimestamp()
    });
    result = { success: true, alreadyAccepted: false, fee: 1, balance: Math.round((balance - 1) * 100) / 100 };
  });

  return result;
});

/**
 * FOOD DELIVERY: An approved merchant assigns an approved Food Rider.
 * Assignment itself does not charge the rider; the BDT 1 fee is charged
 * only when that rider accepts the assignment.
 */
exports.assignFoodRider = onCall(async (request) => {
  const uid = await requireUser(request);
  await assertPlatformServiceEnabled("food_delivery");
  const orderId = String(request.data?.orderId || "").trim();
  const riderId = String(request.data?.riderId || "").trim();
  if (!orderId || orderId.includes("/") || !riderId || riderId.includes("/")) {
    throw new HttpsError("invalid-argument", "সঠিক orderId ও riderId দিন।");
  }

  const orderRef = db.collection("foodOrders").doc(orderId);
  const merchantRef = db.collection("merchantProfiles").doc(uid);
  const riderRef = db.collection("foodRiderProfiles").doc(riderId);

  await db.runTransaction(async (tx) => {
    const [orderSnap, merchantSnap, riderSnap] = await Promise.all([
      tx.get(orderRef), tx.get(merchantRef), tx.get(riderRef)
    ]);
    if (!orderSnap.exists) throw new HttpsError("not-found", "অর্ডার পাওয়া যায়নি।");
    if (!merchantSnap.exists || merchantSnap.data().role !== "merchant" || merchantSnap.data().status !== "approved") {
      throw new HttpsError("permission-denied", "অনুমোদিত Merchant অ্যাকাউন্ট প্রয়োজন।");
    }
    if (!riderSnap.exists || riderSnap.data().role !== "food_rider" || riderSnap.data().status !== "approved") {
      throw new HttpsError("failed-precondition", "নির্বাচিত Food Rider অনুমোদিত নন।");
    }
    const order = orderSnap.data();
    assertFoodOrderWithinServiceDistance(order);
    if (order.merchantId !== uid) throw new HttpsError("permission-denied", "এই অর্ডার আপনার Merchant অ্যাকাউন্টের নয়।");
    if (!order.merchantAcceptedAt || order.status !== "ready") {
      throw new HttpsError("failed-precondition", "অর্ডার ready হওয়ার পরই Rider বরাদ্দ করা যাবে।");
    }
    if (order.riderAcceptedAt) throw new HttpsError("failed-precondition", "Rider ইতিমধ্যে অর্ডার গ্রহণ করেছেন।");

    tx.update(orderRef, {
      assignedRiderId: riderId,
      riderAssignedAt: FieldValue.serverTimestamp(),
      status: "rider_assigned",
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(db.collection("foodOrderEvents").doc(), {
      orderId,
      actorUid: uid,
      actorRole: "merchant",
      event: "rider_assigned",
      assignedRiderId: riderId,
      createdAt: FieldValue.serverTimestamp()
    });
  });

  return { success: true, orderId, assignedRiderId: riderId };
});

/**
 * FOOD DELIVERY: Only the specifically assigned, approved rider can accept.
 * The BDT 1 rider fee is deducted exactly once in the same transaction.
 */
exports.acceptFoodDeliveryAssignment = onCall(async (request) => {
  const uid = await requireUser(request);
  await assertPlatformServiceEnabled("food_delivery");
  const orderId = String(request.data?.orderId || "").trim();
  if (!orderId || orderId.includes("/")) {
    throw new HttpsError("invalid-argument", "সঠিক orderId দিন।");
  }

  const orderRef = db.collection("foodOrders").doc(orderId);
  const profileRef = db.collection("foodRiderProfiles").doc(uid);
  const walletRef = db.collection("foodRiderWallets").doc(uid);
  const feeId = crypto.createHash("sha256").update("rider_accept:" + orderId + ":" + uid).digest("hex");
  const feeRef = db.collection("foodWalletTransactions").doc(feeId);
  let result;

  await db.runTransaction(async (tx) => {
    const [orderSnap, profileSnap, walletSnap, feeSnap] = await Promise.all([
      tx.get(orderRef), tx.get(profileRef), tx.get(walletRef), tx.get(feeRef)
    ]);
    if (!orderSnap.exists) throw new HttpsError("not-found", "অর্ডার পাওয়া যায়নি।");
    if (!profileSnap.exists || profileSnap.data().role !== "food_rider" || profileSnap.data().status !== "approved") {
      throw new HttpsError("permission-denied", "অনুমোদিত Food Rider অ্যাকাউন্ট প্রয়োজন।");
    }
    const order = orderSnap.data();
    assertFoodOrderWithinServiceDistance(order);
    if (order.assignedRiderId !== uid) throw new HttpsError("permission-denied", "এই ডেলিভারি আপনার নামে বরাদ্দ নয়।");

    if (order.riderAcceptedAt || feeSnap.exists) {
      result = { success: true, alreadyAccepted: true, fee: 1 };
      return;
    }
    if (!order.merchantAcceptedAt || !["ready", "rider_assigned"].includes(order.status)) {
      throw new HttpsError("failed-precondition", "Merchant-এর প্রস্তুত করা ও বরাদ্দকৃত অর্ডার গ্রহণ করা যাবে।");
    }
    if (!walletSnap.exists) throw new HttpsError("failed-precondition", "Food Rider Wallet পাওয়া যায়নি।");
    const balance = Number(walletSnap.data().balance);
    if (!Number.isFinite(balance) || balance < 1) {
      throw new HttpsError("failed-precondition", "ডেলিভারি গ্রহণের জন্য Wallet-এ কমপক্ষে ৳১ থাকতে হবে।");
    }

    tx.update(walletRef, {
      balance: Math.round((balance - 1) * 100) / 100,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.update(orderRef, {
      riderId: uid,
      riderAcceptedAt: FieldValue.serverTimestamp(),
      riderAcceptanceFee: 1,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(feeRef, {
      ownerId: uid,
      ownerRole: "food_rider",
      orderId,
      type: "rider_acceptance_fee",
      amount: 1,
      currency: order.currencyCode || "BDT",
      ...(order.marketMetadataVersion === 1 && order.marketMetadataSource === "server_registry" ? {
        countryCode: order.countryCode,
        serviceKey: order.serviceKey,
        deliveryServiceKey: order.deliveryServiceKey || "food_delivery",
        serviceAreaId: order.serviceAreaId,
        currencyCode: order.currencyCode,
        marketMetadataVersion: 1,
        marketMetadataSource: "server_registry",
        marketMetadataResolvedAt: FieldValue.serverTimestamp()
      } : {}),
      createdAt: FieldValue.serverTimestamp()
    });
    tx.create(db.collection("foodOrderEvents").doc(), {
      orderId,
      actorUid: uid,
      actorRole: "food_rider",
      event: "rider_accepted",
      fee: 1,
      createdAt: FieldValue.serverTimestamp()
    });
    result = { success: true, alreadyAccepted: false, fee: 1, balance: Math.round((balance - 1) * 100) / 100 };
  });

  return result;
});


/**
 * FOOD DELIVERY: Merchant advances an accepted order through preparation.
 * Client-side direct order writes remain denied by Firestore Rules.
 */
exports.updateFoodOrderPreparationStatus = onCall(async (request) => {
  const uid = await requireUser(request);
  const orderId = String(request.data?.orderId || "").trim();
  const nextStatus = String(request.data?.status || "").trim();
  if (!orderId || orderId.includes("/") || !["preparing", "ready"].includes(nextStatus)) {
    throw new HttpsError("invalid-argument", "সঠিক orderId এবং preparing/ready status দিন।");
  }

  const orderRef = db.collection("foodOrders").doc(orderId);
  const merchantRef = db.collection("merchantProfiles").doc(uid);

  await db.runTransaction(async (tx) => {
    const [orderSnap, merchantSnap] = await Promise.all([tx.get(orderRef), tx.get(merchantRef)]);
    if (!orderSnap.exists) throw new HttpsError("not-found", "অর্ডার পাওয়া যায়নি।");
    if (!merchantSnap.exists || merchantSnap.data().role !== "merchant" || merchantSnap.data().status !== "approved") {
      throw new HttpsError("permission-denied", "অনুমোদিত Merchant অ্যাকাউন্ট প্রয়োজন।");
    }
    const order = orderSnap.data();
    if (order.merchantId !== uid) throw new HttpsError("permission-denied", "এই অর্ডার আপনার Merchant অ্যাকাউন্টের নয়।");
    const allowed = (order.status === "accepted" && nextStatus === "preparing")
      || (order.status === "preparing" && nextStatus === "ready");
    if (!allowed) throw new HttpsError("failed-precondition", "অর্ডারের বর্তমান অবস্থায় এই পরিবর্তন করা যাবে না।");

    tx.update(orderRef, {
      status: nextStatus,
      updatedAt: FieldValue.serverTimestamp(),
      ...(nextStatus === "ready" ? { readyAt: FieldValue.serverTimestamp() } : {})
    });
    tx.create(db.collection("foodOrderEvents").doc(), {
      orderId,
      actorUid: uid,
      actorRole: "merchant",
      event: nextStatus,
      createdAt: FieldValue.serverTimestamp()
    });
  });

  return { success: true, orderId, status: nextStatus };
});


/**
 * Merchant creates or updates a food menu item.
 * Menu writes are server-only; price and ownership are never trusted from clients.
 */
exports.saveFoodMenuItem = onCall(async (request) => {
  const uid = await requireUser(request);
  const itemId = String(request.data?.itemId || "").trim();
  const itemName = String(request.data?.itemName || "").trim();
  const description = String(request.data?.description || "").trim();
  const price = money(request.data?.price);
  const available = request.data?.available !== false;

  if (!itemName || itemName.length > 100 || description.length > 500 || price <= 0 || price > 100000) {
    throw new HttpsError("invalid-argument", "খাবারের নাম, বিবরণ ও মূল্য সঠিকভাবে দিন।");
  }
  if (itemId && (itemId.includes("/") || itemId.length > 100)) {
    throw new HttpsError("invalid-argument", "অবৈধ menu item ID।");
  }

  const profileRef = db.collection("merchantProfiles").doc(uid);
  const menuRef = itemId ? db.collection("foodMenuItems").doc(itemId) : db.collection("foodMenuItems").doc();
  await db.runTransaction(async (tx) => {
    const profileSnap = await tx.get(profileRef);
    if (!profileSnap.exists || profileSnap.data().role !== "merchant" || profileSnap.data().status !== "approved") {
      throw new HttpsError("permission-denied", "অনুমোদিত Merchant অ্যাকাউন্ট প্রয়োজন।");
    }
    if (itemId) {
      const existing = await tx.get(menuRef);
      if (!existing.exists || existing.data().merchantId !== uid) {
        throw new HttpsError("permission-denied", "এই Menu Item আপনার নয়।");
      }
    }
    const profile = profileSnap.data();
    tx.set(menuRef, {
      merchantId: uid,
      merchantName: profile.businessName,
      itemName,
      description,
      price,
      available,
      updatedAt: FieldValue.serverTimestamp(),
      ...(itemId ? {} : { createdAt: FieldValue.serverTimestamp() })
    }, { merge: true });
  });

  return { success: true, itemId: menuRef.id };
});

/**
 * Customer places an order from one merchant's currently available menu.
 * Prices and merchant ownership are read from Firestore in the transaction.
 * The order is pending; no service charge is marked as paid here.
 */
exports.placeFoodOrder = onCall(async (request) => {
  const uid = await requireUser(request);
  await assertPlatformServiceEnabled("food");
  const merchantId = String(request.data?.merchantId || "").trim();
  const deliveryAddress = String(request.data?.deliveryAddress || "").trim();
  const customerPhone = String(request.data?.customerPhone || "").trim();
  const rawItems = request.data?.items;
  const deliveryLat = Number(request.data?.deliveryLat);
  const deliveryLng = Number(request.data?.deliveryLng);

  if (!merchantId || merchantId.includes("/") || !deliveryAddress || deliveryAddress.length > 500
      || !/^01[3-9][0-9]{8}$/.test(customerPhone) || !Number.isFinite(deliveryLat)
      || deliveryLat < -90 || deliveryLat > 90 || !Number.isFinite(deliveryLng)
      || deliveryLng < -180 || deliveryLng > 180 || !Array.isArray(rawItems)
      || rawItems.length < 1 || rawItems.length > 20) {
    throw new HttpsError("invalid-argument", "ডেলিভারি ঠিকানা, ফোন নম্বর ও খাবারের তালিকা সঠিকভাবে দিন।");
  }

  const normalized = [];
  const seen = new Set();
  for (const item of rawItems) {
    const itemId = String(item?.itemId || "").trim();
    const quantity = Number(item?.quantity);
    if (!itemId || itemId.includes("/") || !Number.isInteger(quantity) || quantity < 1 || quantity > 20 || seen.has(itemId)) {
      throw new HttpsError("invalid-argument", "কার্টে খাবারের তথ্য সঠিক নয়।");
    }
    seen.add(itemId);
    normalized.push({ itemId, quantity });
  }

  const customerRef = db.collection("foodCustomerProfiles").doc(uid);
  const merchantRef = db.collection("merchantProfiles").doc(merchantId);
  const merchantBeforeOrder = await merchantRef.get();
  if (!merchantBeforeOrder.exists || merchantBeforeOrder.data().role !== "merchant" ||
      merchantBeforeOrder.data().status !== "approved") {
    throw new HttpsError("failed-precondition", "এই Merchant বর্তমানে অর্ডার নিতে পারবেন না।");
  }
  const merchantGpsLat = Number(merchantBeforeOrder.data().providerGpsLat);
  const merchantGpsLng = Number(merchantBeforeOrder.data().providerGpsLng);
  if (!Number.isFinite(merchantGpsLat) || merchantGpsLat < -90 || merchantGpsLat > 90 ||
      !Number.isFinite(merchantGpsLng) || merchantGpsLng < -180 || merchantGpsLng > 180) {
    throw new HttpsError("failed-precondition", "Merchant-এর GPS পুনরায় যাচাই প্রয়োজন; Merchant Panel থেকে GPS যাচাই করুন।");
  }
  let foodRouteDistanceKm;
  try {
    foodRouteDistanceKm = await resolveRoadDistanceKm(
      { lat: merchantGpsLat, lng: merchantGpsLng },
      { lat: deliveryLat, lng: deliveryLng }
    );
  } catch (error) {
    if (error?.code === "route-too-long") {
      throw new HttpsError("failed-precondition", "Food Delivery রুট ২০০ কিলোমিটারের বেশি; অর্ডার নেওয়া যাবে না।");
    }
    throw new HttpsError("unavailable", "Food Delivery-এর রাস্তার দূরত্ব যাচাই করা যাচ্ছে না। পরে আবার চেষ্টা করুন।");
  }

  const orderRef = db.collection("foodOrders").doc();
  let orderTotal = 0;
  let merchantName = "";
  const lineItems = [];
  let market;

  await db.runTransaction(async (tx) => {
    const [customerSnap, merchantSnap] = await Promise.all([
      tx.get(customerRef), tx.get(merchantRef)
    ]);
    const loaded = await readCountryRegistry(tx, db);
    if (!loaded.exists || loaded.valid === false) throw new HttpsError("failed-precondition", "সার্ভিস এলাকার Registry এখনো প্রস্তুত নয়।");
    market = resolveOrderMarketForPoint(loaded.registry, "food", deliveryLat, deliveryLng);
    if (!market.allowed) throw new HttpsError("failed-precondition", "এই Delivery Location-এ Food Service চালু নেই (" + market.reason + ")।");
    if (!customerSnap.exists || customerSnap.data().role !== "food_customer") {
      throw new HttpsError("permission-denied", "Food Customer অ্যাকাউন্ট প্রয়োজন।");
    }
    if (!merchantSnap.exists || merchantSnap.data().role !== "merchant" || merchantSnap.data().status !== "approved") {
      throw new HttpsError("failed-precondition", "এই Merchant বর্তমানে অর্ডার নিতে পারবেন না।");
    }
    if (Number(merchantSnap.data().providerGpsLat) !== merchantGpsLat ||
        Number(merchantSnap.data().providerGpsLng) !== merchantGpsLng) {
      throw new HttpsError("aborted", "Merchant-এর GPS পরিবর্তিত হয়েছে; আবার অর্ডার দিন।");
    }

    const itemRefs = normalized.map(x => db.collection("foodMenuItems").doc(x.itemId));
    const itemSnaps = await Promise.all(itemRefs.map(ref => tx.get(ref)));
    for (let i = 0; i < itemSnaps.length; i++) {
      const snap = itemSnaps[i];
      const requested = normalized[i];
      if (!snap.exists) throw new HttpsError("not-found", "কার্টের একটি খাবার পাওয়া যায়নি।");
      const data = snap.data();
      if (data.merchantId !== merchantId || data.available !== true) {
        throw new HttpsError("failed-precondition", "কার্টের একটি খাবার বর্তমানে পাওয়া যাচ্ছে না।");
      }
      const unitPrice = money(data.price);
      const lineTotal = money(unitPrice * requested.quantity);
      orderTotal = money(orderTotal + lineTotal);
      lineItems.push({
        itemId: requested.itemId,
        itemName: String(data.itemName),
        unitPrice,
        quantity: requested.quantity,
        lineTotal
      });
    }
    merchantName = String(merchantSnap.data().businessName);

    tx.create(orderRef, {
      customerId: uid,
      customerName: String(customerSnap.data().fullName || ""),
      customerPhone,
      merchantId,
      merchantName,
      items: lineItems,
      subtotal: orderTotal,
      serviceChargePaid: false,
      serviceCharge: 0,
      deliveryAddress,
      deliveryLat,
      deliveryLng,
      merchantLat: merchantGpsLat,
      merchantLng: merchantGpsLng,
      routeDistanceKm: foodRouteDistanceKm,
      countryCode: market.countryCode,
      serviceKey: market.serviceKey,
      // Food intake and its rider-delivery workflow are distinct scoped services.
      deliveryServiceKey: "food_delivery",
      serviceAreaId: market.serviceAreaId,
      currencyCode: market.currencyCode,
      marketMetadataVersion: market.marketMetadataVersion,
      marketMetadataSource: market.marketMetadataSource,
      marketMetadataResolvedAt: FieldValue.serverTimestamp(),
      status: "pending",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(db.collection("foodOrderEvents").doc(), {
      orderId: orderRef.id,
      actorUid: uid,
      actorRole: "food_customer",
      event: "order_placed",
      createdAt: FieldValue.serverTimestamp()
    });
  });

  return {
    success: true,
    orderId: orderRef.id,
    subtotal: orderTotal,
    status: "pending",
    countryCode: market.countryCode,
    serviceAreaId: market.serviceAreaId,
    currencyCode: market.currencyCode
  };
});

/**
 * FOOD DELIVERY: Rider updates delivery progress after accepting assignment.
 * Only the assigned rider can move an accepted order to picked_up/delivered.
 */
exports.updateFoodDeliveryStatus = onCall(async (request) => {
  const uid = await requireUser(request);
  const orderId = String(request.data?.orderId || "").trim();
  const nextStatus = String(request.data?.status || "").trim();
  if (!orderId || orderId.includes("/") || nextStatus !== "picked_up") {
    throw new HttpsError("invalid-argument", "Food Delivery-তে শুধু picked_up আপডেট করা যাবে; Delivered করতে Customer OTP প্রয়োজন।");
  }

  const orderRef = db.collection("foodOrders").doc(orderId);
  const profileRef = db.collection("foodRiderProfiles").doc(uid);
  await db.runTransaction(async (tx) => {
    const [orderSnap, profileSnap] = await Promise.all([tx.get(orderRef), tx.get(profileRef)]);
    if (!orderSnap.exists) throw new HttpsError("not-found", "অর্ডার পাওয়া যায়নি।");
    if (!profileSnap.exists || profileSnap.data().role !== "food_rider" || profileSnap.data().status !== "approved") {
      throw new HttpsError("permission-denied", "অনুমোদিত Food Rider অ্যাকাউন্ট প্রয়োজন।");
    }
    const order = orderSnap.data();
    if (order.riderId !== uid || !order.riderAcceptedAt) {
      throw new HttpsError("permission-denied", "এই ডেলিভারি আপনার নামে গ্রহণ করা হয়নি।");
    }
    if (nextStatus === "picked_up" && order.status !== "rider_assigned") {
      throw new HttpsError("failed-precondition", "শুধু গ্রহণ করা অর্ডার Pickup করা যাবে।");
    }
    if (nextStatus === "delivered" && order.status !== "picked_up") {
      throw new HttpsError("failed-precondition", "Pickup সম্পন্ন করার পর Delivered করা যাবে।");
    }
    tx.update(orderRef, {
      status: nextStatus,
      ...(nextStatus === "picked_up" ? { pickedUpAt: FieldValue.serverTimestamp() } : { deliveredAt: FieldValue.serverTimestamp() }),
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(db.collection("foodOrderEvents").doc(), {
      orderId, actorUid: uid, actorRole: "food_rider", event: nextStatus,
      createdAt: FieldValue.serverTimestamp()
    });
  });
  return { success: true, orderId, status: nextStatus };
});


/**
 * FOOD DELIVERY completion OTP.
 * Customer can issue a short-lived OTP only for their own picked-up order.
 * Only the assigned, approved Food Rider can consume it. The old status
 * callable intentionally cannot mark an order delivered without this flow.
 */
const FOOD_DELIVERY_OTP_TTL_MS = 10 * 60 * 1000;
const FOOD_DELIVERY_OTP_MAX_ATTEMPTS = 5;

exports.createFoodDeliveryOtp = onCall(async (request) => {
  const customerId = await requireUser(request);
  const orderId = String(request.data?.orderId || "").trim();
  if (!orderId || orderId.includes("/")) {
    throw new HttpsError("invalid-argument", "সঠিক Food Order ID দিন।");
  }
  const orderRef = db.collection("foodOrders").doc(orderId);
  const secretRef = db.collection("foodDeliveryCompletionSecrets").doc(orderId);
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    const [orderSnap, secretSnap] = await Promise.all([tx.get(orderRef), tx.get(secretRef)]);
    if (!orderSnap.exists) throw new HttpsError("not-found", "Food Order পাওয়া যায়নি।");
    const order = orderSnap.data();
    if (order.customerId !== customerId) {
      throw new HttpsError("permission-denied", "শুধু নিজের Food Order-এর OTP নিতে পারবেন।");
    }
    if (order.status !== "picked_up" || !order.riderId || !order.riderAcceptedAt) {
      throw new HttpsError("failed-precondition", "Rider খাবার Pickup করার পরই OTP নেওয়া যাবে।");
    }
    if (secretSnap.exists && now - Number(secretSnap.data().issuedAtMs || 0) < 60000) {
      throw new HttpsError("resource-exhausted", "নতুন OTP নেওয়ার আগে ১ মিনিট অপেক্ষা করুন।");
    }
    tx.set(secretRef, {
      orderId, customerId, assignedRiderId: order.riderId,
      otpHash: hashOtp(code), issuedAtMs: now, expiresAtMs: now + FOOD_DELIVERY_OTP_TTL_MS,
      attempts: 0, createdAt: FieldValue.serverTimestamp()
    });
  });
  return { success: true, otp: code, expiresInSeconds: 600, message: "খাবার হাতে পাওয়ার পর Rider-কে OTP দিন।" };
});

exports.completeFoodDeliveryWithOtp = onCall(async (request) => {
  const riderId = await requireUser(request);
  const orderId = String(request.data?.orderId || "").trim();
  const otp = String(request.data?.otp || "").trim();
  if (!orderId || orderId.includes("/") || !/^\d{6}$/.test(otp)) {
    throw new HttpsError("invalid-argument", "Food Order ID ও ৬ সংখ্যার OTP দিন।");
  }
  const profileSnap = await db.collection("foodRiderProfiles").doc(riderId).get();
  if (!profileSnap.exists || profileSnap.data().role !== "food_rider" || profileSnap.data().status !== "approved") {
    throw new HttpsError("permission-denied", "অনুমোদিত Food Rider হতে হবে।");
  }

  const orderRef = db.collection("foodOrders").doc(orderId);
  const secretRef = db.collection("foodDeliveryCompletionSecrets").doc(orderId);
  const result = await db.runTransaction(async (tx) => {
    const [orderSnap, secretSnap] = await Promise.all([tx.get(orderRef), tx.get(secretRef)]);
    if (!orderSnap.exists || !secretSnap.exists) return "missing";
    const order = orderSnap.data();
    const secret = secretSnap.data();
    if (order.riderId !== riderId || secret.assignedRiderId !== riderId) return "not_assigned";
    if (order.status !== "picked_up" || !order.riderAcceptedAt) return "wrong_status";
    if (Number(secret.expiresAtMs || 0) < Date.now()) {
      tx.delete(secretRef);
      return "expired";
    }
    const attempts = Number(secret.attempts || 0);
    if (attempts >= FOOD_DELIVERY_OTP_MAX_ATTEMPTS) {
      tx.delete(secretRef);
      return "locked";
    }
    const suppliedHash = Buffer.from(hashOtp(otp), "hex");
    const storedHash = Buffer.from(String(secret.otpHash || ""), "hex");
    const valid = suppliedHash.length === storedHash.length && crypto.timingSafeEqual(suppliedHash, storedHash);
    if (!valid) {
      if (attempts + 1 >= FOOD_DELIVERY_OTP_MAX_ATTEMPTS) tx.delete(secretRef);
      else tx.update(secretRef, { attempts: attempts + 1, lastAttemptAt: FieldValue.serverTimestamp() });
      return attempts + 1 >= FOOD_DELIVERY_OTP_MAX_ATTEMPTS ? "locked" : "invalid_otp";
    }
    tx.update(orderRef, {
      status: "delivered", deliveredAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(), completionMethod: "customer_otp"
    });
    tx.delete(secretRef);
    tx.create(db.collection("foodOrderEvents").doc(), {
      orderId, actorUid: riderId, actorRole: "food_rider",
      event: "delivered", completionMethod: "customer_otp",
      createdAt: FieldValue.serverTimestamp()
    });
    return "completed";
  });

  if (result === "missing") throw new HttpsError("failed-precondition", "Customer-এর নতুন OTP প্রয়োজন।");
  if (result === "not_assigned") throw new HttpsError("permission-denied", "এই Food Delivery আপনার নামে নয়।");
  if (result === "wrong_status") throw new HttpsError("failed-precondition", "Food Order Pickup করা হয়নি বা গ্রহণ করা হয়নি।");
  if (result === "expired") throw new HttpsError("deadline-exceeded", "OTP-এর মেয়াদ শেষ। Customer-এর কাছ থেকে নতুন OTP নিন।");
  if (result === "locked") throw new HttpsError("permission-denied", "৫ বার ভুল OTP দেওয়ায় কোড বাতিল হয়েছে। Customer নতুন OTP নিতে পারবেন।");
  if (result === "invalid_otp") throw new HttpsError("permission-denied", "OTP সঠিক নয়।");
  return { success: true, orderId, status: "delivered", completionMethod: "customer_otp" };
});

/**
 * ADMIN CONTROL: Only the existing Super Admin (legacy admin custom claim)
 * may provision or change service-admin accounts. Never expose Admin SDK
 * credentials to the browser.
 */
const ADMIN_ROLES = ["ride", "food", "food_rider", "parcel", "support", "system"];

function requireSuperAdmin(request) {
  if (!request.auth || !isSuperAdminUid(request.auth.uid)) {
    throw new HttpsError("permission-denied", "শুধু নির্ধারিত Super Admin এই কাজ করতে পারবেন।");
  }
  return request.auth.uid;
}



/**
 * Save the single server-authoritative country/service registry.
 * Only Super Admin can write it. This callable validates and audits configuration;
 * it does not deploy Rules or activate any country by itself.
 */
/**
 * Super Admin-only, read-only preflight for the v1 -> v2 registry migration.
 * This callable never writes, activates, or changes registry data.
 */
exports.dryRunCountryServiceRegistryMigration = onCall(async (request) => {
  requireSuperAdmin(request);
  const loaded = await db.runTransaction((tx) => readCountryRegistry(tx, db));
  if (!loaded.exists) return { success: true, exists: false, countryCount: 0, countries: [],
    totalBytes: 0, writePerformed: false, activationPerformed: false };
  if (loaded.valid === false) throw new HttpsError("failed-precondition", "Country Registry shard validation failed: " + loaded.reason);
  const report = buildRegistryDryRunReport({ schemaVersion: loaded.schemaVersion, countries: loaded.registry.countries });
  if (!report.valid) throw new HttpsError("failed-precondition", "Registry migration preflight failed: " + report.reason);
  return { success: true, exists: true, schemaVersion: loaded.schemaVersion,
    migrationRequired: loaded.schemaVersion !== 2, ...report };
});

exports.migrateCountryServiceRegistryToV2 = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const auditRef = db.collection("adminAuditLogs").doc();
  let result;
  try {
    await db.runTransaction(async (tx) => {
      const loaded = await readCountryRegistry(tx, db);
      if (!loaded.exists) throw new HttpsError("failed-precondition", "Country Registry পাওয়া যায়নি।");
      if (loaded.valid === false) throw new HttpsError("failed-precondition", "Country Registry shard validation failed: " + loaded.reason);
      const normalized = normalizeCountryServiceRegistry({ countries: loaded.registry.countries });
      if (!normalized.valid) throw new HttpsError("failed-precondition", "Country Registry validation failed: " + normalized.reason);
      if (loaded.schemaVersion === 2) {
        result = { migrated: false, alreadyV2: true, countryCodes: loaded.countryCodes };
        return;
      }
      result = await writeCountryRegistryV2(tx, db, normalized.registry, actorUid, auditRef,
        "country_service_registry_migrated_v2", () => FieldValue.serverTimestamp());
      result.migrated = true;
    });
  } catch (error) {
    if (error.message && error.message.startsWith("country_shard_too_large_")) {
      throw new HttpsError("failed-precondition", "একটি দেশের Registry shard 700 KiB নিরাপদ সীমা অতিক্রম করেছে; migration বন্ধ রাখা হয়েছে।");
    }
    throw error;
  }
  return { success: true, ...result, writePerformed: result.migrated === true, activationPerformed: false };
});

/**
 * Super Admin-only backup preview. This is strictly read-only and verifies
 * every country shard plus the canonical SHA-256 checksum before showing data.
 */
exports.previewCountryServiceRegistryRestore = onCall(async (request) => {
  requireSuperAdmin(request);
  const backupId = String(request.data?.backupId || "").trim();
  const loaded = await db.runTransaction((tx) => readRegistryBackup(tx, db, backupId));
  if (!loaded.valid) {
    throw new HttpsError("failed-precondition", "Backup যাচাই করা যায়নি: " + loaded.reason);
  }
  const normalized = normalizeCountryServiceRegistry(loaded.registry);
  if (!normalized.valid) {
    throw new HttpsError("failed-precondition", "Backup Registry validation failed: " + normalized.reason);
  }
  const report = buildRegistryDryRunReport({
    schemaVersion: loaded.registrySchemaVersion,
    countries: normalized.registry.countries
  });
  if (!report.valid) throw new HttpsError("failed-precondition", "Backup preflight failed: " + report.reason);
  return {
    success: true, backupId: loaded.backupId, checksum: loaded.checksum,
    countryCodes: loaded.countryCodes, createdBy: loaded.createdBy || null,
    registrySchemaVersion: loaded.registrySchemaVersion, ...report,
    writePerformed: false, activationPerformed: false
  };
});

/**
 * Restore only from a complete verified server-created backup. A matching
 * checksum and explicit confirmation phrase are mandatory. The normal save
 * writer snapshots the current live registry before replacing it, enabling
 * a subsequent rollback. Disabled/paused states are copied without activation.
 */
exports.restoreCountryServiceRegistry = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const backupId = String(request.data?.backupId || "").trim();
  const suppliedChecksum = String(request.data?.checksum || "").trim();
  const confirmation = String(request.data?.confirmation || "");
  if (!backupId || !suppliedChecksum || confirmation !== "RESTORE " + backupId) {
    throw new HttpsError("invalid-argument", "Backup ID, Checksum এবং RESTORE confirmation phrase সঠিকভাবে দিন।");
  }
  const auditRef = db.collection("adminAuditLogs").doc();
  let result;
  try {
    await db.runTransaction(async (tx) => {
      const backup = await readRegistryBackup(tx, db, backupId);
      if (!backup.valid) {
        throw new HttpsError("failed-precondition", "Backup যাচাই করা যায়নি: " + backup.reason);
      }
      if (backup.checksum !== suppliedChecksum) {
        throw new HttpsError("failed-precondition", "Backup Checksum মেলেনি; Restore বন্ধ রাখা হয়েছে।");
      }
      const normalized = normalizeCountryServiceRegistry(backup.registry);
      if (!normalized.valid) {
        throw new HttpsError("failed-precondition", "Backup Registry validation failed: " + normalized.reason);
      }
      result = await writeCountryRegistryV2(tx, db, normalized.registry, actorUid, auditRef,
        "country_service_registry_restored_from_backup", () => FieldValue.serverTimestamp());
      result.restoredFromBackupId = backupId;
      result.rollbackBackupId = "snapshot-" + auditRef.id;
      result.checksum = backup.checksum;
    });
  } catch (error) {
    if (error.message && error.message.startsWith("country_shard_too_large_")) {
      throw new HttpsError("failed-precondition", "Restore-এর Country Shard 700 KiB সীমা অতিক্রম করেছে।");
    }
    throw error;
  }
  return { success: true, ...result, writePerformed: true, activationPerformed: false };
});

exports.getCountryServiceRegistry = onCall(async (request) => {
  requireSuperAdmin(request);
  const loaded = await db.runTransaction((tx) => readCountryRegistry(tx, db));
  if (!loaded.exists) return { exists: false, registry: { countries: {} }, schemaVersion: 0 };
  if (loaded.valid === false) throw new HttpsError("failed-precondition", "Country Registry shard validation failed: " + loaded.reason);
  return { exists: true, registry: loaded.registry, schemaVersion: loaded.schemaVersion,
    updatedAt: loaded.rootSnapshot?.data()?.updatedAt || null,
    updatedBy: loaded.rootSnapshot?.data()?.updatedBy || null };
});

exports.saveCountryServiceRegistry = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const normalized = normalizeCountryServiceRegistry(request.data || {});
  if (!normalized.valid) throw new HttpsError("invalid-argument", "Country Registry validation failed: " + normalized.reason);
  const auditRef = db.collection("adminAuditLogs").doc();
  let result;
  try {
    await db.runTransaction(async (tx) => {
      result = await writeCountryRegistryV2(tx, db, normalized.registry, actorUid, auditRef,
        "country_service_registry_saved_v2", () => FieldValue.serverTimestamp());
    });
  } catch (error) {
    if (error.message && error.message.startsWith("country_shard_too_large_")) {
      throw new HttpsError("invalid-argument", "একটি দেশের Registry shard নিরাপদ সীমা 700 KiB অতিক্রম করেছে।");
    }
    throw error;
  }
  return { success: true, ...result, registryPath: "platformConfig/countryServiceRegistry",
    shardCollection: "platformConfig/countryServiceRegistryCountries/items" };
});

exports.createServiceAdmin = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const email = String(request.data?.email || "").trim().toLowerCase();
  const password = String(request.data?.password || "");
  const displayName = String(request.data?.displayName || "").trim();
  const role = String(request.data?.role || "").trim();

  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 8 ||
      displayName.length < 2 || displayName.length > 100 ||
      !ADMIN_ROLES.includes(role)) {
    throw new HttpsError("invalid-argument", "সঠিক নাম, Email, কমপক্ষে ৮ অক্ষরের Password এবং Admin Role দিন।");
  }

  let user;
  try {
    user = await getAuth().createUser({ email, password, displayName, disabled: false });
    await getAuth().setCustomUserClaims(user.uid, {
      admin: false,
      superAdmin: false,
      adminRoles: [role]
    });
    await db.collection("adminAccounts").doc(user.uid).set({
      uid: user.uid, displayName, role, status: "active",
      createdBy: actorUid, createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    await db.collection("adminAuditLogs").add({
      actorUid, targetUid: user.uid, action: "admin_created", role,
      createdAt: FieldValue.serverTimestamp()
    });
    return { success: true, uid: user.uid, role };
  } catch (error) {
    if (user?.uid) {
      await getAuth().deleteUser(user.uid).catch(() => {});
    }
    if (error instanceof HttpsError) throw error;
    if (error.code === "auth/email-already-exists") {
      throw new HttpsError("already-exists", "এই Email দিয়ে আগে থেকেই অ্যাকাউন্ট আছে।");
    }
    console.error("createServiceAdmin:", error);
    throw new HttpsError("internal", "Admin অ্যাকাউন্ট তৈরি করা যায়নি।");
  }
});

exports.changeServiceAdminRole = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const uid = String(request.data?.uid || "").trim();
  const role = String(request.data?.role || "").trim();
  if (!uid || uid === actorUid || !ADMIN_ROLES.includes(role)) {
    throw new HttpsError("invalid-argument", "সঠিক Admin UID ও Role দিন।");
  }
  const adminRef = db.collection("adminAccounts").doc(uid);
  const adminSnap = await adminRef.get();
  if (!adminSnap.exists || !ADMIN_ROLES.includes(adminSnap.data()?.role)) {
    throw new HttpsError("not-found", "এই UID-এর Service Admin account পাওয়া যায়নি।");
  }
  const user = await getAuth().getUser(uid);
  if (isSuperAdminUid(uid)) {
    throw new HttpsError("failed-precondition", "Super Admin-এর Role এখানে পরিবর্তন করা যাবে না।");
  }
  await getAuth().setCustomUserClaims(uid, {
    ...(user.customClaims || {}), admin: false, superAdmin: false, adminRoles: [role]
  });
  await adminRef.set({
    uid, displayName: user.displayName || "",
    role, status: user.disabled ? "disabled" : "active",
    accessScope: FieldValue.delete(),
    scopeUpdatedBy: FieldValue.delete(),
    scopeUpdatedAt: FieldValue.delete(),
    updatedBy: actorUid, updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  await db.collection("adminAuditLogs").add({
    actorUid, targetUid: uid, action: "admin_role_changed", role,
    createdAt: FieldValue.serverTimestamp()
  });
  return { success: true, uid, role };
});


/**
 * ADMIN CONTROL: Super Admin assigns explicit country/service/area scope.
 * Firestore Rules and Admin order listeners enforce this scope for verified orders.
 * Trusted server-side order metadata stamping remains a separate launch gate.
 */
exports.setServiceAdminAccessScope = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const { assignServiceAdminAccessScope } = require("./admin-scope-assignment");
  return assignServiceAdminAccessScope({
    actorUid,
    uid: request.data?.uid,
    proposedScope: request.data?.accessScope,
    db,
    FieldValue,
    HttpsError,
    readCountryRegistry,
    normalizeAdminAccessScope,
    validateAdminScopeAgainstRegistry
  });
});

exports.recordAdminLogin = onCall(async (request) => {
  const uid = await requireUser(request);
  const isRoot = isSuperAdminUid(uid);
  const snap = isRoot ? null : await db.collection("adminAccounts").doc(uid).get();
  if (!isRoot && (!snap?.exists || snap.data()?.status !== "active" || !ADMIN_ROLES.includes(snap.data()?.role))) {
    throw new HttpsError("permission-denied", "Active Admin account প্রয়োজন।");
  }
  await db.collection("adminLoginHistory").add({
    uid, role: isRoot ? "super_admin" : snap.data().role,
    event: "login", createdAt: FieldValue.serverTimestamp()
  });
  return { success: true };
});

exports.listAdminLoginHistory = onCall(async (request) => {
  requireSuperAdmin(request);
  const limitCount = Math.min(Math.max(Number(request.data?.limit) || 50, 1), 100);
  const snap = await db.collection("adminLoginHistory").orderBy("createdAt", "desc").limit(limitCount).get();
  return { entries: snap.docs.map(doc => {
    const d = doc.data();
    return { uid: d.uid, role: d.role, event: d.event, createdAt: d.createdAt?.toMillis?.() || null };
  }) };
});

exports.setServiceAdminStatus = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const uid = String(request.data?.uid || "").trim();
  const status = String(request.data?.status || "").trim();
  if (!uid || uid === actorUid) throw new HttpsError("invalid-argument", "নিজের ID বা ফাঁকা UID পরিবর্তন করা যাবে না।");
  if (!isAdminAccountStatus(status)) throw new HttpsError("invalid-argument", "Admin status সঠিক নয়।");
  const adminRef = db.collection("adminAccounts").doc(uid);
  const adminSnap = await adminRef.get();
  if (!adminSnap.exists || !ADMIN_ROLES.includes(adminSnap.data()?.role)) {
    throw new HttpsError("not-found", "এই UID-এর Service Admin account পাওয়া যায়নি।");
  }
  const user = await getAuth().getUser(uid);
  if (isSuperAdminUid(uid)) {
    throw new HttpsError("failed-precondition", "Super Admin ID-এর status পরিবর্তন করা যাবে না।");
  }
  const role = adminSnap.data().role;
  const active = status === "active";
  await getAuth().updateUser(uid, { disabled: !active });
  await getAuth().setCustomUserClaims(uid, {
    ...(user.customClaims || {}),
    admin: active,
    superAdmin: false,
    adminRoles: active ? [role] : []
  });
  await adminRef.set({
    status, updatedBy: actorUid, updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  await db.collection("adminAuditLogs").add({
    actorUid, targetUid: uid, action: "admin_status_changed",
    status, createdAt: FieldValue.serverTimestamp()
  });
  return { success: true, uid, status };
});

exports.disableServiceAdmin = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const uid = String(request.data?.uid || "").trim();
  if (!uid || uid === actorUid) throw new HttpsError("invalid-argument", "নিজের ID বা ফাঁকা UID নিষ্ক্রিয় করা যাবে না।");
  const adminRef = db.collection("adminAccounts").doc(uid);
  const adminSnap = await adminRef.get();
  if (!adminSnap.exists || !ADMIN_ROLES.includes(adminSnap.data()?.role)) {
    throw new HttpsError("not-found", "এই UID-এর Service Admin account পাওয়া যায়নি।");
  }
  const user = await getAuth().getUser(uid);
  if (isSuperAdminUid(uid)) {
    throw new HttpsError("failed-precondition", "Super Admin ID নিষ্ক্রিয় করা যাবে না।");
  }
  await getAuth().updateUser(uid, { disabled: true });
  await getAuth().setCustomUserClaims(uid, {
    ...(user.customClaims || {}), admin: false, superAdmin: false, adminRoles: []
  });
  await db.collection("adminAccounts").doc(uid).set({
    status: "disabled", updatedBy: actorUid, updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
  await db.collection("adminAuditLogs").add({
    actorUid, targetUid: uid, action: "admin_disabled",
    createdAt: FieldValue.serverTimestamp()
  });
  return { success: true, uid, status: "disabled" };
});


/**
 * PARCEL + BUSINESS DELIVERY completion OTP.
 * OTP hashes live in a server-only collection, never on the order document.
 * Customers may request a code only for their own in-transit order.
 * Only the assigned, approved Parcel Rider may complete it; 5 failed attempts
 * invalidate the code. Both order collections share the same guarded flow.
 */
const DELIVERY_ORDER_COLLECTIONS = ["parcelOrders", "businessDeliveryOrders"];
const DELIVERY_OTP_TTL_MS = 10 * 60 * 1000;
const DELIVERY_OTP_MAX_ATTEMPTS = 5;

exports.createParcelDeliveryOtp = onCall(async (request) => {
  const customerId = await requireUser(request);
  const collectionName = String(request.data?.collectionName || "");
  const orderId = String(request.data?.orderId || "").trim();
  if (!DELIVERY_ORDER_COLLECTIONS.includes(collectionName) || !orderId || orderId.includes("/")) {
    throw new HttpsError("invalid-argument", "সঠিক Delivery Order নির্বাচন করুন।");
  }

  const orderRef = db.collection(collectionName).doc(orderId);
  const secretRef = db.collection("deliveryCompletionSecrets").doc(collectionName + "_" + orderId);
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  const now = Date.now();

  await db.runTransaction(async (tx) => {
    const [orderSnap, secretSnap] = await Promise.all([tx.get(orderRef), tx.get(secretRef)]);
    if (!orderSnap.exists) throw new HttpsError("not-found", "অর্ডার পাওয়া যায়নি।");
    const order = orderSnap.data();
    if (order.customerId !== customerId) throw new HttpsError("permission-denied", "শুধু অর্ডারের Customer OTP নিতে পারবেন।");
    if (order.status !== "in_transit" || !order.assignedRiderId) {
      throw new HttpsError("failed-precondition", "Rider In Transit করার পরই Delivery OTP নেওয়া যাবে।");
    }
    if (secretSnap.exists && now - Number(secretSnap.data().issuedAtMs || 0) < 60000) {
      throw new HttpsError("resource-exhausted", "নতুন OTP নেওয়ার আগে ১ মিনিট অপেক্ষা করুন।");
    }
    tx.set(secretRef, {
      collectionName, orderId, customerId, assignedRiderId: order.assignedRiderId,
      otpHash: hashOtp(code), issuedAtMs: now, expiresAtMs: now + DELIVERY_OTP_TTL_MS,
      attempts: 0, createdAt: FieldValue.serverTimestamp()
    });
  });

  return { success: true, otp: code, expiresInSeconds: 600, message: "পণ্য বুঝে পাওয়ার পরই এই OTP Rider-কে দিন।" };
});

exports.completeParcelDeliveryWithOtp = onCall(async (request) => {
  const riderId = await requireUser(request);
  const collectionName = String(request.data?.collectionName || "");
  const orderId = String(request.data?.orderId || "").trim();
  const otp = String(request.data?.otp || "").trim();
  if (!DELIVERY_ORDER_COLLECTIONS.includes(collectionName) || !orderId || orderId.includes("/") || !/^\d{6}$/.test(otp)) {
    throw new HttpsError("invalid-argument", "Order নির্বাচন করে ৬ সংখ্যার OTP দিন।");
  }

  const profileSnap = await db.collection("parcelRiderProfiles").doc(riderId).get();
  if (!profileSnap.exists || profileSnap.data().role !== "parcel_rider" || profileSnap.data().status !== "approved") {
    throw new HttpsError("permission-denied", "অনুমোদিত Parcel Rider হতে হবে।");
  }

  const orderRef = db.collection(collectionName).doc(orderId);
  const secretRef = db.collection("deliveryCompletionSecrets").doc(collectionName + "_" + orderId);
  const result = await db.runTransaction(async (tx) => {
    const [orderSnap, secretSnap] = await Promise.all([tx.get(orderRef), tx.get(secretRef)]);
    if (!orderSnap.exists || !secretSnap.exists) return "missing";
    const order = orderSnap.data();
    const secret = secretSnap.data();
    if (order.assignedRiderId !== riderId || secret.assignedRiderId !== riderId) return "not_assigned";
    if (order.status !== "in_transit") return "wrong_status";
    if (Number(secret.expiresAtMs || 0) < Date.now()) {
      tx.delete(secretRef);
      return "expired";
    }
    const attempts = Number(secret.attempts || 0);
    if (attempts >= DELIVERY_OTP_MAX_ATTEMPTS) {
      tx.delete(secretRef);
      return "locked";
    }
    const suppliedHash = Buffer.from(hashOtp(otp), "hex");
    const storedHash = Buffer.from(String(secret.otpHash || ""), "hex");
    const valid = suppliedHash.length === storedHash.length && crypto.timingSafeEqual(suppliedHash, storedHash);
    if (!valid) {
      if (attempts + 1 >= DELIVERY_OTP_MAX_ATTEMPTS) tx.delete(secretRef);
      else tx.update(secretRef, { attempts: attempts + 1, lastAttemptAt: FieldValue.serverTimestamp() });
      return "invalid_otp";
    }
    tx.update(orderRef, {
      status: "delivered", deliveredAt: FieldValue.serverTimestamp(),
      completedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
      completionMethod: "customer_otp"
    });
    tx.delete(secretRef);
    tx.create(db.collection("deliveryOrderEvents").doc(), {
      collectionName, orderId, actorUid: riderId, actorRole: "parcel_rider",
      event: "delivered", completionMethod: "customer_otp",
      createdAt: FieldValue.serverTimestamp()
    });
    return "completed";
  });

  if (result === "missing") throw new HttpsError("failed-precondition", "OTP তৈরি করা হয়নি। Customer-এর কাছ থেকে নতুন OTP নিন।");
  if (result === "not_assigned") throw new HttpsError("permission-denied", "এই Order আপনার নামে Assign করা হয়নি।");
  if (result === "wrong_status") throw new HttpsError("failed-precondition", "শুধু In Transit Order OTP দিয়ে সম্পন্ন করা যাবে।");
  if (result === "expired") throw new HttpsError("deadline-exceeded", "OTP-এর মেয়াদ শেষ। Customer-কে নতুন OTP নিতে বলুন।");
  if (result === "locked") throw new HttpsError("resource-exhausted", "OTP চেষ্টা সীমা শেষ। Customer-কে নতুন OTP নিতে বলুন।");
  if (result === "invalid_otp") throw new HttpsError("permission-denied", "OTP সঠিক নয়।");
  return { success: true, status: "delivered", message: "OTP যাচাই সফল। Delivery সম্পন্ন হয়েছে।" };
});


/**
 * Creates a scoped Support ticket only from a customer-owned order whose
 * market metadata was stamped by the server registry. Clients cannot supply
 * country, service, area, or trusted metadata.
 */
exports.createSupportTicket = onCall(async (request) => {
  const customerId = await requireUser(request);
  const collectionName = String(request.data?.orderCollection || "").trim();
  const orderId = String(request.data?.orderId || "").trim();
  const body = normalizeSupportMessage(request.data?.body);
  if (!SUPPORT_ORDER_COLLECTIONS[collectionName] || !orderId || orderId.includes("/") || !body) {
    throw new HttpsError("invalid-argument", "সঠিক Order এবং ২-১০০০ অক্ষরের বার্তা দিন।");
  }

  const orderRef = db.collection(collectionName).doc(orderId);
  const ticketRef = db.collection("supportTickets").doc();
  const messageRef = ticketRef.collection("messages").doc();
  await db.runTransaction(async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists) throw new HttpsError("not-found", "Order পাওয়া যায়নি।");
    const market = validateSupportOrder(collectionName, orderSnap.data(), customerId);
    if (!market.allowed) throw new HttpsError("permission-denied", "শুধু নিজের যাচাইকৃত Order নিয়ে Support Ticket তৈরি করা যাবে।");
    const now = FieldValue.serverTimestamp();
    tx.create(ticketRef, {
      customerId, orderCollection: collectionName, orderId,
      countryCode: market.countryCode, serviceKey: market.serviceKey,
      serviceAreaId: market.serviceAreaId,
      marketMetadataVersion: market.marketMetadataVersion,
      marketMetadataSource: market.marketMetadataSource,
      status: "open", createdAt: now, updatedAt: now
    });
    tx.create(messageRef, {
      senderUid: customerId, senderRole: "customer", body,
      read: false, createdAt: now
    });
  });
  return { success: true, ticketId: ticketRef.id, status: "open" };
});

/**
 * Customer replies are restricted to their own ticket. Support Admin replies
 * require an active Support account and an exact country/service/area match.
 * All message writes and audit events are server-side.
 */
exports.sendSupportTicketMessage = onCall(async (request) => {
  const uid = await requireUser(request);
  const ticketId = String(request.data?.ticketId || "").trim();
  const body = normalizeSupportMessage(request.data?.body);
  if (!ticketId || ticketId.includes("/") || !body) {
    throw new HttpsError("invalid-argument", "সঠিক Ticket ID এবং ২-১০০০ অক্ষরের বার্তা দিন।");
  }

  const ticketRef = db.collection("supportTickets").doc(ticketId);
  const messageRef = ticketRef.collection("messages").doc();
  const adminRef = db.collection("adminAccounts").doc(uid);
  let senderRole = "customer";
  await db.runTransaction(async (tx) => {
    const ticketSnap = await tx.get(ticketRef);
    if (!ticketSnap.exists) throw new HttpsError("not-found", "Support Ticket পাওয়া যায়নি।");
    const ticket = ticketSnap.data();
    if (ticket.status !== "open") throw new HttpsError("failed-precondition", "এই Ticket বন্ধ করা হয়েছে।");
    if (ticket.customerId !== uid) {
      if (isSuperAdminUid(uid)) {
        senderRole = "super_admin";
      } else {
        const adminSnap = await tx.get(adminRef);
        const account = adminSnap.exists ? adminSnap.data() : null;
        if (!canSupportAdminAccessTicket(ticket, account)) {
          throw new HttpsError("permission-denied", "এই Support Ticket আপনার নির্ধারিত Country/Service/Area-এর বাইরে।");
        }
        senderRole = "support";
      }
    }
    const now = FieldValue.serverTimestamp();
    tx.create(messageRef, { senderUid: uid, senderRole, body, read: false, createdAt: now });
    tx.update(ticketRef, { updatedAt: now, lastMessageAt: now, lastMessageBy: senderRole });
    if (senderRole === "support" || senderRole === "super_admin") {
      const auditRef = db.collection("adminAuditLogs").doc();
      tx.create(auditRef, {
        actorUid: uid, action: "support_ticket_reply", targetId: ticketId,
        countryCode: ticket.countryCode, serviceKey: ticket.serviceKey,
        serviceAreaId: ticket.serviceAreaId, createdAt: now
      });
    }
  });
  return { success: true, ticketId, senderRole };
});


// Super Admin receives only support-ticket routing/status metadata.
// Customer identity, message bodies, phone, email, address and GPS remain private.
exports.listSuperAdminSupportTicketQueue = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const snapshot = await db.collection("supportTickets")
    .orderBy("updatedAt", "desc")
    .limit(100)
    .get();
  const tickets = snapshot.docs.map(doc => sanitizeSuperAdminSupportTicket(doc.id, doc.data()));
  await db.collection("adminAuditLogs").add({
    actorUid,
    action: "list_super_admin_support_ticket_queue",
    resultCount: tickets.length,
    createdAt: FieldValue.serverTimestamp()
  });
  return { tickets, count: tickets.length };
});

/**
 * Security review workflow. VPN, foreign IP and paid networks alone never
 * create restrictions. Only Super Admin can impose a restriction; customers
 * can appeal while restricted; an assigned Support representative can review.
 */
exports.submitSecurityReviewRequest = onCall(async (request) => {
  const uid = await requireUser(request, { allowRestricted: true });
  const body = normalizeSupportMessage(request.data?.body || "আমার অ্যাকাউন্টের নিরাপত্তা সীমাবদ্ধতা যাচাই করুন।");
  if (!body) throw new HttpsError("invalid-argument", "২-১০০০ অক্ষরের বার্তা দিন।");
  const restrictionRef = db.collection("securityRestrictions").doc(uid);
  const ticketRef = db.collection("securityReviewTickets").doc();
  const restriction = await restrictionRef.get();
  if (!restriction.exists || restriction.data()?.status !== "restricted") {
    throw new HttpsError("failed-precondition", "আপনার অ্যাকাউন্টে বর্তমানে Security Restriction নেই।");
  }
  await ticketRef.set({
    customerUid: uid, restrictionId: uid, reason: body,
    status: "pending", createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  });
  return { success: true, ticketId: ticketRef.id, status: "pending" };
});

exports.setSecurityRestriction = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const targetUid = String(request.data?.targetUid || "").trim();
  const action = String(request.data?.action || "");
  const reason = normalizeSupportMessage(request.data?.reason || "");
  if (!targetUid || targetUid === actorUid || !["restrict", "restore", "monitor"].includes(action) || !reason) {
    throw new HttpsError("invalid-argument", "Target UID, সঠিক Action এবং কারণ দিন।");
  }
  const ref = db.collection("securityRestrictions").doc(targetUid);
  const nextStatus = action === "restrict" ? "restricted" : action === "monitor" ? "monitoring" : "restored";
  const auditRef = db.collection("adminAuditLogs").doc();
  await db.runTransaction(async tx => {
    tx.set(ref, {
      uid: targetUid, status: nextStatus, reason,
      updatedBy: actorUid, updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    tx.create(auditRef, {
      actorUid, targetUid, action: "security_restriction_" + action,
      reason, createdAt: FieldValue.serverTimestamp()
    });
  });
  return { success: true, targetUid, status: nextStatus };
});

// Super Admin reads pending appeals through a minimal, audited server projection.
// The Firestore client rules intentionally do not grant global browser reads.
exports.listPendingSecurityReviewQueue = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const snapshot = await db.collection("securityReviewTickets")
    .where("status", "==", "pending")
    .orderBy("createdAt", "desc")
    .limit(100)
    .get();
  const tickets = snapshot.docs.map(doc => sanitizeSecurityReviewTicket(doc.id, doc.data()));
  await db.collection("adminAuditLogs").add({
    actorUid, action: "list_pending_security_review_queue",
    resultCount: tickets.length, createdAt: FieldValue.serverTimestamp()
  });
  return { tickets, count: tickets.length };
});

// Assigned Support Admins receive only their own pending security-review tickets.
// Firestore browser queries are not used for this queue; scope is checked server-side.
exports.listAssignedSecurityReviewQueue = onCall(async (request) => {
  const reviewerUid = await requireUser(request);
  if (isSuperAdminUid(reviewerUid)) {
    throw new HttpsError("failed-precondition", "Super Admin-এর জন্য Global Review Queue ব্যবহার করুন।");
  }
  const adminSnap = await db.collection("adminAccounts").doc(reviewerUid).get();
  const account = adminSnap.exists ? adminSnap.data() : null;
  if (!account || account.role !== "support" || account.status !== "active") {
    throw new HttpsError("permission-denied", "শুধু সক্রিয় Support Admin নিজের Assign করা Appeal দেখতে পারবেন।");
  }
  const snapshot = await db.collection("securityReviewTickets")
    .where("assignedSupportUid", "==", reviewerUid)
    .where("status", "==", "pending")
    .orderBy("createdAt", "desc")
    .limit(100)
    .get();
  const tickets = snapshot.docs.map(doc => sanitizeSecurityReviewTicket(doc.id, doc.data()));
  await db.collection("adminAuditLogs").add({
    actorUid: reviewerUid,
    action: "list_assigned_security_review_queue",
    resultCount: tickets.length,
    createdAt: FieldValue.serverTimestamp()
  });
  return { tickets, count: tickets.length };
});

exports.assignSecurityReviewRequest = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const ticketId = String(request.data?.ticketId || "").trim();
  const supportUid = String(request.data?.supportUid || "").trim();
  if (!ticketId || !supportUid) throw new HttpsError("invalid-argument", "Ticket ও Support প্রতিনিধি নির্বাচন করুন।");
  const support = await db.collection("adminAccounts").doc(supportUid).get();
  if (!support.exists || support.data()?.role !== "support" || support.data()?.status !== "active") {
    throw new HttpsError("failed-precondition", "সক্রিয় Support Admin নির্বাচন করুন।");
  }
  const ref = db.collection("securityReviewTickets").doc(ticketId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    if (!snap.exists || snap.data()?.status !== "pending") throw new HttpsError("not-found", "Pending Review Ticket পাওয়া যায়নি।");
    tx.update(ref, { assignedSupportUid: supportUid, assignedBy: actorUid, assignedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    tx.create(db.collection("adminAuditLogs").doc(), {
      actorUid, targetId: ticketId, action: "security_review_assigned",
      supportUid, createdAt: FieldValue.serverTimestamp()
    });
  });
  return { success: true, ticketId, assignedSupportUid: supportUid };
});

exports.reviewSecurityReviewRequest = onCall(async (request) => {
  const reviewerUid = await requireUser(request);
  const ticketId = String(request.data?.ticketId || "").trim();
  const decision = String(request.data?.decision || "");
  const note = normalizeSupportMessage(request.data?.note || "");
  if (!ticketId || !["restore", "keep_restricted", "monitor"].includes(decision) || !note) {
    throw new HttpsError("invalid-argument", "Ticket, সিদ্ধান্ত ও ২-১০০০ অক্ষরের নোট দিন।");
  }
  const superAdmin = isSuperAdminUid(reviewerUid);
  const adminSnap = superAdmin ? null : await db.collection("adminAccounts").doc(reviewerUid).get();
  if (!superAdmin && (!adminSnap?.exists || adminSnap.data()?.role !== "support" || adminSnap.data()?.status !== "active")) {
    throw new HttpsError("permission-denied", "শুধু Super Admin বা সক্রিয় Support প্রতিনিধি Review করতে পারবেন।");
  }
  const ticketRef = db.collection("securityReviewTickets").doc(ticketId);
  await db.runTransaction(async tx => {
    const ticketSnap = await tx.get(ticketRef);
    if (!ticketSnap.exists) throw new HttpsError("not-found", "Review Ticket পাওয়া যায়নি।");
    const ticket = ticketSnap.data();
    if (ticket.status !== "pending") throw new HttpsError("failed-precondition", "এই Ticket আগেই Review করা হয়েছে।");
    if (!superAdmin && ticket.assignedSupportUid !== reviewerUid) {
      throw new HttpsError("permission-denied", "Ticketটি আপনাকে Assign করা হয়নি।");
    }
    const restrictionRef = db.collection("securityRestrictions").doc(ticket.customerUid);
    const nextStatus = decision === "restore" ? "restored" : decision === "monitor" ? "monitoring" : "restricted";
    tx.set(restrictionRef, {
      uid: ticket.customerUid, status: nextStatus, reason: ticket.reason,
      reviewNote: note, reviewedBy: reviewerUid, updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    tx.update(ticketRef, {
      status: "reviewed", decision, reviewNote: note, reviewedBy: reviewerUid,
      reviewedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(db.collection("adminAuditLogs").doc(), {
      actorUid: reviewerUid, targetUid: ticket.customerUid,
      targetId: ticketId, action: "security_review_" + decision,
      createdAt: FieldValue.serverTimestamp()
    });
  });
  return { success: true, ticketId, decision };
});



// Super Admin account listing exposes only operational identifiers and role/scope.
// Login email, phone, private profile fields and device/location data are never returned.
exports.listServiceAdminAccounts = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const snapshot = await db.collection("adminAccounts").get();
  const accounts = snapshot.docs.map(doc => sanitizeAdminAccount(doc.id, doc.data()));
  await db.collection("adminAuditLogs").add({
    actorUid,
    action: "list_service_admin_accounts",
    targetCollection: "adminAccounts",
    resultCount: accounts.length,
    createdAt: FieldValue.serverTimestamp()
  });
  return { accounts, count: accounts.length };
});

// -----------------------------------------------------------------------------
// Personal-device location sharing is disabled by the BLAZING-WAY privacy policy.
// Android location permission is used only for the active service flow and never
// grants Super Admin access to a person's device location.
exports.setDeviceLocationSharingConsent = onCall(async () => {
  throw new HttpsError("permission-denied", "Personal device location sharing is disabled.");
});

exports.publishDeviceLocation = onCall(async () => {
  throw new HttpsError("permission-denied", "Personal device location sharing is disabled.");
});

exports.getSuperAdminDeviceLocationShares = onCall(async () => {
  throw new HttpsError("permission-denied", "Personal device location viewing is disabled.");
});
