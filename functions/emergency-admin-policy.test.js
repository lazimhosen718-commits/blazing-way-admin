"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getEmergencyRiderKind, getEmergencyAssignmentAdminDecision } = require("./emergency-admin-policy");

test("Emergency assignment accepts only approved Bike/Car, Food, or Parcel riders", () => {
  assert.equal(getEmergencyRiderKind({ driverApplication: { status: "approved", vehicleType: "bike" } }), "ride");
  assert.equal(getEmergencyRiderKind({ driverApplication: { status: "approved", vehicleType: "car" } }), "ride");
  assert.equal(getEmergencyRiderKind({ foodRiderProfile: { role: "food_rider", status: "approved" } }), "food");
  assert.equal(getEmergencyRiderKind({ parcelRiderProfile: { role: "parcel_rider", status: "approved" } }), "parcel");
});

test("Emergency assignment rejects pending, suspended, and wrong-service riders", () => {
  for (const input of [
    { driverApplication: { status: "pending", vehicleType: "bike" } },
    { driverApplication: { status: "approved", vehicleType: "food" } },
    { foodRiderProfile: { role: "food_rider", status: "pending" } },
    { parcelRiderProfile: { role: "parcel_rider", status: "suspended" } },
    { parcelRiderProfile: { role: "food_rider", status: "approved" } },
    {}
  ]) assert.equal(getEmergencyRiderKind(input), null);
});

test("Emergency assignment rejects riders held or suspended by Global Account Control", () => {
  const approvedDriver = { driverApplication: { status: "approved", vehicleType: "bike" } };
  assert.equal(getEmergencyRiderKind({ ...approvedDriver, accountControlState: { status: "held" } }), null);
  assert.equal(getEmergencyRiderKind({ ...approvedDriver, accountControlState: { status: "suspended" } }), null);
  assert.equal(getEmergencyRiderKind({ ...approvedDriver, accountControlState: { status: "active" } }), "ride");
  assert.equal(getEmergencyRiderKind(approvedDriver), "ride"); // Legacy accounts without a control document.
});

test("Super Admin can assign without Service Admin metadata", () => {
  assert.equal(getEmergencyAssignmentAdminDecision({
    uid: "super", superAdminUid: "super", adminAccount: null, order: null
  }).allowed, true);
});

test("Active Parcel Admin can assign only trusted Emergency market orders", () => {
  const adminAccount = { status: "active", role: "parcel" };
  const order = {
    marketMetadataVersion: 1, marketMetadataSource: "server_registry",
    countryCode: "BD", serviceAreaId: "dhaka", serviceKey: "emergency_medicine"
  };
  assert.equal(getEmergencyAssignmentAdminDecision({
    uid: "parcel-admin", superAdminUid: "super", adminAccount, order
  }).allowed, true);
});

test("Emergency assignment rejects other roles, inactive Parcel Admin and forged/unsupported market metadata", () => {
  const base = {
    uid: "actor", superAdminUid: "super",
    adminAccount: { status: "active", role: "parcel" },
    order: {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry",
      countryCode: "BD", serviceAreaId: "dhaka", serviceKey: "emergency_medicine"
    }
  };
  assert.equal(getEmergencyAssignmentAdminDecision({ ...base, adminAccount: { status: "active", role: "food" } }).allowed, false);
  assert.equal(getEmergencyAssignmentAdminDecision({ ...base, adminAccount: { status: "suspended", role: "parcel" } }).allowed, false);
  assert.equal(getEmergencyAssignmentAdminDecision({ ...base, order: { ...base.order, marketMetadataSource: "client" } }).allowed, false);
  assert.equal(getEmergencyAssignmentAdminDecision({ ...base, order: { ...base.order, serviceKey: "food" } }).allowed, false);
  assert.equal(getEmergencyAssignmentAdminDecision({ ...base, order: { ...base.order, countryCode: "bd" } }).allowed, false);
});
