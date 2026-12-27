"use strict";

function getEmergencyRiderKind({ driverApplication, foodRiderProfile, parcelRiderProfile }) {
  if (driverApplication?.status === "approved"
      && ["bike", "car"].includes(driverApplication.vehicleType)) return "ride";
  if (foodRiderProfile?.role === "food_rider" && foodRiderProfile.status === "approved") return "food";
  if (parcelRiderProfile?.role === "parcel_rider" && parcelRiderProfile.status === "approved") return "parcel";
  return null;
}

module.exports = { getEmergencyRiderKind };
