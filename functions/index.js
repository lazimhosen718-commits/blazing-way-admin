const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { setGlobalOptions } = require("firebase-functions/v2");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const crypto = require("node:crypto");
const { calculateRideCommissionSplit } = require("./ride-settlement");
const { isSuperAdminUid, SUPER_ADMIN_UID } = require("./admin-auth");
const { getEmergencyRiderKind, getEmergencyAssignmentAdminDecision } = require("./emergency-admin-policy");
const { normalizeAdminAccessScope } = require("./admin-scope");
const { normalizeCountryServiceRegistry } = require("./country-registry");
const { resolveOrderMarketForPoint, getOrderAdminScopeDecision, buildAdminOrderQueryScopes, buildSupportSectorQueryScopes } = require("./order-market-scope");
const { getVerifiedSosPhoneDecision, getSosAccuracyDecision, getRideSosEligibilityDecision, getSosRateLimitDecision } = require("./sos-policy");
const {
  MAX_RIDE_DISPATCH_DISTANCE_KM,
  hasValidGpsCoordinates,
  rideDistanceKm
} = require("./ride-dispatch-policy");

initializeApp();
const db = getFirestore();

setGlobalOptions({ region: "asia-south1", maxInstances: 10 });

function requireUser(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "লগইন করুন।");
  return request.auth.uid;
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
 * Unified Rider service visibility. Only Super Admin may enable Food/Parcel.
 * Missing settings fail closed; rider clients may read the public toggle document.
 */
exports.updateRiderServiceAvailability = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const input = request.data || {};
  const settings = {
    foodEnabled: input.foodEnabled === true,
    parcelEnabled: input.parcelEnabled === true,
    updatedBy: actorUid,
    updatedAt: FieldValue.serverTimestamp()
  };
  await db.collection("platformSettings").doc("riderServices").set(settings, { merge: true });
  await db.collection("adminAuditLogs").add({
    actorUid, action: "rider_service_availability_updated",
    values: { foodEnabled: settings.foodEnabled, parcelEnabled: settings.parcelEnabled },
    createdAt: FieldValue.serverTimestamp()
  });
  return { success: true, foodEnabled: settings.foodEnabled, parcelEnabled: settings.parcelEnabled };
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



/** Create a Ride booking only after trusted server-side market validation. */
exports.createRideBooking = onCall(async (request) => {
  const passengerId = requireUser(request);
  const input = request.data || {};
  const pickup = String(input.pickup || "").trim();
  const destination = String(input.destination || "").trim();
  const vehicleType = String(input.vehicleType || "").trim();
  const distanceKm = Number(input.distanceKm);
  const estimatedFare = Number(input.estimatedFare);
  const pickupLat = Number(input.pickupLat);
  const pickupLng = Number(input.pickupLng);
  const destinationLat = input.destinationLat == null ? null : Number(input.destinationLat);
  const destinationLng = input.destinationLng == null ? null : Number(input.destinationLng);
  const routeDistanceKm = input.routeDistanceKm == null ? distanceKm : Number(input.routeDistanceKm);

  if (pickup.length < 2 || pickup.length > 300 ||
      destination.length < 2 || destination.length > 300 ||
      !["bike", "car"].includes(vehicleType) ||
      !Number.isFinite(distanceKm) || distanceKm <= 0 || distanceKm > MAX_RIDE_DISPATCH_DISTANCE_KM ||
      !Number.isFinite(routeDistanceKm) || routeDistanceKm <= 0 || routeDistanceKm > MAX_RIDE_DISPATCH_DISTANCE_KM ||
      !Number.isFinite(estimatedFare) || estimatedFare <= 0 || estimatedFare > 50000 ||
      !hasValidGpsCoordinates(pickupLat, pickupLng) ||
      ((destinationLat === null) !== (destinationLng === null)) ||
      (destinationLat !== null && !hasValidGpsCoordinates(destinationLat, destinationLng))) {
    throw new HttpsError("invalid-argument", "Pickup/Destination, Vehicle, Fare, Distance ও GPS তথ্য সঠিকভাবে দিন।");
  }

  const [profileSnap, registrySnap] = await Promise.all([
    db.collection("passengerProfiles").doc(passengerId).get(),
    db.collection("platformConfig").doc("countryServiceRegistry").get()
  ]);
  if (!profileSnap.exists || profileSnap.data().role !== "passenger") {
    throw new HttpsError("permission-denied", "Customer Passenger অ্যাকাউন্ট প্রয়োজন।");
  }
  if (!registrySnap.exists) {
    throw new HttpsError("failed-precondition", "Country/Service Registry প্রস্তুত নয়; এই এলাকায় Ride চালু করা যায়নি।");
  }

  const serviceKey = vehicleType === "bike" ? "bike_ride" : "car_ride";
  const market = resolveOrderMarketForPoint(registrySnap.data(), [serviceKey], pickupLat, pickupLng);
  if (!market.allowed) {
    throw new HttpsError("failed-precondition", "Pickup GPS-এ Ride-এর সক্রিয় Country/Area পাওয়া যায়নি (" + market.reason + ")।");
  }

  const rideRef = db.collection("rideBookings").doc();
  await rideRef.create({
    passengerId,
    pickup,
    destination,
    vehicleType,
    distanceKm,
    estimatedFare: money(estimatedFare),
    pickupLat,
    pickupLng,
    ...(destinationLat !== null ? { destinationLat, destinationLng } : {}),
    routeDistanceKm,
    countryCode: market.countryCode,
    serviceKey: market.serviceKey,
    serviceAreaId: market.serviceAreaId,
    currencyCode: market.currencyCode,
    marketMetadataVersion: 1,
    marketMetadataSource: "server_registry",
    marketMetadataResolvedAt: FieldValue.serverTimestamp(),
    status: "pending",
    createdAt: FieldValue.serverTimestamp()
  });

  return { success: true, rideId: rideRef.id, status: "pending" };
});

