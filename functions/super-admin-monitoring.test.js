"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { sanitizeAdminAccount, sanitizeSecurityReviewTicket, isAdminAccountStatus } = require("./super-admin-monitoring");

test("admin projection returns only UID, role, status and validated operational scope", () => {
  const result = sanitizeAdminAccount("admin-uid-1", {
    displayName: "Private Name",
    email: "private@example.com",
    phone: "+8801000000000",
    photoURL: "https://example.invalid/private.jpg",
    lastKnownLocation: { lat: 23.7, lng: 90.4 },
    role: "ride",
    status: "active",
    accessScope: {
      countryCodes: ["BD", "US", 123],
      serviceKeys: ["bike_ride", "car_ride"],
      serviceAreas: { BD: ["dhaka", "chattogram"], "bad-code": ["x"] }
    }
  });
  assert.deepEqual(result, {
    uid: "admin-uid-1",
    role: "ride",
    status: "active",
    accessScope: {
      countryCodes: ["BD", "US"],
      serviceKeys: ["bike_ride", "car_ride"],
      serviceAreas: { BD: ["dhaka", "chattogram"] }
    }
  });
  for (const forbidden of ["email", "phone", "displayName", "photoURL", "lastKnownLocation"]) {
    assert.equal(Object.hasOwn(result, forbidden), false);
  }
});

test("unknown role and status fail closed", () => {
  assert.deepEqual(sanitizeAdminAccount("u2", {
    role: "superuser",
    status: "enabled",
    accessScope: null
  }), {
    uid: "u2",
    role: "unknown",
    status: "unknown",
    accessScope: null
  });
});

test("security appeal projection excludes unneeded private fields", () => {
  const result = sanitizeSecurityReviewTicket("appeal-1", {
    customerUid: "customer-uid",
    status: "pending",
    assignedSupportUid: "support-uid",
    reason: "Please review my restricted account.",
    createdAt: { toMillis: () => 123456 },
    email: "private@example.com",
    phone: "+8801000000000",
    photoURL: "https://example.invalid/private.jpg",
    location: { lat: 23.7, lng: 90.4 },
    privateNotes: "not for dashboard"
  });
  assert.deepEqual(result, {
    ticketId: "appeal-1",
    customerUid: "customer-uid",
    status: "pending",
    assignedSupportUid: "support-uid",
    reason: "Please review my restricted account.",
    createdAt: 123456
  });
});

test("admin account status accepts only active, held, suspended and disabled", () => {
  for (const status of ["active", "held", "suspended", "disabled"]) {
    assert.equal(isAdminAccountStatus(status), true);
  }
  for (const status of ["pending", "deleted", "enabled", "", null, 1]) {
    assert.equal(isAdminAccountStatus(status), false);
  }
});
