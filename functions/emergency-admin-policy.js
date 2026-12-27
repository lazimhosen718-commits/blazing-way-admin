"use strict";

const EMERGENCY_PARCEL_SERVICE_KEYS = new Set([
  "parcel", "business_delivery", "emergency_medicine",
  "emergency_grocery", "emergency_products"
]);

function getEmergencyRiderKind({ driverApplication, foodRiderProfile, parcelRiderProfile, accountControlState }) {
  if (accountControlState && accountControlState.status !== "active") return null;
  if (driverApplication?.status === "approved"
      && ["bike", "car"].includes(driverApplication.vehicleType)) return "ride";
  if (foodRiderProfile?.role === "food_rider" && foodRiderProfile.status === "approved") return "food";
  if (parcelRiderProfile?.role === "parcel_rider" && parcelRiderProfile.status === "approved") return "parcel";
  return null;
}

function getEmergencyAssignmentAdminDecision({ uid, superAdminUid, adminAccount, order }) {
  if (typeof uid !== "string" || !uid) return { allowed: false, reason: "unauthenticated" };
  if (uid === superAdminUid) return { allowed: true, role: "super_admin" };
  if (!adminAccount || adminAccount.status !== "active" || adminAccount.role !== "parcel") {
    return { allowed: false, reason: "admin_role_invalid" };
  }
  if (!order || order.marketMetadataVersion !== 1
      || order.marketMetadataSource !== "server_registry"
      || typeof order.countryCode !== "string" || !/^[A-Z]{2}$/.test(order.countryCode)
      || typeof order.serviceAreaId !== "string" || !order.serviceAreaId
      || !EMERGENCY_PARCEL_SERVICE_KEYS.has(order.serviceKey)) {
    return { allowed: false, reason: "trusted_parcel_market_metadata_required" };
  }
  return { allowed: true, role: "parcel", countryCode: order.countryCode, serviceKey: order.serviceKey };
}

module.exports = { getEmergencyRiderKind, getEmergencyAssignmentAdminDecision };
