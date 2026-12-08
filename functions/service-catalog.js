"use strict";

// Canonical market service identifiers. Country Registry controls market
// activation; ROLE_SERVICE_KEYS controls each Admin's global service boundary.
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

// Each Service Admin receives its fixed service set globally across countries.
// Country and area metadata never narrows or expands these role permissions.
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
  support: ["customer_support"],
  system: ["system"]
});

module.exports = { COUNTRY_SERVICE_KEYS, ROLE_SERVICE_KEYS };
