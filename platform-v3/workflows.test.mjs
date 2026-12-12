import test from "node:test";
import assert from "node:assert/strict";
import {
  canProviderAccept, transitionOrder, calculateRideSplit, calculateFoodAcceptanceFees,
  validateDepositDecision, validatePayoutTransition, validateServiceDistance
} from "./workflows.mjs";

const approvedBike = { userId:"rider1", role:"bike_driver", status:"approved", verifiedLicense:true, faceVerified:true };
const approvedGeneral = { userId:"rider2", role:"general_rider", status:"approved", nationalIdVerified:true, faceVerified:true };

test("ride dispatch enforces approved matching vehicle role and verification", () => {
  const order = { status:"requested", vehicleType:"bike" };
  assert.equal(canProviderAccept({ workflow:"ride", provider:approvedBike, order }), true);
  assert.equal(canProviderAccept({ workflow:"ride", provider:approvedGeneral, order }), false);
  assert.equal(canProviderAccept({ workflow:"ride", provider:{...approvedBike, status:"pending"}, order }), false);
  assert.equal(canProviderAccept({ workflow:"ride", provider:approvedBike, order:{...order, vehicleType:"car"} }), false);
});

test("delivery feed allows eligible provider roles but not passenger ride role leakage", () => {
  const order = { status:"requested" };
  assert.equal(canProviderAccept({ workflow:"delivery", service:"medicine", provider:approvedGeneral, order }), true);
  assert.equal(canProviderAccept({ workflow:"delivery", service:"grocery", provider:approvedBike, order }), true);
  assert.equal(canProviderAccept({ workflow:"delivery", service:"medicine", provider:{...approvedGeneral,nationalIdVerified:false}, order }), false);
  assert.equal(canProviderAccept({ workflow:"delivery", service:"unknown", provider:approvedGeneral, order }), false);
});

test("parcel and food workflows enforce their own provider identities", () => {
  assert.equal(canProviderAccept({ workflow:"parcel", provider:{...approvedGeneral,role:"parcel_rider"}, order:{status:"assigned"} }), true);
  assert.equal(canProviderAccept({ workflow:"food", provider:{...approvedGeneral,role:"food_rider"}, order:{status:"ready"} }), true);
  assert.equal(canProviderAccept({ workflow:"food", provider:approvedBike, order:{status:"ready"} }), false);
});

test("OTP is mandatory to deliver parcel and emergency orders", () => {
  assert.equal(transitionOrder({workflow:"parcel",currentStatus:"in_transit",nextStatus:"delivered"}).reason, "delivery_otp_required");
  assert.equal(transitionOrder({workflow:"parcel",currentStatus:"in_transit",nextStatus:"delivered",otpVerified:true}).ok, true);
  assert.equal(transitionOrder({workflow:"delivery",currentStatus:"in_transit",nextStatus:"delivered",otpVerified:true}).ok, true);
  assert.equal(transitionOrder({workflow:"ride",currentStatus:"requested",nextStatus:"completed"}).ok, false);
});

test("ride accounting follows 5% commission split and report-only discount", () => {
  assert.deepEqual(calculateRideSplit(10000), {
    grossMinor:10000,totalCommission:500,driverIncentive:250,platformRevenue:250,
    reportOnlyDiscount:250,customerChargeMinor:10000
  });
  assert.equal(calculateRideSplit(10000).driverIncentive + calculateRideSplit(10000).platformRevenue, 500);
});

test("food has fixed acceptance fees and no percentage commission", () => {
  assert.deepEqual(calculateFoodAcceptanceFees(), {
    merchantAcceptedOrderFeeMinor:100, foodRiderAcceptedDeliveryFeeMinor:100, commissionBps:0
  });
});

test("deposit approval requires verified external payment and Super Admin", () => {
  const req = {status:"pending",paymentReference:"bKash-ref-1234",providerVerified:true};
  assert.equal(validateDepositDecision(req,"approve","super_admin").status, "credited");
  assert.equal(validateDepositDecision(req,"approve","food_admin").reason, "super_admin_only");
  assert.equal(validateDepositDecision({...req,providerVerified:false},"approve","super_admin").reason, "payment_must_be_verified");
});

test("payout marked paid only with external transfer reference and Super Admin", () => {
  const req = {status:"approved"};
  assert.equal(validatePayoutTransition(req,"paid","super_admin","bank-ref-123").ok, true);
  assert.equal(validatePayoutTransition(req,"paid","super_admin","").reason, "external_transfer_reference_required");
  assert.equal(validatePayoutTransition(req,"paid","ride_admin","bank-ref-123").reason, "super_admin_only");
});


test("200 km service limit is inclusive; only distances above 200 km are blocked", () => {
  assert.deepEqual(validateServiceDistance(0), { ok:true, maxDistanceKm:200 });
  assert.deepEqual(validateServiceDistance(100), { ok:true, maxDistanceKm:200 });
  assert.deepEqual(validateServiceDistance(200), { ok:true, maxDistanceKm:200 });
  assert.equal(validateServiceDistance(200.001).reason, "service_distance_exceeded");
  assert.equal(validateServiceDistance(250).reason, "service_distance_exceeded");
  assert.equal(validateServiceDistance(-1).reason, "invalid_route_distance");
  assert.equal(validateServiceDistance(Number.NaN).reason, "invalid_route_distance");
});
