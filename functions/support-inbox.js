"use strict";

const SUPPORT_ORDER_COLLECTIONS = Object.freeze({
  rideBookings: Object.freeze({ ownerFields: ["passengerId"], serviceKeys: ["bike_ride", "car_ride", "ride_bike", "ride_car"] }),
  foodOrders: Object.freeze({ ownerFields: ["customerId"], serviceKeys: ["food", "food_delivery"] }),
  parcelOrders: Object.freeze({ ownerFields: ["customerId"], serviceKeys: ["parcel"] }),
  businessDeliveryOrders: Object.freeze({ ownerFields: ["customerId"], serviceKeys: ["business_delivery"] })
});

function validateSupportOrder(collectionName, order, customerId) {
  const config = SUPPORT_ORDER_COLLECTIONS[collectionName];
  if (!config || !order || typeof order !== "object" || Array.isArray(order)) return { allowed: false, reason: "unsupported_order" };
  if (!config.ownerFields.some((field) => order[field] === customerId)) return { allowed: false, reason: "not_order_owner" };
  if (order.marketMetadataVersion !== 1 || order.marketMetadataSource !== "server_registry" ||
      !order.marketMetadataResolvedAt || typeof order.countryCode !== "string" ||
      typeof order.serviceKey !== "string" || !config.serviceKeys.includes(order.serviceKey) ||
      typeof order.serviceAreaId !== "string" || !order.serviceAreaId) {
    return { allowed: false, reason: "unverified_order_market" };
  }
  return {
    allowed: true,
    countryCode: order.countryCode,
    serviceKey: order.serviceKey,
    serviceAreaId: order.serviceAreaId,
    marketMetadataVersion: 1,
    marketMetadataSource: "server_registry"
  };
}

function canSupportAdminAccessTicket(ticket, account) {
  if (!ticket || !account || account.status !== "active" || account.role !== "support") return false;
  const scope = account.accessScope;
  if (!scope || !Array.isArray(scope.countryCodes) || !Array.isArray(scope.serviceKeys) ||
      !scope.serviceAreas || typeof scope.serviceAreas !== "object") return false;
  return ticket.marketMetadataVersion === 1 &&
    ticket.marketMetadataSource === "server_registry" &&
    scope.countryCodes.includes(ticket.countryCode) &&
    scope.serviceKeys.includes(ticket.serviceKey) &&
    Array.isArray(scope.serviceAreas[ticket.countryCode]) &&
    scope.serviceAreas[ticket.countryCode].includes(ticket.serviceAreaId);
}

function normalizeSupportMessage(value) {
  if (typeof value !== "string") return null;
  const body = value.trim();
  return body.length >= 2 && body.length <= 1000 ? body : null;
}

module.exports = { SUPPORT_ORDER_COLLECTIONS, validateSupportOrder, canSupportAdminAccessTicket, normalizeSupportMessage };
