"use strict";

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

module.exports = { getSosAccuracyDecision, getRideSosEligibilityDecision };