exports.dispatchRideRequest = onCall(async (request) => {
  const passengerId = requireUser(request);
  const rideId = String(request.data?.rideId || "").trim();
  if (!rideId) throw new HttpsError("invalid-argument", "Ride ID প্রয়োজন।");
  const rideRef = db.collection("rideBookings").doc(rideId);
  const [rideSnap, settingsSnap, registrySnap] = await Promise.all([
    rideRef.get(),
    db.collection("platformSettings").doc("rideOperations").get(),
    db.collection("platformConfig").doc("countryServiceRegistry").get()
  ]);
  if (!rideSnap.exists) throw new HttpsError("not-found", "Ride পাওয়া যায়নি।");
  const ride = rideSnap.data();
  if (ride.passengerId !== passengerId) throw new HttpsError("permission-denied", "এটি আপনার Ride নয়।");
  if (ride.status !== "pending" || ride.driverId) throw new HttpsError("failed-precondition", "Ride আর Dispatch করা যাবে না।");

  if (!hasValidGpsCoordinates(ride.pickupLat, ride.pickupLng)) {
    throw new HttpsError("failed-precondition", "সঠিক Pickup GPS ছাড়া Ride Dispatch করা যাবে না। ফোনের Location চালু করে আবার চেষ্টা করুন।");
  }
  if (!registrySnap.exists) {
    throw new HttpsError("failed-precondition", "Country/Service Registry প্রস্তুত নয়; এই এলাকায় Ride চালু করা যায়নি।");
  }
  const rideServiceKey = ride.vehicleType === "bike" ? "bike_ride"
    : ride.vehicleType === "car" ? "car_ride" : "";
  if (!rideServiceKey) throw new HttpsError("failed-precondition", "Ride Vehicle Type সঠিক নয়।");
  const rideMarket = resolveOrderMarketForPoint(
    registrySnap.data(), [rideServiceKey], Number(ride.pickupLat), Number(ride.pickupLng)
  );
  if (!rideMarket.allowed) {
    throw new HttpsError("failed-precondition", "Pickup GPS-এ Ride-এর সক্রিয় Country/Area পাওয়া যায়নি (" + rideMarket.reason + ")।");
  }
  await rideRef.update({
    countryCode: rideMarket.countryCode,
    serviceKey: rideMarket.serviceKey,
    serviceAreaId: rideMarket.serviceAreaId,
    currencyCode: rideMarket.currencyCode,
    marketMetadataVersion: 1,
    marketMetadataSource: "server_registry",
    marketMetadataResolvedAt: FieldValue.serverTimestamp()
  });
  const radiusKm = MAX_RIDE_DISPATCH_DISTANCE_KM;
  const presenceSnap = await db.collection("driverPresence").where("online", "==", true).get();
  const eligible = [];
  for (const presence of presenceSnap.docs) {
    const driverId = presence.id;
    const p = presence.data();
    if (driverId === passengerId || !hasValidGpsCoordinates(p.lat, p.lng)) continue;
    const updatedMs = p.updatedAt?.toMillis ? p.updatedAt.toMillis() : 0;
    if (!updatedMs || Date.now() - updatedMs > 120000) continue;
    const profileSnap = await db.collection("driverApplications").doc(driverId).get();
    if (!profileSnap.exists) continue;
    const profile = profileSnap.data();
    if (profile.status !== "approved" || profile.vehicleType !== ride.vehicleType) continue;
    const distanceKm = rideDistanceKm(ride.pickupLat, ride.pickupLng, p.lat, p.lng);
    if (distanceKm > radiusKm) continue;
    eligible.push({ driverId, driverName: profile.fullName || "Driver", distanceKm });
  }
  eligible.sort((a,b) => {
    return a.distanceKm - b.distanceKm;
  });
  const selected = eligible.slice(0, 5);
  if (!selected.length) return {
    success: true, offersSent: 0,
    message: "২০০ কিমির মধ্যে GPS-সহ কোনো সক্রিয় উপযুক্ত Driver পাওয়া যায়নি।"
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
    dispatchMode: "nearest_gps"
  });
  await batch.commit();
  return {
    success: true, offersSent: selected.length,
    dispatchMode: "nearest_gps",
    message: "২০০ কিমির মধ্যে নিকটতম উপযুক্ত Driver-দের কাছে Request পাঠানো হয়েছে।"
  };
});


/**
 * Every minute, escalate pending rides whose current driver-offer wave timed out.
 * Sends the next five nearest eligible drivers, excluding drivers already offered.
 * Cloud Scheduler is provisioned automatically by Firebase on deployment.
 */
