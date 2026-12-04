"use strict";

const VALID_SERVICE_KEYS = Object.freeze([
  "bike_ride", "car_ride", "food", "food_delivery", "parcel",
  "business_delivery", "emergency_medicine", "emergency_grocery",
  "emergency_products", "customer_support", "system"
]);

function getPlatformServiceDecision(control, serviceKey) {
  const deny = (reason) => ({ allowed: false, reason });
  if (!VALID_SERVICE_KEYS.includes(serviceKey)) return deny("invalid_service_key");
  if (!control || typeof control !== "object") return { allowed: true };
  if (control.platformEnabled === false || control.emergencyStop === true) {
    return deny("global_emergency_stop");
  }
  if (control.serviceEnabled && control.serviceEnabled[serviceKey] === false) {
    return deny("service_disabled");
  }
  return { allowed: true };
}

module.exports = { VALID_SERVICE_KEYS, getPlatformServiceDecision };
