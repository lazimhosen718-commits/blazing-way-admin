"use strict";

process.env.GCLOUD_PROJECT = "blazing-way";
process.env.GOOGLE_CLOUD_PROJECT = "blazing-way";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

const { initializeApp, getApps } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");

const app = getApps()[0] || initializeApp({ projectId: "blazing-way" });
const auth = getAuth(app);
const db = getFirestore(app);
const SUPER_ADMIN_UID = "fINwRzYnqVUy6to1ZBvHzvACyqm1";

async function resetUser(uid, email, password) {
  try { await auth.deleteUser(uid); } catch (error) { if (error.code !== "auth/user-not-found") throw error; }
  await auth.createUser({ uid, email, password, emailVerified: true, disabled: false });
}

async function main() {
  await resetUser(SUPER_ADMIN_UID, "superadmin.e2e@blazing-way.test", "TestOnly-Password-123!");
  await resetUser("support-in-scope-e2e", "support.in.scope@blazing-way.test", "TestOnly-Password-123!");
  await resetUser("support-out-scope-e2e", "support.out.scope@blazing-way.test", "TestOnly-Password-123!");
  await resetUser("support-disabled-e2e", "support.disabled@blazing-way.test", "TestOnly-Password-123!");
  await resetUser("ride-admin-e2e", "ride.admin@blazing-way.test", "TestOnly-Password-123!");
  await resetUser("parcel-admin-e2e", "parcel.admin@blazing-way.test", "TestOnly-Password-123!");
  await resetUser("food-admin-e2e", "food.admin@blazing-way.test", "TestOnly-Password-123!");
  await resetUser("food-rider-admin-e2e", "food.rider.admin@blazing-way.test", "TestOnly-Password-123!");
  await resetUser("system-admin-e2e", "system.admin@blazing-way.test", "TestOnly-Password-123!");

  const activeScope = {
    countryCodes: ["BD"],
    serviceKeys: ["bike_ride"],
    serviceAreas: { BD: ["dhaka-core"] }
  };
  await db.collection("adminAccounts").doc("support-in-scope-e2e").set({
    uid: "support-in-scope-e2e", role: "support", status: "active", accessScope: activeScope
  });
  await db.collection("adminAccounts").doc("support-out-scope-e2e").set({
    uid: "support-out-scope-e2e", role: "support", status: "active",
    accessScope: { countryCodes: ["BD"], serviceKeys: ["bike_ride"], serviceAreas: { BD: ["chattogram-core"] } }
  });
  await db.collection("adminAccounts").doc("support-disabled-e2e").set({
    uid: "support-disabled-e2e", role: "support", status: "disabled", accessScope: activeScope
  });
  await db.collection("adminAccounts").doc("ride-admin-e2e").set({
    uid: "ride-admin-e2e", role: "ride", status: "active", accessScope: activeScope
  });
  await db.collection("adminAccounts").doc("parcel-admin-e2e").set({
    uid: "parcel-admin-e2e", role: "parcel", status: "active",
    accessScope: { countryCodes: ["BD"], serviceKeys: ["parcel", "business_delivery"], serviceAreas: { BD: ["dhaka-core"] } }
  });
  await db.collection("adminAccounts").doc("food-admin-e2e").set({
    uid: "food-admin-e2e", role: "food", status: "active",
    accessScope: { countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: { BD: ["dhaka-core"] } }
  });
  await db.collection("adminAccounts").doc("food-rider-admin-e2e").set({
    uid: "food-rider-admin-e2e", role: "food_rider", status: "active",
    accessScope: { countryCodes: ["BD"], serviceKeys: ["food_delivery"], serviceAreas: { BD: ["dhaka-core"] } }
  });
  await db.collection("adminAccounts").doc("system-admin-e2e").set({
    uid: "system-admin-e2e", role: "system", status: "active"
  });

  await db.collection("platformSettings").doc("globalOperations").set({
    platformEnabled: true,
    emergencyStop: false,
    serviceEnabled: {
      bike_ride: true, car_ride: true, food: true,
      food_delivery: true, parcel: true, business_delivery: true
    },
    updatedBy: SUPER_ADMIN_UID,
    updatedAt: Timestamp.now()
  });

  await db.collection("rideBookings").doc("ride-order-in-scope-e2e").set({
    passengerId: "ride-passenger-e2e", vehicleType: "bike", status: "pending",
    pickup: "Malibagh", destination: "Airport", distanceKm: 12, estimatedFare: 180,
    countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-core",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry",
    createdAt: Timestamp.fromDate(new Date("2026-12-06T12:00:00.000Z"))
  });
  await db.collection("rideBookings").doc("ride-order-out-of-scope-e2e").set({
    passengerId: "ride-passenger-outside-e2e", vehicleType: "bike", status: "pending",
    pickup: "Chattogram", destination: "Port", distanceKm: 8, estimatedFare: 120,
    countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "chattogram-core",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry",
    createdAt: Timestamp.fromDate(new Date("2026-12-06T12:01:00.000Z"))
  });
  await db.collection("parcelOrders").doc("parcel-order-in-scope-e2e").set({
    customerId: "parcel-customer-1", pickupAddress: "Malibagh", deliveryAddress: "Airport",
    status: "pending", assignedRiderId: null,
    countryCode: "BD", serviceKey: "parcel", serviceAreaId: "dhaka-core",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry"
  });
  await db.collection("businessDeliveryOrders").doc("business-order-in-scope-e2e").set({
    customerId: "business-customer-1", pickupAddress: "Dhanmondi", deliveryAddress: "Gulshan",
    status: "pending", assignedRiderId: null,
    countryCode: "BD", serviceKey: "business_delivery", serviceAreaId: "dhaka-core",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry"
  });
  await db.collection("parcelOrders").doc("parcel-order-out-of-scope-e2e").set({
    customerId: "parcel-customer-2", pickupAddress: "Chattogram", deliveryAddress: "Port",
    status: "pending", assignedRiderId: null,
    countryCode: "BD", serviceKey: "parcel", serviceAreaId: "chattogram-core",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry"
  });
  await db.collection("businessDeliveryOrders").doc("business-order-out-of-scope-e2e").set({
    customerId: "business-customer-outside-1", pickupAddress: "Chattogram", deliveryAddress: "Port",
    status: "pending", assignedRiderId: null,
    countryCode: "BD", serviceKey: "business_delivery", serviceAreaId: "chattogram-core",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry"
  });
  await db.collection("foodOrders").doc("food-order-in-scope-e2e").set({
    customerId: "food-customer-1", customerName: "Food E2E Customer", merchantId: "merchant-e2e-1",
    status: "pending", subtotal: 250, serviceKey: "food", deliveryServiceKey: "food_delivery",
    countryCode: "BD", serviceAreaId: "dhaka-core", marketMetadataVersion: 1,
    marketMetadataSource: "server_registry"
  });
  await db.collection("foodOrders").doc("food-order-out-of-scope-e2e").set({
    customerId: "food-customer-outside-1", customerName: "Outside Food Customer", merchantId: "merchant-outside-1",
    status: "pending", subtotal: 300, serviceKey: "food", deliveryServiceKey: "food_delivery",
    countryCode: "BD", serviceAreaId: "chattogram-core", marketMetadataVersion: 1,
    marketMetadataSource: "server_registry"
  });
  const updatedAt = Timestamp.fromDate(new Date("2026-12-05T12:00:00.000Z"));
  const tickets = [
    { id: "ticket-in-scope-e2e", customerId: "customer-e2e-1", countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-core" },
    { id: "ticket-out-scope-e2e", customerId: "customer-e2e-2", countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "chattogram-core" }
  ];
  for (const ticket of tickets) {
    await db.collection("supportTickets").doc(ticket.id).set({
      customerId: ticket.customerId,
      orderCollection: "rideBookings",
      orderId: "order-" + ticket.id,
      countryCode: ticket.countryCode,
      serviceKey: ticket.serviceKey,
      serviceAreaId: ticket.serviceAreaId,
      marketMetadataVersion: 1,
      marketMetadataSource: "server_registry",
      status: "open",
      createdAt: updatedAt,
      updatedAt
    });
    await db.collection("supportTickets").doc(ticket.id).collection("messages").doc("customer-message").set({
      senderUid: ticket.customerId,
      senderRole: "customer",
      body: "Browser test message for " + ticket.id,
      read: false,
      createdAt: updatedAt
    });
  }
  process.stdout.write("Firebase Auth + Firestore emulator fixtures seeded.\n");
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
