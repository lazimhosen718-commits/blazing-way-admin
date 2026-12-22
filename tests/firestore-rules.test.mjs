import { readFile } from "node:fs/promises";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, collection, collectionGroup, getDocs, query, where, serverTimestamp, updateDoc } from "firebase/firestore";

const PROJECT_ID = "blazing-way-rules-test";
let env;
let dbByRole = {};

before(async () => {
  const rules = await readFile(new URL("../firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({ projectId: PROJECT_ID, firestore: { rules } });
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const admins = [
      ["ride-user", "ride"], ["food-user", "food"],
      ["food-rider-user", "food_rider"], ["parcel-user", "parcel"],
      ["support-user", "support", "active"], ["system-user", "system", "active"],
      ["inactive-ride-user", "ride", "disabled"]
    ];
    const scopeByRole = {
      ride: { countryCodes: ["BD"], serviceKeys: ["bike_ride", "car_ride"], serviceAreas: { BD: ["dhaka-core"] } },
      food: { countryCodes: ["BD"], serviceKeys: ["food"], serviceAreas: { BD: ["dhaka-core"] } },
      food_rider: { countryCodes: ["BD"], serviceKeys: ["food_delivery"], serviceAreas: { BD: ["dhaka-core"] } },
      parcel: { countryCodes: ["BD"], serviceKeys: ["parcel", "business_delivery"], serviceAreas: { BD: ["dhaka-core"] } },
      support: { countryCodes: ["BD"], serviceKeys: ["bike_ride", "food", "food_delivery", "parcel", "business_delivery"], serviceAreas: { BD: ["dhaka-core"] } }
    };
    for (const [uid, role, status = "active"] of admins) {
      await setDoc(doc(db, "adminAccounts", uid), { uid, role, status, ...(scopeByRole[role] ? { accessScope: scopeByRole[role] } : {}) });
    }
    const trustedMarket = {
      countryCode: "BD", currencyCode: "BDT", serviceAreaId: "dhaka-core",
      marketMetadataVersion: 1, marketMetadataSource: "server_registry",
      marketMetadataResolvedAt: new Date()
    };
    await setDoc(doc(db, "driverApplications", "driver-1"), {
      ...trustedMarket, uid: "driver-1", role: "driver", serviceKey: "bike_ride",
      vehicleType: "bike", status: "approved"
    });
    await setDoc(doc(db, "driverPresence", "driver-1"), {
      ...trustedMarket, uid: "driver-1", serviceKey: "bike_ride", online: true
    });
    await setDoc(doc(db, "driverPresence", "driver-unscoped"), {
      uid: "driver-unscoped", online: true, updatedAt: new Date()
    });
    await setDoc(doc(db, "driverApplications", "driver-outside"), {
      ...trustedMarket, uid: "driver-outside", role: "driver", serviceKey: "bike_ride",
      serviceAreaId: "other-area", vehicleType: "bike", status: "approved"
    });
    await setDoc(doc(db, "foodCustomerProfiles", "food-customer-1"), { role: "food_customer" });
    await setDoc(doc(db, "merchantProfiles", "merchant-1"), {
      ...trustedMarket, uid: "merchant-1", role: "merchant", serviceKey: "food", status: "approved"
    });
    await setDoc(doc(db, "foodRiderProfiles", "food-rider-1"), {
      ...trustedMarket, uid: "food-rider-1", role: "food_rider", serviceKey: "food_delivery", status: "approved"
    });
    await setDoc(doc(db, "parcelRiderProfiles", "parcel-rider-1"), {
      ...trustedMarket, uid: "parcel-rider-1", role: "parcel_rider", serviceKey: "parcel", status: "approved"
    });
    await setDoc(doc(db, "foodOrders", "food-order-1"), { marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(), countryCode: "BD", currencyCode: "BDT", serviceAreaId: "dhaka-core",  serviceKey: "food", customerId: "customer-1", merchantId: "merchant-1", status: "pending" });
    await setDoc(doc(db, "foodOrders", "food-rider-order-1"), { marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(), countryCode: "BD", currencyCode: "BDT", serviceAreaId: "dhaka-core", serviceKey: "food", deliveryServiceKey: "food_delivery", customerId: "customer-2", merchantId: "merchant-1", status: "pending" });
    await setDoc(doc(db, "passengerWallets", "customer-1"), { balance: 250 });
    await setDoc(doc(db, "depositRequests", "deposit-1"), { passengerId: "customer-1", amount: 100, status: "pending" });
    await setDoc(doc(db, "walletTransactions", "transaction-1"), { userId: "customer-1", passengerId: "customer-1", type: "deposit", amount: 100 });
    await setDoc(doc(db, "walletTransactions", "ride-settlement-1"), {
      ...trustedMarket, userId: "customer-1", passengerId: "customer-1",
      driverId: "driver-1", type: "ride_settlement", serviceKey: "bike_ride"
    });
    await setDoc(doc(db, "driverWallets", "driver-1"), { balance: 500 });
    await setDoc(doc(db, "driverPayments", "payment-1"), { driverId: "driver-1", amount: 300 });
    await setDoc(doc(db, "driverPayoutPreferences", "driver-1"), { driverId: "driver-1", method: "bkash" });
    await setDoc(doc(db, "merchantWallets", "merchant-1"), { balance: 100 });
    await setDoc(doc(db, "foodWalletTransactions", "fee-1"), {
      ...trustedMarket, ownerId: "merchant-1", ownerRole: "merchant",
      serviceKey: "food", deliveryServiceKey: "food_delivery", amount: 1
    });
    await setDoc(doc(db, "foodWalletTransactions", "rider-fee-1"), {
      ...trustedMarket, ownerId: "food-rider-1", ownerRole: "food_rider",
      serviceKey: "food", deliveryServiceKey: "food_delivery", amount: 1
    });
    await setDoc(doc(db, "foodRiderWallets", "food-rider-1"), { balance: 75 });
    await setDoc(doc(db, "rideBookings", "ride-order-1"), { marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(), countryCode: "BD", currencyCode: "BDT", serviceAreaId: "dhaka-core", serviceKey: "bike_ride", passengerId: "customer-1", vehicleType: "bike", driverId: null, status: "pending" });
    await setDoc(doc(db, "parcelOrders", "parcel-order-1"), { marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(), countryCode: "BD", currencyCode: "BDT", serviceAreaId: "dhaka-core",  serviceKey: "parcel", customerId: "customer-1", assignedRiderId: null, status: "pending" });
    await setDoc(doc(db, "businessDeliveryOrders", "business-order-1"), { marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(), countryCode: "BD", currencyCode: "BDT", serviceAreaId: "dhaka-core",  serviceKey: "business_delivery", customerId: "customer-1", assignedRiderId: null, status: "pending" });
    await setDoc(doc(db, "customerInbox", "customer-1", "messages", "customer-message"), { senderUid: "customer-1", senderRole: "customer", body: "Help", read: false });
    await setDoc(doc(db, "supportTickets", "ticket-1"), {
      customerId: "customer-1", orderCollection: "rideBookings", orderId: "ride-order-1",
      countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-core",
      marketMetadataVersion: 1, marketMetadataSource: "server_registry", status: "open"
    });
    await setDoc(doc(db, "supportTickets", "ticket-outside"), {
      customerId: "customer-2", countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "outside-area",
      marketMetadataVersion: 1, marketMetadataSource: "server_registry", status: "open"
    });
    await setDoc(doc(db, "supportTickets", "ticket-1", "messages", "message-1"), {
      senderUid: "customer-1", senderRole: "customer", body: "Need help", read: false
    });
    await setDoc(doc(db, "platformSettings", "rideCommission"), { bike: 5, car: 5 });
    await setDoc(doc(db, "platformSettings", "rideOperations"), { gpsEnabled: true });
    await setDoc(doc(db, "platformOffers", "offer-1"), { active: true, title: "Offer" });
    await setDoc(doc(db, "adminAuditLogs", "log-1"), { actorUid: "super-admin" });
    await setDoc(doc(db, "securityRestrictions", "restricted-customer"), {
      status: "restricted", reason: "Suspicious repeated activity", updatedAt: new Date()
    });
    // Deliberately seed a stale restriction to prove the fixed Super Admin identity is never locked out.
    await setDoc(doc(db, "securityRestrictions", "fINwRzYnqVUy6to1ZBvHzvACyqm1"), {
      status: "restricted", reason: "E2E Super Admin bypass fixture", updatedAt: new Date()
    });
    await setDoc(doc(db, "securityReviewTickets", "appeal-restricted-customer"), {
      customerUid: "restricted-customer", status: "pending", assignedSupportUid: null
    });
  });
  for (const [role, uid] of [
    ["ride", "ride-user"], ["food", "food-user"], ["food_rider", "food-rider-user"],
    ["parcel", "parcel-user"], ["support", "support-user"], ["system", "system-user"]
  ]) dbByRole[role] = env.authenticatedContext(uid).firestore();
});

