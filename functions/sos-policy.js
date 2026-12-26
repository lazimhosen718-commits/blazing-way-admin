"use strict";

function normalizeSosPhoneNumber(value) {
  if (typeof value !== "string") return "";
  const compact = value.trim().replace(/[\\s().-]/g, "");
  if (/^01[3-9]\\d{8}$/.test(compact)) return `+880${compact.slice(1)}`;
  if (/^8801[3-9]\\d{8}$/.test(compact)) return `+${compact}`;
  if (/^\\+[1-9]\\d{7,14}$/.test(compact)) return compact;
  return "";
}

function getVerifiedSosPhoneDecision({ profilePhone, authPhone } = {}) {
  const profile = normalizeSosPhoneNumber(profilePhone);
  const verified = normalizeSosPhoneNumber(authPhone);
  if (!profile || !verified) return { allowed: false, reason: "verified_phone_missing_or_invalid" };
  if (profile !== verified) return { allowed: false, reason: "verified_phone_mismatch" };
  return { allowed: true, phone: verified };
}

function getSosAccuracyDecision(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return { allowed: false, reason: "accuracy_invalid" };
  }
  return { allowed: true, accuracy: value };
}

function getRideSosEligibilityDecision({ ride, customer, driver, uid } = {}) {
  if (!ride || !customer || customer.role !== "passenger" || ride.passengerId !== uid) {
    return { allowed: false, reason: "customer_or_ride_mismatch" };
  }
  const driverId = typeof ride.driverId === "string" ? ride.driverId.trim() : "";
  if (!driverId || !["accepted", "in_progress"].includes(ride.status)) {
    return { allowed: false, reason: "ride_not_active_or_assigned" };
  }
  if (!driver || driver.status !== "approved" || !["bike", "car"].includes(driver.vehicleType)) {
    return { allowed: false, reason: "assigned_driver_not_approved" };
  }
  return { allowed: true, driverId };
}

function getSosRateLimitDecision({ state, now = Date.now(), maxRequests = 5, windowMs = 10 * 60 * 1000 } = {}) {
  if (!Number.isFinite(now) || !Number.isInteger(maxRequests) || maxRequests < 1
      || !Number.isFinite(windowMs) || windowMs < 1) {
    return { allowed: false, reason: "rate_limit_config_invalid" };
  }
  if (state !== undefined && state !== null) {
    const storedStart = state.windowStartMs;
    const storedCount = state.count;
    if (!Number.isFinite(storedStart) || storedStart <= 0
        || !Number.isInteger(storedCount) || storedCount < 1
        || storedStart > now) {
      return { allowed: false, reason: "rate_limit_state_invalid" };
    }
  }
  const previousStart = Number(state?.windowStartMs);
  const previousCount = Number(state?.count);
  const inWindow = Number.isFinite(previousStart) && previousStart > 0
    && now >= previousStart && now - previousStart < windowMs;
  const count = inWindow && Number.isInteger(previousCount) && previousCount >= 0
    ? previousCount : 0;
  const windowStartMs = inWindow ? previousStart : now;
  if (count >= maxRequests) {
    return { allowed: false, reason: "rate_limited", retryAfterMs: Math.max(1, windowMs - (now - windowStartMs)) };
  }
  return { allowed: true, state: { windowStartMs, count: count + 1 } };
}

module.exports = { normalizeSosPhoneNumber, getVerifiedSosPhoneDecision, getSosAccuracyDecision, getRideSosEligibilityDecision, getSosRateLimitDecision };
