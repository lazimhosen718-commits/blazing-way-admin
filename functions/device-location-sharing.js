"use strict";

const ALLOWED_LOCATION_PURPOSES = Object.freeze([
  "support_case",
  "active_service_safety"
]);
const MIN_LOCATION_UPDATE_INTERVAL_MS = 10000;

function validateLocationConsent(enabled, purpose) {
  if (typeof enabled !== "boolean") return { valid: false, reason: "consent_boolean_required" };
  if (enabled && !ALLOWED_LOCATION_PURPOSES.includes(purpose)) {
    return { valid: false, reason: "location_purpose_invalid" };
  }
  return { valid: true };
}

function validateCoordinates(input) {
  const latitude = Number(input?.latitude);
  const longitude = Number(input?.longitude);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
    return { valid: false, reason: "coordinates_invalid" };
  }
  const accuracy = input?.accuracyMeters == null ? null : Number(input.accuracyMeters);
  if (accuracy !== null && (!Number.isFinite(accuracy) || accuracy < 0)) {
    return { valid: false, reason: "accuracy_invalid" };
  }
  return {
    valid: true,
    location: {
      latitude,
      longitude,
      accuracyMeters: accuracy === null ? null : Math.min(accuracy, 100000)
    }
  };
}

function canPublishLocation(lastUpdateMs, nowMs) {
  if (!Number.isFinite(nowMs) || nowMs < 0) return false;
  if (lastUpdateMs == null || lastUpdateMs === 0) return true;
  if (!Number.isFinite(lastUpdateMs) || lastUpdateMs < 0) return false;
  return nowMs - lastUpdateMs >= MIN_LOCATION_UPDATE_INTERVAL_MS;
}

module.exports = {
  ALLOWED_LOCATION_PURPOSES,
  MIN_LOCATION_UPDATE_INTERVAL_MS,
  validateLocationConsent,
  validateCoordinates,
  canPublishLocation
};