after(async () => { if (env) await env.cleanup(); });

const path = (db, collectionName, id) => doc(db, collectionName, id);
const checks = [
  ["Ride Admin reads in-scope Driver application", "ride", "driverApplications", "driver-1", true],
  ["Ride Admin cannot read Food customer", "ride", "foodCustomerProfiles", "food-customer-1", false],
  ["Food Admin cannot read unscoped Food customer profile", "food", "foodCustomerProfiles", "food-customer-1", false],
  ["Food Admin cannot read Ride application", "food", "driverApplications", "driver-1", false],
  ["Food Rider Admin reads in-scope Food Rider profile", "food_rider", "foodRiderProfiles", "food-rider-1", true],
  ["Food Rider Admin reads Food order", "food_rider", "foodOrders", "food-rider-order-1", true],
  ["Food Rider Admin cannot read Food wallet", "food_rider", "merchantWallets", "merchant-1", false],
  ["Food Admin reads in-scope Merchant fee ledger", "food", "foodWalletTransactions", "fee-1", true],
  ["Parcel Admin reads Parcel order", "parcel", "parcelOrders", "parcel-order-1", true],
  ["Parcel Admin cannot read Ride application", "parcel", "driverApplications", "driver-1", false],
  ["Support Admin cannot read unscoped customer Inbox message", "support", "customerInbox/customer-1/messages", "customer-message", false],
  ["Support Admin cannot read Ride application", "support", "driverApplications", "driver-1", false],
  ["System Admin has no operational customer data access", "system", "foodCustomerProfiles", "food-customer-1", false],
  ["System Admin has no Ride data access", "system", "driverApplications", "driver-1", false]
];

for (const [name, role, collectionName, id, allowed] of checks) {
  test(name, async () => {
    const ref = collectionName.includes("/") ? doc(dbByRole[role], ...collectionName.split("/"), id) : path(dbByRole[role], collectionName, id);
    if (allowed) await assertSucceeds(getDoc(ref));
    else await assertFails(getDoc(ref));
  });
}

test("Parcel Admin must use explicit market filters; unscoped collection reads are denied", async () => {
  const scoped = query(
    collection(dbByRole.parcel, "parcelOrders"),
    where("marketMetadataVersion", "==", 1),
    where("marketMetadataSource", "==", "server_registry"),
    where("countryCode", "==", "BD"),
    where("serviceKey", "==", "parcel"),
    where("serviceAreaId", "==", "dhaka-core")
  );
  await assertSucceeds(getDocs(scoped));
  await assertFails(getDocs(collection(dbByRole.parcel, "parcelOrders")));
});

test("Service Admin cannot read an order outside its assigned service area", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "parcelOrders", "outside-area"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(), countryCode: "BD", currencyCode: "BDT", serviceAreaId: "chattogram", serviceKey: "parcel", customerId: "customer-2",
      assignedRiderId: null, status: "pending"
    });
  });
  await assertFails(getDoc(doc(dbByRole.parcel, "parcelOrders", "outside-area")));
});

test("Legacy orders without server metadata are not visible to Service Admins", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "parcelOrders", "legacy-order"), {
      customerId: "customer-3", assignedRiderId: null, status: "pending"
    });
  });
  await assertFails(getDoc(doc(dbByRole.parcel, "parcelOrders", "legacy-order")));
});

test("Food Rider Admin reads only Food orders with server-stamped delivery scope", async () => {
  await assertSucceeds(getDoc(doc(dbByRole.food, "foodOrders", "food-order-1")));
  await assertFails(getDoc(doc(dbByRole.food_rider, "foodOrders", "food-order-1")));
  await assertSucceeds(getDoc(doc(dbByRole.food_rider, "foodOrders", "food-rider-order-1")));
  await assertSucceeds(getDoc(doc(dbByRole.food, "foodOrders", "food-rider-order-1")));
});

test("Service Admin cannot create or change another Admin account", async () => {
  await assertFails(setDoc(doc(dbByRole.ride, "adminAccounts", "new-admin"), { role: "food", status: "active" }));
});
test("Ride Admin may assign an approved driver only on an in-scope Ride booking", async () => {
  await assertSucceeds(updateDoc(doc(dbByRole.ride, "rideBookings", "ride-order-1"), {
    status: "accepted", driverId: "driver-1", assignedAt: serverTimestamp()
  }));
});

test("Ride Admin cannot rewrite passenger or fare fields", async () => {
  await assertFails(updateDoc(doc(dbByRole.ride, "rideBookings", "ride-order-1"), {
    passengerId: "attacker", fare: 1
  }));
});

