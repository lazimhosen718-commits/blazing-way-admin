/** Pure V3 workflow state machines. Server adapters must authenticate and persist atomically. */
const PROVIDER_ROLES = new Set(["bike_driver","car_driver","general_rider","food_rider","parcel_rider"]);
const DELIVERY_SERVICES = new Set(["medicine","grocery","emergency","food_delivery","parcel_delivery"]);
const transitions = {
  ride: {
    requested: ["accepted", "cancelled"], accepted: ["in_progress", "cancelled"],
    in_progress: ["completed"], completed: [], cancelled: []
  },
  food: {
    placed: ["merchant_accepted", "merchant_rejected", "cancelled"],
    merchant_accepted: ["preparing", "cancelled"], preparing: ["ready"],
    ready: ["picked_up"], picked_up: ["delivered"], delivered: [], merchant_rejected: [], cancelled: []
  },
  parcel: {
    requested: ["assigned", "cancelled"], assigned: ["accepted", "cancelled"],
    accepted: ["picked_up", "cancelled"], picked_up: ["in_transit"], in_transit: ["delivered"],
    delivered: [], cancelled: []
  },
  delivery: {
    requested: ["accepted", "cancelled"], accepted: ["purchased", "visited", "cancelled"],
    purchased: ["picked_up", "cancelled"], visited: ["cancelled"], picked_up: ["in_transit"],
    in_transit: ["delivered"], delivered: [], cancelled: []
  }
};

export function canProviderAccept({ workflow, service, provider, order }) {
  if (!provider || provider.status !== "approved" || !provider.userId || provider.disabled === true) return false;
  if (!order || order.status !== (workflow === "food" ? "ready" : workflow === "parcel" ? "assigned" : "requested")) return false;
  if (workflow === "ride") {
    return provider.role === (order.vehicleType === "bike" ? "bike_driver" : order.vehicleType === "car" ? "car_driver" : "")
      && provider.verifiedLicense === true && provider.faceVerified === true;
  }
  if (workflow === "food") return provider.role === "food_rider" && provider.faceVerified === true;
  if (workflow === "parcel") return provider.role === "parcel_rider" && provider.nationalIdVerified === true && provider.faceVerified === true;
  if (workflow === "delivery") return PROVIDER_ROLES.has(provider.role) &&
    (provider.role === "bike_driver" || provider.role === "car_driver"
      ? provider.verifiedLicense === true && provider.faceVerified === true
      : provider.nationalIdVerified === true && provider.faceVerified === true) &&
    DELIVERY_SERVICES.has(service);
  return false;
}

export function transitionOrder({ workflow, currentStatus, nextStatus, actor, otpVerified = false }) {
  const allowed = transitions[workflow]?.[currentStatus];
  if (!allowed || !allowed.includes(nextStatus)) return { ok: false, reason: "transition_not_allowed" };
  if (nextStatus === "delivered" && (workflow === "parcel" || workflow === "delivery") && otpVerified !== true) {
    return { ok: false, reason: "delivery_otp_required" };
  }
  if (nextStatus === "completed" && workflow === "ride" && actor !== "assigned_driver" && actor !== "super_admin") {
    return { ok: false, reason: "assigned_driver_required" };
  }
  return { ok: true, status: nextStatus };
}

export function calculateRideSplit(grossMinor) {
  if (!Number.isSafeInteger(grossMinor) || grossMinor <= 0) throw new TypeError("gross_minor_must_be_positive_integer");
  const totalCommission = Math.floor(grossMinor * 500 / 10000);
  const driverIncentive = Math.floor(grossMinor * 250 / 10000);
  const platformRevenue = totalCommission - driverIncentive;
  const reportOnlyDiscount = Math.floor(grossMinor * 250 / 10000);
  return Object.freeze({ grossMinor, totalCommission, driverIncentive, platformRevenue, reportOnlyDiscount, customerChargeMinor: grossMinor });
}

export function calculateFoodAcceptanceFees() {
  return Object.freeze({ merchantAcceptedOrderFeeMinor: 100, foodRiderAcceptedDeliveryFeeMinor: 100, commissionBps: 0 });
}

export function validateDepositDecision(request, decision, actor) {
  if (!request || request.status !== "pending" || !["approve","reject"].includes(decision)) return { ok: false, reason: "invalid_deposit_transition" };
  if (actor !== "super_admin") return { ok: false, reason: "super_admin_only" };
  if (decision === "approve" && (!request.paymentReference || request.providerVerified !== true)) return { ok: false, reason: "payment_must_be_verified" };
  return { ok: true, status: decision === "approve" ? "credited" : "rejected" };
}

export function validatePayoutTransition(request, nextStatus, actor, transferReference) {
  if (!request || actor !== "super_admin") return { ok: false, reason: "super_admin_only" };
  const allowed = { requested: ["approved","rejected"], approved: ["paid","failed"], rejected: [], paid: [], failed: ["approved"] };
  if (!allowed[request.status]?.includes(nextStatus)) return { ok: false, reason: "payout_transition_not_allowed" };
  if (nextStatus === "paid" && (typeof transferReference !== "string" || transferReference.trim().length < 4)) {
    return { ok: false, reason: "external_transfer_reference_required" };
  }
  return { ok: true, status: nextStatus };
}
/**
 * Service route-distance gate. Exactly 200 km is allowed; only values above 200 km
 * are rejected. This is a domain guard and must be called with a trusted route
 * distance by the dispatch adapter (not a client-supplied distance).
 */
export function validateServiceDistance(distanceKm) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    return { ok: false, reason: "invalid_route_distance" };
  }
  if (distanceKm > 200) return { ok: false, reason: "service_distance_exceeded" };
  return { ok: true, maxDistanceKm: 200 };
}
