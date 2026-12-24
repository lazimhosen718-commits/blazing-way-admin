"use strict";

const MIN_DRIVER_PRESENCE_WRITE_INTERVAL_MS = 5000;

/**
 * Bound authenticated Driver GPS presence writes to one update per five seconds.
 * A valid future timestamp is treated as corrupt state and fails closed.
 */
function getDriverPresenceWriteDecision({
  lastUpdatedAtMs = null,
  nowMs = Date.now(),
  minIntervalMs = MIN_DRIVER_PRESENCE_WRITE_INTERVAL_MS
} = {}) {
  if (!Number.isFinite(nowMs) || nowMs < 0 ||
      !Number.isFinite(minIntervalMs) || minIntervalMs < 0) {
    return { allowed: false, reason: "invalid_clock" };
  }
  if (lastUpdatedAtMs === null || lastUpdatedAtMs === undefined) {
    return { allowed: true, reason: "first_write" };
  }
  if (!Number.isFinite(lastUpdatedAtMs) || lastUpdatedAtMs < 0 || lastUpdatedAtMs > nowMs) {
    return { allowed: false, reason: "invalid_last_update" };
  }
  if (nowMs - lastUpdatedAtMs < minIntervalMs) {
    return { allowed: false, reason: "write_too_frequent" };
  }
  return { allowed: true, reason: "interval_elapsed" };
}

module.exports = {
  MIN_DRIVER_PRESENCE_WRITE_INTERVAL_MS,
  getDriverPresenceWriteDecision
};