test("Food and Food Rider Admin browser writes to Food orders are denied; trusted callables own mutations", async () => {
  await assertFails(updateDoc(doc(dbByRole.food, "foodOrders", "food-order-1"), { status: "accepted" }));
  await assertFails(updateDoc(doc(dbByRole.food_rider, "foodOrders", "food-rider-order-1"), { status: "accepted" }));
});

test("Parcel Admin may assign an approved Parcel Rider within scope", async () => {
  await assertSucceeds(updateDoc(doc(dbByRole.parcel, "parcelOrders", "parcel-order-1"), {
    assignedRiderId: "parcel-rider-1", status: "assigned", assignedAt: serverTimestamp()
  }));
});

test("Parcel Admin cannot rewrite customer or delivery address fields", async () => {
  await assertFails(updateDoc(doc(dbByRole.parcel, "parcelOrders", "parcel-order-1"), {
    customerId: "attacker", deliveryAddress: "attacker address"
  }));
});

test("Support and System Admin cannot mutate operational orders", async () => {
  await assertFails(updateDoc(doc(dbByRole.support, "parcelOrders", "parcel-order-1"), { status: "assigned" }));
  await assertFails(updateDoc(doc(dbByRole.system, "parcelOrders", "parcel-order-1"), { status: "assigned" }));
});

test("Parcel Admin cannot assign an order outside its market scope", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "parcelOrders", "outside-write"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry", countryCode: "BD",
      serviceKey: "parcel", serviceAreaId: "outside-area", customerId: "customer-2",
      assignedRiderId: null, status: "pending"
    });
  });
  await assertFails(updateDoc(doc(dbByRole.parcel, "parcelOrders", "outside-write"), {
    assignedRiderId: "parcel-rider-1", status: "assigned", assignedAt: serverTimestamp()
  }));
});

test("Service Admin cannot read private Ride commission settings", async () => {
  await assertFails(getDoc(doc(dbByRole.ride, "platformSettings", "rideCommission")));
});
test("Service Admin cannot publish offers", async () => {
  await assertFails(setDoc(doc(dbByRole.support, "platformOffers", "new-offer"), { active: true }));
});
test("Admin account documents are private to their own account; Super Admin uses audited server actions", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertFails(getDoc(doc(superDb, "adminAccounts", "ride-user")));
  await assertFails(getDocs(collection(superDb, "adminAccounts")));
  await assertFails(getDocs(collection(dbByRole.ride, "adminAccounts")));
});
test("Only Super Admin can read Admin audit logs", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertSucceeds(getDoc(doc(superDb, "adminAuditLogs", "log-1")));
  await assertFails(getDoc(doc(dbByRole.support, "adminAuditLogs", "log-1")));
});

test("Even Super Admin browser clients cannot mutate Admin identity or forge audit events", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertFails(setDoc(doc(superDb, "adminAccounts", "browser-created-admin"), {
    uid: "browser-created-admin", role: "food", status: "active"
  }));
  await assertFails(updateDoc(doc(superDb, "adminAccounts", "ride-user"), { role: "super_admin", status: "active" }));
  await assertFails(setDoc(doc(superDb, "adminAuditLogs", "forged-log"), {
    actorUid: "fINwRzYnqVUy6to1ZBvHzvACyqm1", action: "forged", createdAt: serverTimestamp()
  }));
});
test("Super Admin browser cannot directly read personal profile or customer order records", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  for (const [collectionName, id] of [
    ["driverApplications", "driver-1"], ["foodCustomerProfiles", "food-customer-1"],
    ["passengerProfiles", "passenger-1"], ["parcelOrders", "parcel-order-1"]
  ]) await assertFails(getDoc(doc(superDb, collectionName, id)));
});


// Additional negative-path checks: disabled accounts, identity boundaries,
// customer inbox privacy, and approved-rider assignment boundaries.
test("Disabled Ride Admin cannot read Ride applications", async () => {
  const db = env.authenticatedContext("inactive-ride-user").firestore();
  await assertFails(getDoc(doc(db, "driverApplications", "driver-1")));
});

test("A user cannot grant themselves an Admin role", async () => {
  const db = env.authenticatedContext("ordinary-user").firestore();
  await assertFails(setDoc(doc(db, "adminAccounts", "ordinary-user"), {
    uid: "ordinary-user", role: "ride", status: "active"
  }));
});

test("Customer can read own Inbox message", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  await assertSucceeds(getDoc(doc(db, "customerInbox", "customer-1", "messages", "customer-message")));
});

test("Customer cannot read another customer's Inbox message", async () => {
  const db = env.authenticatedContext("other-customer").firestore();
  await assertFails(getDoc(doc(db, "customerInbox", "customer-1", "messages", "customer-message")));
});

test("Unassigned Parcel Rider cannot read a pending Parcel order", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "parcelOrders", "unassigned-pending-order"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(),
      countryCode: "BD", currencyCode: "BDT", serviceAreaId: "dhaka-core", serviceKey: "parcel",
      customerId: "customer-2", assignedRiderId: null, status: "pending"
    });
  });
  const db = env.authenticatedContext("parcel-rider-1").firestore();
  await assertFails(getDoc(doc(db, "parcelOrders", "unassigned-pending-order")));
});

test("Parcel Admin cannot read Food wallet ledger", async () => {
  await assertFails(getDoc(doc(dbByRole.parcel, "foodWalletTransactions", "fee-1")));
});


// Additional regression coverage for immutable ledgers, customer preferences,
// published offers, and rider-specific access boundaries.
test("Customer cannot create or modify a passenger wallet", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  await assertFails(setDoc(doc(db, "passengerWallets", "customer-1"), {
    balance: 9999, updatedAt: new Date()
  }));
});

test("Customer cannot write a wallet transaction directly", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  await assertFails(setDoc(doc(db, "walletTransactions", "fake-credit"), {
    userId: "customer-1", passengerId: "customer-1", type: "deposit",
    amount: 5000, method: "bKash", transactionId: "FAKE123",
    depositRequestId: "fake-request", createdAt: new Date()
  }));
});

test("Food Admin cannot modify an immutable Food wallet ledger entry", async () => {
  await assertFails(setDoc(doc(dbByRole.food, "foodWalletTransactions", "fee-1"), {
    ownerId: "merchant-1", amount: 999
  }));
});

test("Food Rider Admin cannot directly create or change Food orders", async () => {
  await assertFails(setDoc(doc(dbByRole.food_rider, "foodOrders", "new-order"), {
    customerId: "customer-1", merchantId: "merchant-1", status: "pending"
  }));
  await assertFails(setDoc(doc(dbByRole.food_rider, "foodOrders", "food-order-1"), {
    customerId: "customer-1", merchantId: "merchant-1", status: "delivered"
  }));
});

