"use strict";

// Canonical identifiers shared by Admin scopes and the Country Service Registry.
// Keep these stable: persisted Admin scopes and order documents refer to them.
const COUNTRY_SERVICE_KEYS = Object.freeze([
  "bike_ride",
  "car_ride",
  "food",
  "food_delivery",
  "parcel",
  "business_delivery",
  "emergency_medicine",
  "emergency_grocery",
  "emergency_products",
  "customer_support",
  "system"
]);

// A division role may be narrowed by an Admin scope, never widened.
const ROLE_SERVICE_KEYS = Object.freeze({
  ride: ["bike_ride", "car_ride"],
  food: ["food"],
  food_rider: ["food_delivery"],
  parcel: [
    "parcel",
    "business_delivery",
    "emergency_medicine",
    "emergency_grocery",
    "emergency_products"
  ],
  // Support Admins are scoped to the underlying service categories they handle.
  // This lets a Support account serve tickets for rides, food, parcel and delivery
  // without granting it operational permissions in those divisions.
  support: [
    "bike_ride", "car_ride", "food", "food_delivery", "parcel", "business_delivery",
    "emergency_medicine", "emergency_grocery", "emergency_products"
  ],
  system: ["system"]
});

module.exports = { COUNTRY_SERVICE_KEYS, ROLE_SERVICE_KEYS };