exports.escalateTimedOutRideRequests = onSchedule("every 1 minutes", async () => {
  const pendingSnap = await db.collection("rideBookings")
    .where("status", "==", "pending")
    .limit(50)
    .get();

  for (const rideDoc of pendingSnap.docs) {
    const ride = rideDoc.data();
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
      if (current.status !== "pending" || current.driverId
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
    if (!hasValidGpsCoordinates(ride.pickupLat, ride.pickupLng)) {
      await rideRef.update({
        dispatchExhausted: true,
        dispatchExhaustedAt: FieldValue.serverTimestamp(),
        dispatchFailureReason: "pickup_gps_missing"
      });
      continue;
    }
    const radiusKm = MAX_RIDE_DISPATCH_DISTANCE_KM;
    const presenceSnap = await db.collection("driverPresence").where("online", "==", true).get();
    const candidates = [];

    for (const presence of presenceSnap.docs) {
      const driverId = presence.id;
      const p = presence.data();
      if (alreadyOffered.has(driverId) || driverId === ride.passengerId
          || !hasValidGpsCoordinates(p.lat, p.lng)) continue;
      const updatedMs = p.updatedAt?.toMillis ? p.updatedAt.toMillis() : 0;
      if (!updatedMs || Date.now() - updatedMs > 120000) continue;
      const profileSnap = await db.collection("driverApplications").doc(driverId).get();
      if (!profileSnap.exists) continue;
      const profile = profileSnap.data();
      if (profile.status !== "approved" || profile.vehicleType !== ride.vehicleType) continue;
      const distanceKm = rideDistanceKm(ride.pickupLat, ride.pickupLng, p.lat, p.lng);
      if (distanceKm > radiusKm) continue;
      candidates.push({driverId, distanceKm});
    }

    candidates.sort((a,b) => {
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
  const driverId = requireUser(request);
  const rideId = String(request.data?.rideId || "").trim();
  if (!rideId) throw new HttpsError("invalid-argument", "Ride ID প্রয়োজন।");
  const driverSnap = await db.collection("driverApplications").doc(driverId).get();
  if (!driverSnap.exists || driverSnap.data().status !== "approved") throw new HttpsError("permission-denied", "অনুমোদিত Driver হতে হবে।");
  const rideRef = db.collection("rideBookings").doc(rideId);
  const offerRef = db.collection("rideOffers").doc(rideId + "_" + driverId);
  await db.runTransaction(async tx => {
    const [rideSnap, offerSnap] = await Promise.all([tx.get(rideRef), tx.get(offerRef)]);
    if (!rideSnap.exists || !offerSnap.exists || offerSnap.data().status !== "pending") throw new HttpsError("not-found", "Ride Offer আর পাওয়া যাচ্ছে না।");
    const ride = rideSnap.data();
    if (driverSnap.data().vehicleType !== ride.vehicleType) {
      throw new HttpsError("permission-denied", "এই Vehicle Type-এর Ride গ্রহণ করার অনুমতি আপনার নেই।");
    }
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
  const uid = requireUser(request);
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
  const driverId = requireUser(request);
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
exports.setDriverPayoutPreference = onCall(async (request) => {
  const uid = requireUser(request);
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
  const uid = requireUser(request);
  const amount = money(request.data?.amount);
  const method = String(request.data?.method || "").trim().toLowerCase();
  const accountNumber = String(request.data?.accountNumber || "").trim();
  const walletType = String(request.data?.walletType || "passenger").trim();

  const methods = ["bkash", "nagad", "rocket", "bank"];
  if (amount <= 0 || !methods.includes(method) || accountNumber.length < 5 || accountNumber.length > 80) {
    throw new HttpsError("invalid-argument", "টাকার পরিমাণ, পেমেন্ট মাধ্যম ও অ্যাকাউন্ট নম্বর সঠিকভাবে দিন।");
  }
  if (!["passenger", "driver"].includes(walletType)) throw new HttpsError("invalid-argument", "অবৈধ walletType।");

  const walletRef = db.collection(walletType === "driver" ? "driverWallets" : "passengerWallets").doc(uid);
  const requestRef = db.collection("withdrawalRequests").doc();
  const fee = walletType === "driver" ? 0 : 5;
  const totalDebit = money(amount + fee);

  await db.runTransaction(async (tx) => {
    const walletSnap = await tx.get(walletRef);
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
    tx.set(requestRef, {
      userId: uid,
      walletType,
      amount,
      fee,
      totalDebited: totalDebit,
      method,
      accountNumber,
      status: "pending",
      createdAt: FieldValue.serverTimestamp()
    });
    tx.set(db.collection("walletTransactions").doc(), {
      userId: uid,
      type: "withdrawal_requested",
      amount,
      fee,
      totalDebited: totalDebit,
      withdrawalRequestId: requestRef.id,
      createdAt: FieldValue.serverTimestamp()
    });
  });

  return { success: true, withdrawalRequestId: requestRef.id, amount, fee, totalDebited: totalDebit, status: "pending" };
});


/**
 * FOOD DELIVERY: Merchant accepts a pending order.
 * A fixed BDT 1 fee is deducted once, atomically with the order update.
 */
exports.acceptFoodOrder = onCall(async (request) => {
  const uid = requireUser(request);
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
      currency: "BDT",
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
  const uid = requireUser(request);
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
  const uid = requireUser(request);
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
      currency: "BDT",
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
  const uid = requireUser(request);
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
  const uid = requireUser(request);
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
/** Customer creates a Public SOS with market scope resolved only by the server registry. */
exports.createPublicSosRequest = onCall(async (request) => {
  const uid = requireUser(request);
  const input = request.data || {};
  const pickupLat = Number(input.pickupLat);
  const pickupLng = Number(input.pickupLng);
  const customerPhone = String(input.customerPhone || "").trim();
  const accuracyDecision = getSosAccuracyDecision(input.accuracy);
  if (!Number.isFinite(pickupLat) || pickupLat < -90 || pickupLat > 90
      || !Number.isFinite(pickupLng) || pickupLng < -180 || pickupLng > 180
      || !accuracyDecision.allowed
      || !/^(01[3-9][0-9]{8}|\+[1-9][0-9]{7,14})$/.test(customerPhone)) {
    throw new HttpsError("invalid-argument", "সঠিক GPS ও ফোন নম্বর প্রয়োজন।");
  }
  const [customerSnap, registrySnap] = await Promise.all([
    db.collection("passengerProfiles").doc(uid).get(),
    db.collection("platformConfig").doc("countryServiceRegistry").get()
  ]);
  if (!customerSnap.exists || customerSnap.data().role !== "passenger") {
    throw new HttpsError("permission-denied", "Customer অ্যাকাউন্ট প্রয়োজন।");
  }
  const phoneDecision = getVerifiedSosPhoneDecision({
    profilePhone: String(customerSnap.data().phone || customerSnap.data().mobile || "").trim(),
    authPhone: typeof request.auth.token.phone_number === "string" ? request.auth.token.phone_number : ""
  });
  if (!phoneDecision.allowed
      || !getVerifiedSosPhoneDecision({ profilePhone: customerPhone, authPhone: phoneDecision.phone || "" }).allowed) {
    throw new HttpsError("permission-denied", "Firebase-এ যাচাইকৃত এবং Customer Profile-এর সঙ্গে মেলা ফোন নম্বর প্রয়োজন।");
  }
  if (!registrySnap.exists) throw new HttpsError("failed-precondition", "Country/Service Registry প্রস্তুত নয়।");
  const market = resolveOrderMarketForPoint(registrySnap.data(), ["customer_support"], pickupLat, pickupLng);
  if (!market.allowed) throw new HttpsError("failed-precondition", "এই GPS এলাকায় BLAZING-WAY Support SOS চালু নেই।");
  const ref = db.collection("publicSosRequests").doc();
  const rateRef = db.collection("sosRateLimits").doc(uid);
  await db.runTransaction(async (tx) => {
    const rateSnap = await tx.get(rateRef);
    const rateDecision = getSosRateLimitDecision({ state: rateSnap.exists ? rateSnap.data() : null });
    if (!rateDecision.allowed) {
      throw new HttpsError("resource-exhausted", "অল্প সময়ে অতিরিক্ত SOS পাঠানো হয়েছে। কিছুক্ষণ পর আবার চেষ্টা করুন।");
    }
    tx.create(ref, {
      customerId: uid, customerPhone, pickupLat, pickupLng,
      accuracy: accuracyDecision.accuracy,
      message: "Customer BLAZING-WAY Public SOS সহায়তা চেয়েছেন।",
      status: "open", createdAt: FieldValue.serverTimestamp(),
      countryCode: market.countryCode, serviceKey: market.serviceKey,
      serviceAreaId: market.serviceAreaId, currencyCode: market.currencyCode,
      marketMetadataVersion: 1, marketMetadataSource: "server_registry",
      marketMetadataResolvedAt: FieldValue.serverTimestamp()
    });
    tx.set(rateRef, { ...rateDecision.state, updatedAt: FieldValue.serverTimestamp() });
  });
  return { success: true, requestId: ref.id, status: "open" };
});

/** Customer creates a private SOS only for their currently assigned approved Ride driver. */
exports.createRideSosAlert = onCall(async (request) => {
  const uid = requireUser(request);
  const input = request.data || {};
  const rideId = String(input.rideId || "").trim();
  const pickupLat = Number(input.pickupLat);
  const pickupLng = Number(input.pickupLng);
  const accuracyDecision = getSosAccuracyDecision(input.accuracy);
  if (!rideId || rideId.length > 160
      || !Number.isFinite(pickupLat) || pickupLat < -90 || pickupLat > 90
      || !Number.isFinite(pickupLng) || pickupLng < -180 || pickupLng > 180
      || !accuracyDecision.allowed) {
    throw new HttpsError("invalid-argument", "Ride ID ও সঠিক GPS প্রয়োজন।");
  }

  const rideRef = db.collection("rideBookings").doc(rideId);
  const customerRef = db.collection("passengerProfiles").doc(uid);
  const sosRef = db.collection("rideSosAlerts").doc(rideId);
  const rateRef = db.collection("sosRateLimits").doc(uid);

  // Re-read the Ride, Customer, existing SOS and rate limit in one transaction.
  // This prevents a stale pre-transaction check from creating SOS after a
  // Ride has completed, been cancelled, or had its assignment changed.
  await db.runTransaction(async (tx) => {
    const [rideSnap, customerSnap, existingSosSnap, rateSnap] = await Promise.all([
      tx.get(rideRef),
      tx.get(customerRef),
      tx.get(sosRef),
      tx.get(rateRef)
    ]);
    if (!rideSnap.exists || !customerSnap.exists || customerSnap.data().role !== "passenger") {
      throw new HttpsError("permission-denied", "সঠিক Customer ও Ride পাওয়া যায়নি।");
    }
    if (existingSosSnap.exists) {
      throw new HttpsError("already-exists", "এই Ride-এর জন্য SOS ইতিমধ্যে পাঠানো হয়েছে।");
    }

    const ride = rideSnap.data();
    const driverId = typeof ride.driverId === "string" ? ride.driverId.trim() : "";
    if (!driverId) {
      throw new HttpsError("failed-precondition", "Assigned Ride Driver পাওয়া যায়নি।");
    }
    const driverRef = db.collection("driverApplications").doc(driverId);
    const driverSnap = await tx.get(driverRef);
    const eligibility = getRideSosEligibilityDecision({
      ride,
      customer: customerSnap.data(),
      driver: driverSnap.exists ? driverSnap.data() : null,
      uid
    });
    if (!eligibility.allowed) {
      throw new HttpsError("failed-precondition", "শুধু নিজের Active Ride-এর অনুমোদিত Bike/Car Driver-এর জন্য SOS পাঠানো যাবে।");
    }

    const phoneDecision = getVerifiedSosPhoneDecision({
      profilePhone: String(customerSnap.data().phone || customerSnap.data().mobile || "").trim(),
      authPhone: typeof request.auth.token.phone_number === "string" ? request.auth.token.phone_number : ""
    });
    if (!phoneDecision.allowed) {
      throw new HttpsError("failed-precondition", "Ride SOS-এর জন্য Firebase-এ যাচাইকৃত এবং Profile-এর সঙ্গে মেলা ফোন নম্বর প্রয়োজন।");
    }
    const customerPhone = phoneDecision.phone;

    const rateDecision = getSosRateLimitDecision({ state: rateSnap.exists ? rateSnap.data() : null });
    if (!rateDecision.allowed) {
      throw new HttpsError("resource-exhausted", "অল্প সময়ে অতিরিক্ত SOS পাঠানো হয়েছে। Support-এর সঙ্গে যোগাযোগ করুন।");
    }
    tx.create(sosRef, {
      rideId, customerId: uid, assignedRiderId: driverId, customerPhone,
      pickupLat, pickupLng,
      accuracy: accuracyDecision.accuracy,
      message: "Customer জরুরি সাহায্য চেয়েছেন।", status: "open",
      createdAt: FieldValue.serverTimestamp()
    });
    tx.set(rateRef, { ...rateDecision.state, updatedAt: FieldValue.serverTimestamp() });
  });

  return { success: true, rideId, status: "open" };
});

exports.placeEmergencyDeliveryOrder = onCall(async (request) => {
  const uid = requireUser(request);
  const input = request.data || {};
  const serviceType = String(input.serviceType || "").trim();
  const items = String(input.items || "").trim();
  const deliveryAddress = String(input.deliveryAddress || "").trim();
  const customerPhone = String(input.customerPhone || "").trim();
  const pickupLat = Number(input.pickupLat);
  const pickupLng = Number(input.pickupLng);
  const notes = String(input.notes || "").trim();
  if (!["Medicine", "Grocery", "Emergency Essentials"].includes(serviceType)
      || items.length < 2 || items.length > 2000
      || deliveryAddress.length < 4 || deliveryAddress.length > 500
      || !/^01[3-9][0-9]{8}$/.test(customerPhone)
      || !Number.isFinite(pickupLat) || pickupLat < -90 || pickupLat > 90
      || !Number.isFinite(pickupLng) || pickupLng < -180 || pickupLng > 180) {
    throw new HttpsError("invalid-argument", "GPS, পণ্যের বিবরণ, ঠিকানা ও সঠিক মোবাইল নম্বর দিন।");
  }
  const customerRef = db.collection("passengerProfiles").doc(uid);
  const registryRef = db.collection("platformConfig").doc("countryServiceRegistry");
  const [customerSnap, registrySnap] = await Promise.all([customerRef.get(), registryRef.get()]);
  if (!customerSnap.exists || customerSnap.data().role !== "passenger") {
    throw new HttpsError("permission-denied", "Customer অ্যাকাউন্ট প্রয়োজন।");
  }
  if (!registrySnap.exists) {
    throw new HttpsError("failed-precondition", "Country/Service Registry প্রস্তুত নয়; এই এলাকায় Emergency Service চালু করা যায়নি।");
  }
  const serviceKeys = serviceType === "Medicine" ? ["emergency_medicine"]
    : serviceType === "Grocery" ? ["emergency_grocery"] : ["emergency_products"];
  const market = resolveOrderMarketForPoint(registrySnap.data(), serviceKeys, pickupLat, pickupLng);
  if (!market.allowed) {
    throw new HttpsError("failed-precondition", "GPS অবস্থানে Emergency Service-এর সক্রিয় Country/Area পাওয়া যায়নি (" + market.reason + ")।");
  }
  const orderRef = db.collection("emergencyDeliveryOrders").doc();
  await orderRef.create({
    customerId: uid,
    customerName: String(customerSnap.data().fullName || ""),
    customerPhone,
    serviceType,
    items,
    deliveryAddress,
    pickupLat,
    pickupLng,
    countryCode: market.countryCode,
    serviceKey: market.serviceKey,
    serviceAreaId: market.serviceAreaId,
    currencyCode: market.currencyCode,
    marketMetadataVersion: 1,
    marketMetadataSource: "server_registry",
    marketMetadataResolvedAt: FieldValue.serverTimestamp(),
    notes: notes.slice(0, 500),
    status: "pending",
    assignedRiderId: null,
    dispatchMode: "pending_nearest_eligible_rider",
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  });
  return { success: true, orderId: orderRef.id, status: "pending",
    message: "জরুরি অর্ডার জমা হয়েছে। Rider Dispatch সংযোগ এখনো সক্রিয় না থাকলে Admin-এর মাধ্যমে বরাদ্দ করতে হবে।" };
});

/** Super Admin emergency queue access uses trusted Admin SDK reads to avoid stale client Rules deployments. */
exports.listEmergencyDeliveryOrders = onCall(async (request) => {
  requireSuperAdmin(request);
  const snapshot = await db.collection("emergencyDeliveryOrders").limit(250).get();
  const orders = snapshot.docs.map((doc) => {
    const data = doc.data();
    return {
      id: doc.id,
      serviceType: String(data.serviceType || "Emergency"),
      items: String(data.items || ""),
      deliveryAddress: String(data.deliveryAddress || ""),
      customerPhone: String(data.customerPhone || ""),
      status: String(data.status || "pending"),
      assignedRiderId: data.assignedRiderId || null,
      createdAtMillis: data.createdAt?.toMillis ? data.createdAt.toMillis() : 0
    };
  });
  orders.sort((a, b) => b.createdAtMillis - a.createdAtMillis);
  return { success: true, orders };
});

/** Assign an Emergency order transactionally to an approved, service-eligible rider. */
exports.assignEmergencyDeliveryOrder = onCall(async (request) => {
  const actorUid = requireUser(request);
  const orderId = String(request.data?.orderId || "").trim();
  const riderUid = String(request.data?.riderUid || "").trim();
  if (!orderId || orderId.includes("/") || !riderUid || riderUid.includes("/")) {
    throw new HttpsError("invalid-argument", "Emergency Order ও Rider নির্বাচন সঠিক নয়।");
  }
  const orderRef = db.collection("emergencyDeliveryOrders").doc(orderId);
  const driverRef = db.collection("driverApplications").doc(riderUid);
  const foodRef = db.collection("foodRiderProfiles").doc(riderUid);
  const parcelRef = db.collection("parcelRiderProfiles").doc(riderUid);
  const adminRef = db.collection("adminAccounts").doc(actorUid);
  const riderControlRef = db.collection("accountControlStates").doc(riderUid);
  await db.runTransaction(async (tx) => {
    const registryRef = db.collection("platformConfig").doc("countryServiceRegistry");
    const [orderSnap, driverSnap, foodSnap, parcelSnap, adminSnap, riderControlSnap, registrySnap] = await Promise.all([
      tx.get(orderRef), tx.get(driverRef), tx.get(foodRef), tx.get(parcelRef), tx.get(adminRef),
      tx.get(riderControlRef), tx.get(registryRef)
    ]);
    if (!orderSnap.exists) throw new HttpsError("not-found", "Emergency Order পাওয়া যায়নি।");
    const order = orderSnap.data();
    const adminDecision = getEmergencyAssignmentAdminDecision({
      uid: actorUid,
      superAdminUid: SUPER_ADMIN_UID,
      adminAccount: adminSnap.exists ? adminSnap.data() : null,
      order
    });
    if (!adminDecision.allowed) {
      throw new HttpsError("permission-denied", "শুধু Super Admin অথবা সক্রিয় Parcel Admin trusted Emergency market-এর Order বরাদ্দ করতে পারবেন।");
    }
    // Parcel Admin assignment must re-check the order against the current active
    // Country/Service/Area Registry, not merely trust metadata stamped at order time.
    if (actorUid !== SUPER_ADMIN_UID) {
      if (!registrySnap.exists) {
        throw new HttpsError("failed-precondition", "Country/Service Registry পাওয়া যায়নি; Emergency assignment বন্ধ।");
      }
      const marketDecision = getOrderAdminScopeDecision(order, adminSnap.data(), registrySnap.data());
      if (!marketDecision.allowed) {
        throw new HttpsError("permission-denied", "এই Emergency Order-এর Country/Service/Area এখন সক্রিয় নয় বা Parcel Admin scope-এর বাইরে।");
      }
    }
    if (order.status !== "pending" || order.assignedRiderId) {
      throw new HttpsError("failed-precondition", "এই Emergency Order আর Pending নেই।");
    }
    const riderKind = getEmergencyRiderKind({
      driverApplication: driverSnap.exists ? driverSnap.data() : null,
      foodRiderProfile: foodSnap.exists ? foodSnap.data() : null,
      parcelRiderProfile: parcelSnap.exists ? parcelSnap.data() : null,
      accountControlState: riderControlSnap.exists ? riderControlSnap.data() : null
    });
    if (!riderKind) throw new HttpsError("failed-precondition", "শুধু Approved Bike/Car, Food বা Parcel Rider-কে বরাদ্দ করা যাবে।");
    tx.update(orderRef, {
      assignedRiderId: riderUid,
      assignedRiderType: riderKind,
      status: "assigned",
      assignedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(db.collection("adminAuditLogs").doc(), {
      actorUid,
      action: "emergency_delivery_assigned",
      orderId,
      riderUid,
      riderKind,
      createdAt: FieldValue.serverTimestamp()
    });
  });
  return { success: true, orderId, riderUid, status: "assigned" };
});

/** Customer submits a GPS-verified Parcel Delivery request. */
exports.placeParcelOrder = onCall(async (request) => {
  const uid = requireUser(request);
  const input = request.data || {};
  const pickupAddress = String(input.pickupAddress || "").trim();
  const deliveryAddress = String(input.deliveryAddress || "").trim();
  const receiverName = String(input.receiverName || "").trim();
  const receiverPhone = String(input.receiverPhone || "").trim();
  const parcelDescription = String(input.parcelDescription || "").trim();
  const pickupLat = Number(input.pickupLat);
  const pickupLng = Number(input.pickupLng);
  if (!pickupAddress || pickupAddress.length > 500 || !deliveryAddress || deliveryAddress.length > 500
      || receiverName.length < 2 || receiverName.length > 200
      || !/^01[3-9][0-9]{8}$/.test(receiverPhone)
      || parcelDescription.length < 2 || parcelDescription.length > 2000
      || !Number.isFinite(pickupLat) || pickupLat < -90 || pickupLat > 90
      || !Number.isFinite(pickupLng) || pickupLng < -180 || pickupLng > 180) {
    throw new HttpsError("invalid-argument", "GPS, ঠিকানা, Receiver ও Parcel-এর তথ্য সঠিকভাবে দিন।");
  }
  const [profileSnap, registrySnap] = await Promise.all([
    db.collection("passengerProfiles").doc(uid).get(),
    db.collection("platformConfig").doc("countryServiceRegistry").get()
  ]);
  if (!profileSnap.exists || profileSnap.data().role !== "passenger") {
    throw new HttpsError("permission-denied", "Customer অ্যাকাউন্ট প্রয়োজন।");
  }
  if (!registrySnap.exists) {
    throw new HttpsError("failed-precondition", "Country/Service Registry প্রস্তুত নয়; এই এলাকায় Parcel Service চালু করা যায়নি.");
  }
  const market = resolveOrderMarketForPoint(registrySnap.data(), ["parcel"], pickupLat, pickupLng);
  if (!market.allowed) {
    throw new HttpsError("failed-precondition", "GPS অবস্থানে Parcel Service-এর সক্রিয় Country/Area পাওয়া যায়নি (" + market.reason + ")।");
  }
  const orderRef = db.collection("parcelOrders").doc();
  await orderRef.create({
    customerId: uid,
    customerName: String(profileSnap.data().fullName || "Customer"),
    customerPhone: String(profileSnap.data().phone || ""),
    pickupAddress, pickupLat, pickupLng, deliveryAddress,
    receiverName, receiverPhone, parcelDescription,
    countryCode: market.countryCode, serviceKey: market.serviceKey,
    serviceAreaId: market.serviceAreaId, currencyCode: market.currencyCode,
    marketMetadataVersion: 1, marketMetadataSource: "server_registry",
    marketMetadataResolvedAt: FieldValue.serverTimestamp(),
    status: "pending", assignedRiderId: null,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
  });
  return { success: true, orderId: orderRef.id, status: "pending" };
});

/** Customer submits a GPS-verified Business Delivery request. */
exports.placeBusinessDeliveryOrder = onCall(async (request) => {
  const uid = requireUser(request);
  const input = request.data || {};
  const businessName = String(input.businessName || "").trim();
  const contactName = String(input.contactName || "").trim();
  const contactPhone = String(input.contactPhone || "").trim();
  const pickupAddress = String(input.pickupAddress || "").trim();
  const deliveryAddress = String(input.deliveryAddress || "").trim();
  const productDescription = String(input.productDescription || "").trim();
  const pickupLat = Number(input.pickupLat);
  const pickupLng = Number(input.pickupLng);
  if (businessName.length < 2 || businessName.length > 200 || contactName.length < 2 || contactName.length > 200
      || !/^01[3-9][0-9]{8}$/.test(contactPhone)
      || pickupAddress.length < 4 || pickupAddress.length > 500
      || deliveryAddress.length < 4 || deliveryAddress.length > 500
      || productDescription.length < 2 || productDescription.length > 2000
      || !Number.isFinite(pickupLat) || pickupLat < -90 || pickupLat > 90
      || !Number.isFinite(pickupLng) || pickupLng < -180 || pickupLng > 180) {
    throw new HttpsError("invalid-argument", "GPS, Business, Contact ও Delivery তথ্য সঠিকভাবে দিন।");
  }
  const [profileSnap, registrySnap] = await Promise.all([
    db.collection("passengerProfiles").doc(uid).get(),
    db.collection("platformConfig").doc("countryServiceRegistry").get()
  ]);
  if (!profileSnap.exists || profileSnap.data().role !== "passenger") {
    throw new HttpsError("permission-denied", "Customer অ্যাকাউন্ট প্রয়োজন।");
  }
  if (!registrySnap.exists) {
    throw new HttpsError("failed-precondition", "Country/Service Registry প্রস্তুত নয়; এই এলাকায় Business Delivery চালু করা যায়নি।");
  }
  const market = resolveOrderMarketForPoint(registrySnap.data(), ["business_delivery"], pickupLat, pickupLng);
  if (!market.allowed) {
    throw new HttpsError("failed-precondition", "GPS অবস্থানে Business Delivery-এর সক্রিয় Country/Area পাওয়া যায়নি (" + market.reason + ")।");
  }
  const orderRef = db.collection("businessDeliveryOrders").doc();
  await orderRef.create({
    customerId: uid, businessName, contactName, contactPhone,
    pickupAddress, pickupLat, pickupLng, deliveryAddress, productDescription,
    countryCode: market.countryCode, serviceKey: market.serviceKey,
    serviceAreaId: market.serviceAreaId, currencyCode: market.currencyCode,
    marketMetadataVersion: 1, marketMetadataSource: "server_registry",
    marketMetadataResolvedAt: FieldValue.serverTimestamp(),
    status: "pending", assignedRiderId: null,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp()
  });
  return { success: true, orderId: orderRef.id, status: "pending" };
});

exports.placeFoodOrder = onCall(async (request) => {
  const uid = requireUser(request);
  const merchantId = String(request.data?.merchantId || "").trim();
  const deliveryAddress = String(request.data?.deliveryAddress || "").trim();
  const customerPhone = String(request.data?.customerPhone || "").trim();
  const deliveryLat = Number(request.data?.deliveryLat);
  const deliveryLng = Number(request.data?.deliveryLng);
  const rawItems = request.data?.items;

  if (!Number.isFinite(deliveryLat) || deliveryLat < -90 || deliveryLat > 90
      || !Number.isFinite(deliveryLng) || deliveryLng < -180 || deliveryLng > 180) {
    throw new HttpsError("failed-precondition", "অর্ডারের আগে ফোনের GPS/Location চালু করে বর্তমান অবস্থান দিন।");
  }

  if (!merchantId || merchantId.includes("/") || !deliveryAddress || deliveryAddress.length > 500
      || !/^01[3-9][0-9]{8}$/.test(customerPhone) || !Array.isArray(rawItems)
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
  const registryRef = db.collection("platformConfig").doc("countryServiceRegistry");
  const orderRef = db.collection("foodOrders").doc();
  let orderTotal = 0;
  let merchantName = "";
  const lineItems = [];

  await db.runTransaction(async (tx) => {
    const [customerSnap, merchantSnap, registrySnap] = await Promise.all([
      tx.get(customerRef), tx.get(merchantRef), tx.get(registryRef)
    ]);
    if (!customerSnap.exists || customerSnap.data().role !== "food_customer") {
      throw new HttpsError("permission-denied", "Food Customer অ্যাকাউন্ট প্রয়োজন।");
    }
    if (!merchantSnap.exists || merchantSnap.data().role !== "merchant" || merchantSnap.data().status !== "approved") {
      throw new HttpsError("failed-precondition", "এই Merchant বর্তমানে অর্ডার নিতে পারবেন না।");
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
    if (!registrySnap.exists) {
      throw new HttpsError("failed-precondition", "Country/Service Registry প্রস্তুত নয়; এই এলাকায় Food Service চালু করা যায়নি।");
    }
    const market = resolveOrderMarketForPoint(registrySnap.data(), ["food"], deliveryLat, deliveryLng);
    if (!market.allowed) {
      throw new HttpsError("failed-precondition", "GPS অবস্থানে Food Service-এর সক্রিয় Country/Area পাওয়া যায়নি (" + market.reason + ")।");
    }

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
      countryCode: market.countryCode,
      serviceKey: market.serviceKey,
      serviceAreaId: market.serviceAreaId,
      currencyCode: market.currencyCode,
      marketMetadataVersion: 1,
      marketMetadataSource: "server_registry",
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

  return { success: true, orderId: orderRef.id, subtotal: orderTotal, status: "pending" };
});

/**
 * FOOD DELIVERY: Rider updates delivery progress after accepting assignment.
 * Only the assigned rider can move an accepted order to picked_up/delivered.
 */
exports.updateFoodDeliveryStatus = onCall(async (request) => {
  const uid = requireUser(request);
  const orderId = String(request.data?.orderId || "").trim();
  const nextStatus = String(request.data?.status || "").trim();
  if (!orderId || orderId.includes("/") || !["picked_up", "delivered"].includes(nextStatus)) {
    throw new HttpsError("invalid-argument", "সঠিক orderId এবং picked_up/delivered status দিন।");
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
exports.saveCountryServiceRegistry = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const normalized = normalizeCountryServiceRegistry(request.data || {});
  if (!normalized.valid) {
    throw new HttpsError("invalid-argument", "Country Registry validation failed: " + normalized.reason);
  }
  const ref = db.collection("platformConfig").doc("countryServiceRegistry");
  const auditRef = db.collection("adminAuditLogs").doc();
  const countryCodes = Object.keys(normalized.registry.countries);
  let previousCountryCodes = [];
  await db.runTransaction(async (tx) => {
    const previous = await tx.get(ref);
    previousCountryCodes = previous.exists ? Object.keys(previous.data().countries || {}) : [];
    tx.set(ref, {
      ...normalized.registry,
      schemaVersion: 1,
      updatedBy: actorUid,
      updatedAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, {
      actorUid,
      action: "country_service_registry_saved",
      previousCountryCodes,
      countryCodes,
      createdAt: FieldValue.serverTimestamp()
    });
  });
  return {
    success: true,
    countryCodes,
    previousCountryCodes,
    registryPath: "platformConfig/countryServiceRegistry"
  };
});


/** Return trusted active Country/Service/Area partitions for the caller's canonical Service Admin role. */
exports.getAdminOrderQueryScopes = onCall(async (request) => {
  const uid = requireUser(request);
  if (isSuperAdminUid(uid)) throw new HttpsError("failed-precondition", "Super Admin-এর জন্য global order query আলাদাভাবে অনুমোদিত।");
  const adminSnap = await db.collection("adminAccounts").doc(uid).get();
  if (!adminSnap.exists) throw new HttpsError("permission-denied", "Service Admin অনুমতি পাওয়া যায়নি।");
  const admin = adminSnap.data();
  if (admin.status !== "active") throw new HttpsError("permission-denied", "সক্রিয় Service Admin অনুমতি প্রয়োজন।");
  const registrySnap = await db.collection("platformConfig").doc("countryServiceRegistry").get();
  const plan = buildAdminOrderQueryScopes(admin, registrySnap.exists ? registrySnap.data() : null);
  if (!plan.allowed) throw new HttpsError("failed-precondition", "Admin Order Query Scope তৈরি করা যায়নি: " + plan.reason);
  return { success: true, serviceKeys: plan.serviceKeys, partitions: plan.partitions };
});

/** Return trusted active Country/Service/Area partitions for Support Admin reads. */
exports.getSupportSectorQueryScopes = onCall(async (request) => {
  const uid = requireUser(request);
  const adminSnap = await db.collection("adminAccounts").doc(uid).get();
  if (!adminSnap.exists) throw new HttpsError("permission-denied", "Support Admin অনুমতি পাওয়া যায়নি।");
  const admin = adminSnap.data();
  if (admin.status !== "active" || admin.role !== "support") {
    throw new HttpsError("permission-denied", "সক্রিয় Support Admin অনুমতি প্রয়োজন।");
  }
  const registrySnap = await db.collection("platformConfig").doc("countryServiceRegistry").get();
  const plan = buildSupportSectorQueryScopes(admin, registrySnap.exists ? registrySnap.data() : null);
  if (!plan.allowed) throw new HttpsError("failed-precondition", "Support Sector Query Scope তৈরি করা যায়নি: " + plan.reason);
  return { success: true, partitions: plan.partitions };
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
      uid: user.uid, email, displayName, role, status: "active",
      createdBy: actorUid, createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    await db.collection("adminAuditLogs").add({
      actorUid, targetUid: user.uid, action: "admin_created", role,
      createdAt: FieldValue.serverTimestamp()
    });
    return { success: true, uid: user.uid, email, role };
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
  if (user.customClaims?.admin === true || isSuperAdminUid(uid)) {
    throw new HttpsError("failed-precondition", "Super Admin-এর Role এখানে পরিবর্তন করা যাবে না।");
  }
  await getAuth().setCustomUserClaims(uid, {
    ...(user.customClaims || {}), admin: false, superAdmin: false, adminRoles: [role]
  });
  await adminRef.set({
    uid, email: user.email || "", displayName: user.displayName || "",
    role, status: user.disabled ? "disabled" : "active",
    accessScope: FieldValue.delete(),
    supportSectorScope: FieldValue.delete(),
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
 * ADMIN CONTROL: Service Admin access is global by role, never country/area-bound.
 * Legacy per-country scope fields are removed so old assignments cannot restrict
 * or accidentally widen permissions. Country Registry independently gates
 * which services are active in each market.
 */
exports.setServiceAdminAccessScope = onCall(async (request) => {
  const actorUid = requireSuperAdmin(request);
  const uid = String(request.data?.uid || "").trim();
  if (!uid || uid === actorUid || uid.includes("/")) {
    throw new HttpsError("invalid-argument", "সঠিক Service Admin UID দিন।");
  }
  const adminRef = db.collection("adminAccounts").doc(uid);
  const adminSnap = await adminRef.get();
  if (!adminSnap.exists) throw new HttpsError("not-found", "Admin account পাওয়া যায়নি।");
  const admin = adminSnap.data();
  if (admin.status !== "active" || !ADMIN_ROLES.includes(admin.role)) {
    throw new HttpsError("failed-precondition", "শুধু সক্রিয় Service Admin-এর Global Role Access নির্ধারণ করা যাবে।");
  }
  const { ROLE_SERVICE_KEYS } = require("./service-catalog");
  const serviceKeys = ROLE_SERVICE_KEYS[admin.role];
  if (!serviceKeys) throw new HttpsError("failed-precondition", "Admin Role সঠিক নয়।");

  await adminRef.update({
    accessScope: FieldValue.delete(),
    scopeUpdatedBy: actorUid,
    scopeUpdatedAt: FieldValue.serverTimestamp(),
    accessPolicy: "global_service_role"
  });
  await db.collection("adminAuditLogs").add({
    actorUid, targetUid: uid, action: "admin_global_service_access_confirmed",
    role: admin.role, serviceKeys,
    removedLegacyCountryAreaScope: true,
    createdAt: FieldValue.serverTimestamp()
  });
  return {
    success: true, uid, role: admin.role,
    accessPolicy: "global_service_role", serviceKeys,
    countryRestriction: false, areaRestriction: false
  };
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
  if (user.customClaims?.admin === true || isSuperAdminUid(uid)) {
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
  const customerId = requireUser(request);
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
  const riderId = requireUser(request);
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