test("Parcel Rider cannot self-assign an unassigned order", async () => {
  const db = env.authenticatedContext("parcel-rider-1").firestore();
  await assertFails(setDoc(doc(db, "parcelOrders", "parcel-order-1"), {
    customerId: "customer-1", assignedRiderId: "parcel-rider-1", status: "assigned"
  }));
});

test("Parcel Rider cannot skip the allowed delivery state transitions", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "parcelOrders", "assigned-order"), {
      customerId: "customer-1", assignedRiderId: "parcel-rider-1",
      status: "assigned", assignedAt: new Date()
    });
  });
  const db = env.authenticatedContext("parcel-rider-1").firestore();
  await assertFails(setDoc(doc(db, "parcelOrders", "assigned-order"), {
    customerId: "customer-1", assignedRiderId: "parcel-rider-1", status: "delivered"
  }));
});

test("Signed-in customer can read an active offer", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  await assertSucceeds(getDoc(doc(db, "platformOffers", "offer-1")));
});

test("Signed-in customer cannot read an inactive offer", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "platformOffers", "inactive-offer"), {
      active: false, title: "Draft"
    });
  });
  const db = env.authenticatedContext("customer-1").firestore();
  await assertFails(getDoc(doc(db, "platformOffers", "inactive-offer")));
});

test("User can write only their own app preferences", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  const own = doc(db, "userPreferences", "customer-1", "apps", "customer");
  const other = doc(db, "userPreferences", "another-user", "apps", "customer");
  const { serverTimestamp } = await import("firebase/firestore");
  await assertSucceeds(setDoc(own, {
    uid: "customer-1", app: "customer", language: "bn",
    country: "BD", currency: "BDT", updatedAt: serverTimestamp()
  }));
  await assertFails(setDoc(other, {
    uid: "another-user", app: "customer", language: "bn",
    country: "BD", currency: "BDT", updatedAt: serverTimestamp()
  }));
});

test("Approved driver can read only their own ride offers", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "rideOffers", "offer-driver-1"), {
      driverId: "driver-1", bookingId: "ride-1"
    });
    await setDoc(doc(context.firestore(), "rideOffers", "offer-driver-2"), {
      driverId: "another-driver", bookingId: "ride-2"
    });
  });
  const db = env.authenticatedContext("driver-1").firestore();
  await assertSucceeds(getDoc(doc(db, "rideOffers", "offer-driver-1")));
  await assertFails(getDoc(doc(db, "rideOffers", "offer-driver-2")));
});

test("Customer cannot create Parcel orders directly; callable must stamp trusted market metadata", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  await assertFails(setDoc(doc(db, "parcelOrders", "client-forged-parcel"), {
    customerId: "customer-1", customerName: "Customer", customerPhone: "01700000000",
    pickupAddress: "Pickup Road", deliveryAddress: "Drop Road", receiverName: "Receiver",
    receiverPhone: "01700000000", parcelDescription: "Documents", status: "pending",
    assignedRiderId: null, createdAt: new Date()
  }));
});

test("Customer cannot create Business Delivery orders directly; callable must stamp trusted market metadata", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  await assertFails(setDoc(doc(db, "businessDeliveryOrders", "client-forged-business"), {
    customerId: "customer-1", businessName: "Shop", contactName: "Owner",
    contactPhone: "01700000000", pickupAddress: "Pickup Road",
    deliveryAddress: "Drop Road", productDescription: "Goods",
    status: "pending", assignedRiderId: null, createdAt: new Date()
  }));
});

test("Customer cannot create Ride bookings directly; callable must stamp trusted market metadata", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  await assertFails(setDoc(doc(db, "rideBookings", "client-forged-ride"), {
    passengerId: "customer-1", pickup: "Malibagh", destination: "Airport",
    vehicleType: "bike", distanceKm: 12, estimatedFare: 180,
    pickupLat: 23.75, pickupLng: 90.41, status: "pending", createdAt: new Date()
  }));
});

test("Customer cannot read private rideOperations settings directly", async () => {
  const customerDb = env.authenticatedContext("customer-1").firestore();
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertFails(getDoc(doc(customerDb, "platformSettings", "rideOperations")));
  await assertSucceeds(getDoc(doc(superDb, "platformSettings", "rideOperations")));
});

test("Only Super Admin can read global platform control settings", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  const serviceDb = env.authenticatedContext("service-admin-1").firestore();
  await assertSucceeds(getDoc(doc(superDb, "platformSettings", "globalOperations")));
  await assertFails(getDoc(doc(serviceDb, "platformSettings", "globalOperations")));
});

test("Global platform control cannot be changed directly from a client", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertFails(setDoc(doc(superDb, "platformSettings", "globalOperations"), {
    platformEnabled: false, emergencyStop: true, serviceEnabled: {}, updatedBy: "fINwRzYnqVUy6to1ZBvHzvACyqm1"
  }));
});

test("Future and unlisted collections remain denied even to Super Admin browser clients", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "futurePrivateCollection", "secret-record"), { value: "private" });
  });
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertFails(getDoc(doc(superDb, "futurePrivateCollection", "secret-record")));
});


test("Ride Admin can update only a Ride booking inside its explicit server-stamped scope", async () => {
  const ref = doc(dbByRole.ride, "rideBookings", "ride-order-1");
  await assertSucceeds(updateDoc(ref, { status: "cancelled" }));
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "rideBookings", "legacy-ride"), {
      passengerId: "customer-2", vehicleType: "bike", status: "pending"
    });
  });
  await assertFails(updateDoc(doc(dbByRole.ride, "rideBookings", "legacy-ride"), { status: "cancelled" }));
});

test("Parcel Admin may assign only an order within its assigned market scope", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "parcelRiderProfiles", "approved-parcel-rider"), {
      role: "parcel_rider", status: "approved"
    });
  });
  await assertSucceeds(updateDoc(doc(dbByRole.parcel, "parcelOrders", "parcel-order-1"), {
    status: "assigned", assignedRiderId: "approved-parcel-rider", assignedAt: serverTimestamp()
  }));
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "parcelOrders", "outside-assignment"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(),
      countryCode: "BD", currencyCode: "BDT", serviceAreaId: "chattogram", serviceKey: "parcel",
      customerId: "customer-2", assignedRiderId: null, status: "pending"
    });
  });
  await assertFails(updateDoc(doc(dbByRole.parcel, "parcelOrders", "outside-assignment"), {
    status: "assigned", assignedRiderId: "approved-parcel-rider", assignedAt: serverTimestamp()
  }));
});

