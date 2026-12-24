"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { sanitizeAdminAccount, sanitizeSecurityReviewTicket, sanitizeSuperAdminSupportTicket, isAdminAccountStatus } = require("./super-admin-monitoring");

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


test("Super Admin support ticket projection contains operational metadata only", () => {
  const result = sanitizeSuperAdminSupportTicket("ticket-1", {
    serviceKey: "food",
    countryCode: "BD",
    serviceAreaId: "dhaka",
    status: "open",
    updatedAt: { toMillis: () => 2000 },
    lastMessageAt: { toMillis: () => 1500 },
    lastMessageBy: "customer",
    customerId: "private-customer-uid",
    body: "private message body",
    phone: "+8801000000000",
    email: "private@example.com",
    address: "private home address",
    gpsLat: 23.7,
    gpsLng: 90.4
  });
  assert.deepEqual(result, {
    ticketId: "ticket-1",
    serviceKey: "food",
    countryCode: "BD",
    serviceAreaId: "dhaka",
    status: "open",
    updatedAt: 2000,
    lastMessageAt: 1500,
    lastMessageBy: "customer"
  });
  for (const forbidden of ["customerId", "body", "phone", "email", "address", "gpsLat", "gpsLng"]) {
    assert.equal(Object.hasOwn(result, forbidden), false);
  }
});

test("invalid support ticket status and country fail closed", () => {
  assert.deepEqual(sanitizeSuperAdminSupportTicket("t2", {
    countryCode: "bd",
    status: "pending",
    lastMessageBy: "unknown-role"
  }), {
    ticketId: "t2",
    serviceKey: "",
    countryCode: "",
    serviceAreaId: "",
    status: "unknown",
    updatedAt: null,
    lastMessageAt: null,
    lastMessageBy: "unknown"
  });
});
