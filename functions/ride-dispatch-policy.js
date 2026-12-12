"use strict";

const MAX_RIDE_DISPATCH_DISTANCE_KM = 200;
const MAX_SERVICE_TRIP_DISTANCE_KM = 200;

function isWithinMaxServiceDistanceKm(distanceKm) {
  return Number.isFinite(distanceKm) && distanceKm > 0 && distanceKm <= MAX_SERVICE_TRIP_DISTANCE_KM;
}

function hasValidGpsCoordinates(latitude, longitude) {
  return Number.isFinite(latitude) && latitude >= -90 && latitude <= 90 &&
    Number.isFinite(longitude) && longitude >= -180 && longitude <= 180;
}

function rideDistanceKm(aLat, aLng, bLat, bLng) {
  if (!hasValidGpsCoordinates(aLat, aLng) || !hasValidGpsCoordinates(bLat, bLng)) {
    throw new TypeError("Valid GPS coordinates are required to calculate dispatch distance.");
  }
  const rad = value => value * Math.PI / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

module.exports = {
  MAX_RIDE_DISPATCH_DISTANCE_KM,
  MAX_SERVICE_TRIP_DISTANCE_KM,
  isWithinMaxServiceDistanceKm,
  hasValidGpsCoordinates,
  rideDistanceKm
};