test("Personal presence and financial records are not directly readable by Super Admin clients", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  for (const collectionName of ["driverPresence", "passengerWallets", "merchantWallets", "foodRiderWallets"]) {
    await assertFails(getDoc(doc(superDb, collectionName, collectionName === "driverPresence" ? "driver-unscoped" : collectionName === "passengerWallets" ? "customer-1" : collectionName === "merchantWallets" ? "merchant-1" : "food-rider-1")));
  }
});


test("Driver GPS presence writes must use the server callable; Super Admin can force offline", async () => {
  const driverDb = env.authenticatedContext("driver-1").firestore();
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertFails(setDoc(doc(driverDb, "driverPresence", "driver-unscoped"), {
    uid: "driver-1", online: true, lat: 23.78, lng: 90.41,
    accuracy: 10, updatedAt: serverTimestamp(),
    countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-core",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry"
  }));
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "driverPresence", "driver-unscoped"), {
      uid: "driver-1", online: true, lat: 23.78, lng: 90.41, updatedAt: new Date()
    });
  });
  await assertSucceeds(updateDoc(doc(superDb, "driverPresence", "driver-unscoped"), {
    online: false, updatedAt: serverTimestamp()
  }));
});

// Support Inbox remains fail-closed until conversations carry trusted,
// server-stamped market metadata and the scoped support workflow is deployed.
test("Support Admin cannot query customer messages through collectionGroup", async () => {
  const customerMessages = query(
    collectionGroup(dbByRole.support, "messages"),
    where("senderRole", "==", "customer")
  );
  await assertFails(getDocs(customerMessages));
});

test("Support Admin cannot reply to a customer Inbox conversation", async () => {
  await assertFails(setDoc(doc(dbByRole.support, "customerInbox", "customer-1", "messages", "support-reply"), {
    senderUid: "support-user",
    senderRole: "admin",
    body: "We are checking this request.",
    read: false,
    createdAt: serverTimestamp()
  }));
});

test("Customer cannot self-stamp trusted market metadata on Inbox messages", async () => {
  const customerDb = env.authenticatedContext("customer-2").firestore();
  await assertFails(setDoc(doc(customerDb, "customerInbox", "customer-2", "messages", "spoofed-market"), {
    senderUid: "customer-2",
    senderRole: "customer",
    body: "Please help",
    read: false,
    createdAt: serverTimestamp(),
    marketMetadataVersion: 1,
    marketMetadataSource: "server_registry",
    countryCode: "BD",
    serviceKey: "support",
    serviceAreaId: "dhaka-core"
  }));
});

test("Super Admin can reply to a customer Inbox conversation", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertSucceeds(setDoc(doc(superDb, "customerInbox", "customer-1", "messages", "super-admin-reply"), {
    senderUid: "fINwRzYnqVUy6to1ZBvHzvACyqm1",
    senderRole: "admin",
    body: "We are checking this request.",
    read: false,
    createdAt: serverTimestamp()
  }));
});

test("Support Admin can read only tickets and messages inside its explicit market scope", async () => {
  await assertSucceeds(getDoc(doc(dbByRole.support, "supportTickets", "ticket-1")));
  await assertSucceeds(getDoc(doc(dbByRole.support, "supportTickets", "ticket-1", "messages", "message-1")));
  await assertFails(getDoc(doc(dbByRole.support, "supportTickets", "ticket-outside")));
  // A Ride Admin with the same market tuple still has no Support Ticket role.
  await assertFails(getDoc(doc(dbByRole.ride, "supportTickets", "ticket-1")));
  await assertFails(getDoc(doc(dbByRole.ride, "supportTickets", "ticket-1", "messages", "message-1")));
});

test("Support Admin cannot create or mutate Support Tickets directly", async () => {
  await assertFails(setDoc(doc(dbByRole.support, "supportTickets", "forged-ticket"), {
    customerId: "customer-1", countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-core",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry", status: "open"
  }));
  await assertFails(setDoc(doc(dbByRole.support, "supportTickets", "ticket-1", "messages", "forged-message"), {
    senderUid: "support-user", senderRole: "support", body: "Forged reply", read: false
  }));
});

test("Customer can read own Support Ticket but not another customer's ticket", async () => {
  const own = env.authenticatedContext("customer-1").firestore();
  const other = env.authenticatedContext("customer-2").firestore();
  await assertSucceeds(getDoc(doc(own, "supportTickets", "ticket-1")));
  await assertFails(getDoc(doc(other, "supportTickets", "ticket-1")));
});

// Comprehensive regression guard: every Service Admin role must remain
// denied access to sensitive identity and financial collections until those
// records have trusted market metadata and dedicated scoped queries.
test("Provider profiles and GPS presence are visible only inside the assigned market scope", async () => {
  await assertSucceeds(getDoc(doc(dbByRole.ride, "driverApplications", "driver-1")));
  await assertSucceeds(getDoc(doc(dbByRole.ride, "driverPresence", "driver-1")));
  await assertFails(getDoc(doc(dbByRole.ride, "driverApplications", "driver-outside")));
  await assertSucceeds(getDoc(doc(dbByRole.food, "merchantProfiles", "merchant-1")));
  await assertSucceeds(getDoc(doc(dbByRole.food_rider, "foodRiderProfiles", "food-rider-1")));
  await assertSucceeds(getDoc(doc(dbByRole.parcel, "parcelRiderProfiles", "parcel-rider-1")));
  await assertFails(getDoc(doc(dbByRole.ride, "merchantProfiles", "merchant-1")));
  await assertFails(getDoc(doc(dbByRole.food, "foodRiderProfiles", "food-rider-1")));
  await assertFails(getDoc(doc(dbByRole.parcel, "foodRiderProfiles", "food-rider-1")));
});

test("Provider profile creation and review are server-only, even for Super Admin clients", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  const clientCreateRecords = [
    ["driverApplications", "new-driver"],
    ["merchantProfiles", "new-merchant"],
    ["foodRiderProfiles", "new-food-rider"],
    ["parcelRiderProfiles", "new-parcel-rider"]
  ];
  for (const [collectionName, id] of clientCreateRecords) {
    await assertFails(setDoc(doc(superDb, collectionName, id), {
      uid: id, role: "driver", status: "pending",
      countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-core",
      marketMetadataVersion: 1, marketMetadataSource: "server_registry"
    }));
  }
  for (const [collectionName, id] of [
    ["driverApplications", "driver-1"],
    ["merchantProfiles", "merchant-1"],
    ["foodRiderProfiles", "food-rider-1"],
    ["parcelRiderProfiles", "parcel-rider-1"]
  ]) {
    await assertFails(updateDoc(doc(superDb, collectionName, id), {
      status: "approved", reviewedBy: "fINwRzYnqVUy6to1ZBvHzvACyqm1",
      reviewedAt: serverTimestamp()
    }));
  }
});

