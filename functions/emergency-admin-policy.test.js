"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { getEmergencyRiderKind } = require("./emergency-admin-policy");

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
