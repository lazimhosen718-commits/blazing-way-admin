"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  validateSupportOrder,
  canSupportAdminAccessTicket,
  normalizeSupportMessage
} = require("./support-inbox");

const verifiedRide = {
  passengerId: "customer-1",
  marketMetadataVersion: 1,
  marketMetadataSource: "server_registry",
  marketMetadataResolvedAt: new Date(),
  countryCode: "BD",
  serviceKey: "bike_ride",
  serviceAreaId: "dhaka-core"
};

test("support ticket order validation accepts only customer-owned, server-stamped supported orders", () => {
  assert.equal(validateSupportOrder("rideBookings", verifiedRide, "customer-1").allowed, true);
  assert.equal(validateSupportOrder("rideBookings", verifiedRide, "other-customer").reason, "not_order_owner");
  assert.equal(validateSupportOrder("rideBookings", { ...verifiedRide, marketMetadataSource: "client" }, "customer-1").reason, "unverified_order_market");
  assert.equal(validateSupportOrder("unknownOrders", verifiedRide, "customer-1").reason, "unsupported_order");
});

test("support admin ticket access requires active Support role and exact country/service/area scope", () => {
  const ticket = { ...validateSupportOrder("rideBookings", verifiedRide, "customer-1") };
  const account = { role: "support", status: "active", accessScope: {
    countryCodes: ["BD"], serviceKeys: ["bike_ride"], serviceAreas: { BD: ["dhaka-core"] }
  } };
  assert.equal(canSupportAdminAccessTicket(ticket, account), true);
  assert.equal(canSupportAdminAccessTicket(ticket, { ...account, status: "disabled" }), false);
  assert.equal(canSupportAdminAccessTicket(ticket, { ...account, accessScope: { ...account.accessScope, serviceAreas: { BD: ["other-area"] } } }), false);
  assert.equal(canSupportAdminAccessTicket(ticket, { ...account, role: "ride" }), false);
  assert.equal(canSupportAdminAccessTicket({ ...ticket, marketMetadataSource: "client" }, account), false);
});

test("support message validation trims text and enforces 2-1000 characters", () => {
  assert.equal(normalizeSupportMessage("  Help please  "), "Help please");
  assert.equal(normalizeSupportMessage(" "), null);
  assert.equal(normalizeSupportMessage("x"), null);
  assert.equal(normalizeSupportMessage("x".repeat(1001)), null);
});