test("Customer profiles are created without Firebase login email", async () => {
  const passengerDb = env.authenticatedContext("privacy-passenger", {
    email: "login-only@example.com"
  }).firestore();
  const foodDb = env.authenticatedContext("privacy-food-customer", {
    email: "login-only@example.com"
  }).firestore();
  const passengerProfile = {
    uid: "privacy-passenger", fullName: "Privacy Passenger",
    phone: "01712345678", role: "passenger", createdAt: serverTimestamp()
  };
  const foodProfile = {
    uid: "privacy-food-customer", fullName: "Privacy Food Customer",
    phone: "01712345678", role: "food_customer", createdAt: serverTimestamp()
  };
  await assertSucceeds(setDoc(doc(passengerDb, "passengerProfiles", "privacy-passenger"), passengerProfile));
  await assertSucceeds(setDoc(doc(foodDb, "foodCustomerProfiles", "privacy-food-customer"), foodProfile));

  await assertFails(setDoc(doc(passengerDb, "passengerProfiles", "email-must-not-be-stored"), {
    uid: "email-must-not-be-stored", fullName: "Email Must Not Be Stored",
    email: "login-only@example.com", phone: "01712345678",
    role: "passenger", createdAt: serverTimestamp()
  }));
});

test("Service Admins can read only market-tagged transaction entries for their service", async () => {
  await assertSucceeds(getDoc(doc(dbByRole.ride, "walletTransactions", "ride-settlement-1")));
  await assertFails(getDoc(doc(dbByRole.food, "walletTransactions", "ride-settlement-1")));
  await assertSucceeds(getDoc(doc(dbByRole.food, "foodWalletTransactions", "fee-1")));
  await assertSucceeds(getDoc(doc(dbByRole.food_rider, "foodWalletTransactions", "rider-fee-1")));
  await assertFails(getDoc(doc(dbByRole.food, "foodWalletTransactions", "rider-fee-1")));
  await assertFails(getDoc(doc(dbByRole.parcel, "foodWalletTransactions", "fee-1")));
});

test("Provider scope queries require exact server-stamped market filters", async () => {
  const rideQuery = query(collection(dbByRole.ride, "driverApplications"),
    where("role", "==", "driver"), where("countryCode", "==", "BD"),
    where("serviceKey", "==", "bike_ride"), where("serviceAreaId", "==", "dhaka-core"),
    where("marketMetadataVersion", "==", 1), where("marketMetadataSource", "==", "server_registry"));
  assert.equal((await getDocs(rideQuery)).size, 1);
  const merchantQuery = query(collection(dbByRole.food, "merchantProfiles"),
    where("role", "==", "merchant"), where("countryCode", "==", "BD"),
    where("serviceKey", "==", "food"), where("serviceAreaId", "==", "dhaka-core"),
    where("marketMetadataVersion", "==", 1), where("marketMetadataSource", "==", "server_registry"));
  assert.equal((await getDocs(merchantQuery)).size, 1);
});

test("All Service Admin roles are denied unscoped identity and financial records", async () => {
  const sensitive = [
    ["driverApplications", "private-driver"],
    ["driverPresence", "private-driver"],
    ["driverPayments", "private-payment"],
    ["passengerProfiles", "private-passenger"],
    ["passengerWallets", "private-passenger"],
    ["depositRequests", "private-deposit"],
    ["walletTransactions", "private-transaction"],
    ["withdrawalRequests", "private-withdrawal"],
    ["driverPayoutPreferences", "private-driver"],
    ["driverWallets", "private-driver"],
    ["foodCustomerProfiles", "private-food-customer"],
    ["merchantProfiles", "private-merchant"],
    ["foodRiderProfiles", "private-food-rider"],
    ["merchantWallets", "private-merchant"],
    ["foodRiderWallets", "private-food-rider"],
    ["foodWalletTransactions", "private-food-ledger"],
    ["foodOrderEvents", "private-food-event"],
    ["parcelRiderProfiles", "private-parcel-rider"]
  ];
  await env.withSecurityRulesDisabled(async (context) => {
    for (const [collectionName, id] of sensitive) {
      await setDoc(doc(context.firestore(), collectionName, id), {
        ownerId: "unrelated-owner", userId: "unrelated-owner",
        passengerId: "unrelated-owner", driverId: "unrelated-owner",
        actorUid: "unrelated-owner", balance: 125, amount: 25,
        status: "pending", privateFixture: true
      });
    }
  });

  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  for (const role of ["ride", "food", "food_rider", "parcel", "support", "system"]) {
    for (const [collectionName, id] of sensitive) {
      await assertFails(
        getDoc(doc(dbByRole[role], collectionName, id)),
        `${role} must not read ${collectionName}/${id}`
      );
      await assertFails(
        getDoc(doc(superDb, collectionName, id)),
        `Super Admin browser must not read personal data in ${collectionName}/${id}`
      );
    }
  }
});

test("Passenger financial mutations are server-only, including for Super Admin clients", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  const customer = env.authenticatedContext("customer-1").firestore();

  await assertFails(setDoc(doc(superDb, "passengerWallets", "customer-1"), {
    balance: 9999, updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(superDb, "passengerWallets", "customer-1"), {
    balance: 9999, updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(superDb, "depositRequests", "deposit-1"), {
    status: "approved", reviewedBy: "fINwRzYnqVUy6to1ZBvHzvACyqm1", reviewedAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(superDb, "driverPayments", "forged-driver-payment"), {
    driverId: "driver-1", driverName: "Driver", amount: 5000, method: "Cash",
    reference: "FORGED-REF", paidAt: serverTimestamp(),
    recordedBy: "fINwRzYnqVUy6to1ZBvHzvACyqm1", createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(superDb, "withdrawalRequests", "forged-withdrawal"), {
    userId: "driver-1", walletType: "driver", amount: 5000, status: "approved"
  }));
  await assertFails(setDoc(doc(superDb, "walletTransactions", "forged-superadmin-credit"), {
    userId: "customer-1", passengerId: "customer-1", type: "deposit", amount: 9999,
    method: "bKash", transactionId: "FAKE-12345", depositRequestId: "deposit-1",
    createdAt: serverTimestamp()
  }));

  await assertSucceeds(setDoc(doc(customer, "depositRequests", "customer-new-deposit"), {
    passengerId: "customer-1", amount: 100, method: "bKash",
    transactionId: "REAL-12345", status: "pending", createdAt: serverTimestamp()
  }));
});

test("Wallet and payment records remain readable only by their owner or Super Admin", async () => {
  const customer = env.authenticatedContext("customer-1").firestore();
  const otherCustomer = env.authenticatedContext("customer-2").firestore();
  const driver = env.authenticatedContext("driver-1").firestore();
  const otherDriver = env.authenticatedContext("driver-2").firestore();
  const merchant = env.authenticatedContext("merchant-1").firestore();
  const foodRider = env.authenticatedContext("food-rider-1").firestore();
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();

  const ownerChecks = [
    [customer, "passengerWallets", "customer-1"],
    [customer, "depositRequests", "deposit-1"],
    [customer, "walletTransactions", "transaction-1"],
    [driver, "driverWallets", "driver-1"],
    [driver, "driverPayments", "payment-1"],
    [driver, "driverPayoutPreferences", "driver-1"],
    [merchant, "merchantWallets", "merchant-1"],
    [foodRider, "foodRiderWallets", "food-rider-1"],
    [merchant, "foodWalletTransactions", "fee-1"]
  ];

  for (const [ownerDb, collectionName, id] of ownerChecks) {
    await assertSucceeds(getDoc(doc(ownerDb, collectionName, id)), `owner reads ${collectionName}/${id}`);
    await assertFails(getDoc(doc(superDb, collectionName, id)), `Super Admin browser denied personal financial data ${collectionName}/${id}`);
  }

  for (const [otherDb, collectionName, id] of [
    [otherCustomer, "passengerWallets", "customer-1"],
    [otherCustomer, "depositRequests", "deposit-1"],
    [otherCustomer, "walletTransactions", "transaction-1"],
    [otherDriver, "driverWallets", "driver-1"],
    [otherDriver, "driverPayments", "payment-1"],
    [otherDriver, "driverPayoutPreferences", "driver-1"]
  ]) {
    await assertFails(getDoc(doc(otherDb, collectionName, id)), `unrelated owner denied ${collectionName}/${id}`);
  }

  for (const role of ["ride", "food", "food_rider", "parcel", "support", "system"]) {
    for (const [collectionName, id] of [
      ["passengerWallets", "customer-1"], ["depositRequests", "deposit-1"],
      ["walletTransactions", "transaction-1"], ["driverWallets", "driver-1"],
      ["driverPayments", "payment-1"], ["driverPayoutPreferences", "driver-1"],
      ["merchantWallets", "merchant-1"], ["foodRiderWallets", "food-rider-1"]
    ]) {
      await assertFails(getDoc(doc(dbByRole[role], collectionName, id)), `${role} denied ${collectionName}/${id}`);
    }
    if (role === "food") {
      await assertSucceeds(getDoc(doc(dbByRole[role], "foodWalletTransactions", "fee-1")));
      await assertFails(getDoc(doc(dbByRole[role], "foodWalletTransactions", "rider-fee-1")));
    } else if (role === "food_rider") {
      await assertFails(getDoc(doc(dbByRole[role], "foodWalletTransactions", "fee-1")));
      await assertSucceeds(getDoc(doc(dbByRole[role], "foodWalletTransactions", "rider-fee-1")));
    } else {
      await assertFails(getDoc(doc(dbByRole[role], "foodWalletTransactions", "fee-1")));
      await assertFails(getDoc(doc(dbByRole[role], "foodWalletTransactions", "rider-fee-1")));
    }
  }
});

// Regression coverage for every scoped Admin order/ticket collection. A direct
// document read alone is not enough: production dashboards must issue the
// exact trusted market filters or Firestore Rules must reject the query.
test("Ride, Food, Food Rider, Parcel and Support Admin queries require exact market tuples", async () => {
  const marketFilters = (serviceKey, serviceField = "serviceKey") => [
    where("marketMetadataVersion", "==", 1),
    where("marketMetadataSource", "==", "server_registry"),
    where("countryCode", "==", "BD"),
    where(serviceField, "==", serviceKey),
    ...(serviceField === "deliveryServiceKey" ? [where("serviceKey", "==", "food")] : []),
    where("serviceAreaId", "==", "dhaka-core")
  ];

  await assertSucceeds(getDocs(query(
    collection(dbByRole.ride, "rideBookings"),
    where("vehicleType", "==", "bike"),
    ...marketFilters("bike_ride")
  )));
  await assertFails(getDocs(collection(dbByRole.ride, "rideBookings")));

  await assertSucceeds(getDocs(query(
    collection(dbByRole.food, "foodOrders"),
    ...marketFilters("food")
  )));
  await assertFails(getDocs(collection(dbByRole.food, "foodOrders")));

  await assertSucceeds(getDocs(query(
    collection(dbByRole.food_rider, "foodOrders"),
    ...marketFilters("food_delivery", "deliveryServiceKey")
  )));
  // deliveryServiceKey alone is insufficient: Rules also require serviceKey=food.
  await assertFails(getDocs(query(
    collection(dbByRole.food_rider, "foodOrders"),
    where("marketMetadataVersion", "==", 1),
    where("marketMetadataSource", "==", "server_registry"),
    where("countryCode", "==", "BD"),
    where("deliveryServiceKey", "==", "food_delivery"),
    where("serviceAreaId", "==", "dhaka-core")
  )));
  // A contradictory intake service must never satisfy the delivery Admin rule.
  await assertFails(getDocs(query(
    collection(dbByRole.food_rider, "foodOrders"),
    where("marketMetadataVersion", "==", 1),
    where("marketMetadataSource", "==", "server_registry"),
    where("countryCode", "==", "BD"),
    where("deliveryServiceKey", "==", "food_delivery"),
    where("serviceKey", "==", "parcel"),
    where("serviceAreaId", "==", "dhaka-core")
  )));
  await assertFails(getDocs(collection(dbByRole.food_rider, "foodOrders")));

  await assertSucceeds(getDocs(query(
    collection(dbByRole.parcel, "parcelOrders"),
    ...marketFilters("parcel")
  )));
  await assertFails(getDocs(collection(dbByRole.parcel, "parcelOrders")));

  await assertSucceeds(getDocs(query(
    collection(dbByRole.parcel, "businessDeliveryOrders"),
    ...marketFilters("business_delivery")
  )));
  await assertFails(getDocs(collection(dbByRole.parcel, "businessDeliveryOrders")));

  await assertSucceeds(getDocs(query(
    collection(dbByRole.support, "supportTickets"),
    ...marketFilters("bike_ride")
  )));
  await assertFails(getDocs(collection(dbByRole.support, "supportTickets")));
});


test("Only Super Admin can directly adjust Merchant and Food Rider wallet balances", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  const foodDb = dbByRole.food;
  const foodRiderDb = dbByRole.food_rider;

  // Service Admins cannot change financial balances. The current wallet
  // policy explicitly reserves manual balance adjustments to Super Admin.
  for (const clientDb of [foodDb, foodRiderDb]) {
    await assertFails(updateDoc(doc(clientDb, "merchantWallets", "merchant-1"), {
      balance: 999, updatedAt: serverTimestamp()
    }));
    await assertFails(updateDoc(doc(clientDb, "foodRiderWallets", "food-rider-1"), {
      balance: 999, updatedAt: serverTimestamp()
    }));
  }

  await assertSucceeds(updateDoc(doc(superDb, "merchantWallets", "merchant-1"), {
    balance: 101, updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(doc(superDb, "foodRiderWallets", "food-rider-1"), {
    balance: 76, updatedAt: serverTimestamp()
  }));
});


test("Restricted customer is blocked from direct Firestore app reads and writes but can read restriction status and own appeal", async () => {
  const restricted = env.authenticatedContext("restricted-customer").firestore();

  // The restricted user must be able to see the reason and track the appeal.
  const restriction = await assertSucceeds(getDoc(doc(restricted, "securityRestrictions", "restricted-customer")));
  assert.equal(restriction.data().status, "restricted");
  await assertSucceeds(getDoc(doc(restricted, "securityReviewTickets", "appeal-restricted-customer")));

  // Ordinary application paths are denied even when the user owns the record.
  await assertFails(getDoc(doc(restricted, "rideBookings", "ride-order-1")));
  await assertFails(getDoc(doc(restricted, "customerInbox", "restricted-customer", "messages", "any-message")));
  await assertFails(getDoc(doc(restricted, "userPreferences", "restricted-customer", "apps", "customer")));
  await assertFails(setDoc(doc(restricted, "userPreferences", "restricted-customer", "apps", "customer"), {
    uid: "restricted-customer", app: "customer", language: "bn", country: "BD",
    currency: "BDT", updatedAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(restricted, "customerInbox", "restricted-customer", "messages", "blocked-message"), {
    senderUid: "restricted-customer", senderRole: "customer", body: "Hello",
    read: false, createdAt: serverTimestamp()
  }));
  // Appeal records remain server-managed; direct client forgery is denied.
  await assertFails(setDoc(doc(restricted, "securityReviewTickets", "forged-appeal"), {
    customerUid: "restricted-customer", status: "pending"
  }));
});


test("Super Admin identity remains active but private customer and admin records stay unreadable", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertFails(getDoc(doc(superDb, "rideBookings", "ride-order-1")));
  await assertFails(getDoc(doc(superDb, "foodOrders", "food-order-1")));
  await assertFails(getDoc(doc(superDb, "parcelOrders", "parcel-order-1")));
  await assertFails(getDoc(doc(superDb, "adminAccounts", "ride-user")));
});


test("Customer can submit only a GPS-bounded unverified Emergency intake request", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  const request = {
    customerId: "customer-1", category: "Medicine",
    items: "Paracetamol 1 strip", phone: "+8801712345678", notes: "",
    gpsLat: 23.75, gpsLng: 90.41, gpsAccuracyM: 25,
    gpsCapturedAt: new Date(), locationVerification: "client_gps_unverified",
    status: "received_unverified", createdAt: serverTimestamp()
  };
  await assertSucceeds(setDoc(doc(db, "emergencyIntakeRequests", "intake-customer-1"), request));
});

test("Emergency intake rejects forged identity, invalid GPS accuracy, stale GPS, and extra dispatch fields", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  const base = {
    customerId: "customer-1", category: "Grocery", items: "Rice 2 kg",
    phone: "+8801712345678", notes: "", gpsLat: 23.75, gpsLng: 90.41,
    gpsAccuracyM: 20, gpsCapturedAt: new Date(),
    locationVerification: "client_gps_unverified", status: "received_unverified",
    createdAt: serverTimestamp()
  };
  await assertFails(setDoc(doc(db, "emergencyIntakeRequests", "forged-owner"), { ...base, customerId: "other-user" }));
  await assertFails(setDoc(doc(db, "emergencyIntakeRequests", "bad-accuracy"), { ...base, gpsAccuracyM: -1 }));
  await assertSucceeds(setDoc(doc(db, "emergencyIntakeRequests", "high-accuracy-radius"), { ...base, gpsAccuracyM: 5000 }));
  await assertFails(setDoc(doc(db, "emergencyIntakeRequests", "bad-stale"), { ...base, gpsCapturedAt: new Date(Date.now() - 180000) }));
  await assertFails(setDoc(doc(db, "emergencyIntakeRequests", "client-dispatch"), { ...base, assignedRiderId: "rider-1" }));
});

test("Emergency intake is private to its customer; all other browser clients are denied", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  await assertSucceeds(setDoc(doc(db, "emergencyIntakeRequests", "private-intake"), {
    customerId: "customer-1", category: "Emergency Essentials",
    items: "Torch", phone: "+8801712345678", notes: "",
    gpsLat: 23.75, gpsLng: 90.41, gpsAccuracyM: 20,
    gpsCapturedAt: new Date(), locationVerification: "client_gps_unverified",
    status: "received_unverified", createdAt: serverTimestamp()
  }));
  const other = env.authenticatedContext("another-customer").firestore();
  const rider = env.authenticatedContext("parcel-rider-1").firestore();
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertFails(getDoc(doc(other, "emergencyIntakeRequests", "private-intake")));
  await assertFails(getDoc(doc(rider, "emergencyIntakeRequests", "private-intake")));
  await assertFails(getDoc(doc(superDb, "emergencyIntakeRequests", "private-intake")));
  await assertFails(updateDoc(doc(db, "emergencyIntakeRequests", "private-intake"), { status: "assigned" }));
});


test("Personal device location shares and audit records are unreadable by every browser client", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const adminDb = context.firestore();
    await setDoc(doc(adminDb, "deviceLocationShares", "location-owner"), {
      enabled: true, purpose: "active_service_safety",
      latitude: 23.75, longitude: 90.41
    });
    await setDoc(doc(adminDb, "deviceLocationAudit", "consent-audit"), {
      actorUid: "location-owner", action: "consent_enabled"
    });
  });

  const ownerDb = env.authenticatedContext("location-owner").firestore();
  const ordinaryDb = env.authenticatedContext("ordinary-user").firestore();
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();

  await assertFails(getDoc(doc(ownerDb, "deviceLocationShares", "location-owner")));
  await assertFails(getDoc(doc(ordinaryDb, "deviceLocationAudit", "consent-audit")));
  await assertFails(getDoc(doc(superDb, "deviceLocationShares", "location-owner")));
  await assertFails(getDoc(doc(superDb, "deviceLocationAudit", "consent-audit")));

  for (const db of [ownerDb, ordinaryDb, superDb]) {
    await assertFails(setDoc(doc(db, "deviceLocationShares", "forged-share"), {
      enabled: true, purpose: "active_service_safety",
      latitude: 23.75, longitude: 90.41
    }));
    await assertFails(setDoc(doc(db, "deviceLocationAudit", "forged-audit"), {
      actorUid: "forged", action: "read"
    }));
  }
});
