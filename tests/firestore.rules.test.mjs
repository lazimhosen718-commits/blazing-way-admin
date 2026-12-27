import { readFile } from "node:fs/promises";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, collection, getDocs, serverTimestamp, updateDoc } from "firebase/firestore";

const PROJECT_ID = "blazing-way-security-regression-test";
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
    for (const [uid, role, status = "active"] of admins) {
      await setDoc(doc(db, "adminAccounts", uid), { uid, role, status, ...(uid === "support-user" ? { supportSectorScope: { scopeType: "global_support_sectors", countryCodes: ["*"], serviceKeys: ["emergency_medicine", "emergency_grocery", "emergency_products"], serviceAreas: { "*": ["*"] } } } : {}) });
    }
    await setDoc(doc(db, "driverApplications", "driver-1"), { status: "approved", vehicleType: "bike" });
    await setDoc(doc(db, "foodCustomerProfiles", "food-customer-1"), { role: "food_customer" });
    await setDoc(doc(db, "merchantProfiles", "merchant-1"), { role: "merchant", status: "approved" });
    await setDoc(doc(db, "foodRiderProfiles", "food-rider-1"), { role: "food_rider", status: "approved" });
    await setDoc(doc(db, "foodOrders", "food-order-1"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(),
      countryCode: "BD", serviceKey: "food", serviceAreaId: "dhaka", currencyCode: "BDT",
      customerId: "customer-1", merchantId: "merchant-1", status: "pending"
    });
    await setDoc(doc(db, "foodOrders", "food-delivery-order-1"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(),
      countryCode: "BD", serviceKey: "food_delivery", serviceAreaId: "dhaka", currencyCode: "BDT",
      customerId: "customer-1", merchantId: "merchant-1", status: "pending"
    });
    await setDoc(doc(db, "merchantWallets", "merchant-1"), { balance: 100 });
    await setDoc(doc(db, "foodWalletTransactions", "fee-1"), { ownerId: "merchant-1", amount: 1 });
    await setDoc(doc(db, "parcelRiderProfiles", "parcel-rider-1"), { role: "parcel_rider", status: "approved" });
    await setDoc(doc(db, "parcelOrders", "parcel-order-1"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry", marketMetadataResolvedAt: new Date(),
      countryCode: "BD", serviceKey: "parcel", serviceAreaId: "dhaka", currencyCode: "BDT",
      customerId: "customer-1", assignedRiderId: null, status: "pending"
    });
    await setDoc(doc(db, "businessDeliveryOrders", "business-order-1"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry", countryCode: "BD",
      serviceKey: "business_delivery", serviceAreaId: "dhaka", customerId: "customer-1",
      assignedRiderId: null, status: "pending"
    });
    for (const serviceKey of ["emergency_medicine", "emergency_grocery", "emergency_products"]) {
      await setDoc(doc(db, "emergencyDeliveryOrders", serviceKey), {
        customerId: "customer-1", assignedRiderId: null, status: "pending",
        countryCode: "BD", serviceKey, serviceAreaId: "dhaka",
        marketMetadataVersion: 1, marketMetadataSource: "server_registry"
      });
    }
    await setDoc(doc(db, "customerInbox", "customer-1", "messages", "customer-message"), { senderUid: "customer-1", senderRole: "customer", body: "Help", read: false });
    await setDoc(doc(db, "platformSettings", "rideCommission"), { bike: 5, car: 5 });
    await setDoc(doc(db, "platformSettings", "rideOperations"), { gpsEnabled: true });
    await setDoc(doc(db, "platformOffers", "offer-1"), { active: true, title: "Offer" });
    await setDoc(doc(db, "adminAuditLogs", "log-1"), { actorUid: "super-admin" });
  });
  for (const [role, uid] of [
    ["ride", "ride-user"], ["food", "food-user"], ["food_rider", "food-rider-user"],
    ["parcel", "parcel-user"], ["support", "support-user"], ["system", "system-user"]
  ]) dbByRole[role] = env.authenticatedContext(uid).firestore();
});

after(async () => { if (env) await env.cleanup(); });

const path = (db, collectionName, id) => doc(db, collectionName, id);
const checks = [
  ["Ride Admin reads Ride application", "ride", "driverApplications", "driver-1", true],
  ["Ride Admin cannot read Food customer", "ride", "foodCustomerProfiles", "food-customer-1", false],
  ["Food Admin reads Food customer", "food", "foodCustomerProfiles", "food-customer-1", true],
  ["Food Admin cannot read Ride application", "food", "driverApplications", "driver-1", false],
  ["Food Rider Admin reads Food Rider profile", "food_rider", "foodRiderProfiles", "food-rider-1", true],
  ["Food Rider Admin reads Food Delivery order", "food_rider", "foodOrders", "food-delivery-order-1", true],
  ["Food Rider Admin cannot read Food order", "food_rider", "foodOrders", "food-order-1", false],
  ["Food Admin cannot read Food Delivery order", "food", "foodOrders", "food-delivery-order-1", false],
  ["Food Rider Admin cannot read Food wallet", "food_rider", "merchantWallets", "merchant-1", false],
  ["Food Admin reads Food wallet ledger", "food", "foodWalletTransactions", "fee-1", true],
  ["Parcel Admin reads Parcel order", "parcel", "parcelOrders", "parcel-order-1", true],
  ["Parcel Admin can read approved driver profile for Emergency assignment", "parcel", "driverApplications", "driver-1", true],
  ["Support Admin cannot read Customer Inbox message", "support", "customerInbox/customer-1/messages", "customer-message", false],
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

test("Support Admin can read only the assigned Emergency Delivery service subtypes", async () => {
  for (const serviceKey of ["emergency_medicine", "emergency_grocery", "emergency_products"]) {
    await assertSucceeds(getDoc(doc(dbByRole.support, "emergencyDeliveryOrders", serviceKey)));
  }
  await assertFails(getDoc(doc(dbByRole.support, "parcelOrders", "parcel-order-1")));
});

test("Service Admin cannot create or change another Admin account", async () => {
  await assertFails(setDoc(doc(dbByRole.ride, "adminAccounts", "new-admin"), { role: "food", status: "active" }));
});
test("Service Admin cannot read private Ride commission settings", async () => {
  await assertFails(getDoc(doc(dbByRole.ride, "platformSettings", "rideCommission")));
});
test("Service Admin cannot publish offers", async () => {
  await assertFails(setDoc(doc(dbByRole.support, "platformOffers", "new-offer"), { active: true }));
});
test("Only Super Admin can read all Admin accounts", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertSucceeds(getDocs(collection(superDb, "adminAccounts")));
  await assertFails(getDocs(collection(dbByRole.ride, "adminAccounts")));
});
test("Only Super Admin can read Admin audit logs", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertSucceeds(getDoc(doc(superDb, "adminAuditLogs", "log-1")));
  await assertFails(getDoc(doc(dbByRole.support, "adminAuditLogs", "log-1")));
});
test("Super Admin can read cross-division operational collections", async () => {
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertSucceeds(getDoc(doc(superDb, "driverApplications", "driver-1")));
  await assertSucceeds(getDoc(doc(superDb, "foodCustomerProfiles", "food-customer-1")));
  await assertSucceeds(getDoc(doc(superDb, "parcelOrders", "parcel-order-1")));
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

test("Support Admin cannot send a Customer Inbox reply", async () => {
  await assertFails(setDoc(doc(dbByRole.support, "customerInbox", "customer-1", "messages", "support-reply"), {
    senderUid: "support-user", senderRole: "admin", body: "Support reply", read: false, createdAt: serverTimestamp()
  }));
});

test("Unassigned Parcel Rider cannot read a pending Parcel order", async () => {
  const db = env.authenticatedContext("parcel-rider-1").firestore();
  await assertFails(getDoc(doc(db, "parcelOrders", "parcel-order-1")));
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

test("Customer cannot create Ride bookings directly; trusted callable is required", async () => {
  const db = env.authenticatedContext("gps-customer").firestore();
  await assertFails(setDoc(doc(db, "rideBookings", "ride-without-gps"), {
    passengerId: "gps-customer", pickup: "Dhaka", destination: "Airport",
    vehicleType: "bike", distanceKm: 10, estimatedFare: 150,
    status: "pending", createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(db, "rideBookings", "ride-with-gps"), {
    passengerId: "gps-customer", pickup: "Dhaka", destination: "Airport",
    vehicleType: "bike", distanceKm: 10, estimatedFare: 150,
    pickupLat: 23.7806, pickupLng: 90.4070,
    status: "pending", createdAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(db, "rideBookings", "ride-forged-market"), {
    passengerId: "gps-customer", pickup: "Dhaka", destination: "Airport",
    vehicleType: "bike", distanceKm: 10, estimatedFare: 150,
    pickupLat: 23.7806, pickupLng: 90.4070,
    countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka",
    marketMetadataVersion: 1, marketMetadataSource: "server_registry",
    status: "pending", createdAt: serverTimestamp()
  }));
});

test("Customer Parcel and Business Delivery creation require valid pickup GPS", async () => {
  const db = env.authenticatedContext("gps-customer").firestore();
  const parcelBase = {
    customerId: "gps-customer", customerName: "GPS Customer", customerPhone: "01712345678",
    pickupAddress: "Dhaka pickup", deliveryAddress: "Airport drop",
    receiverName: "Receiver", receiverPhone: "01812345678", parcelDescription: "Documents",
    status: "pending", assignedRiderId: null, createdAt: serverTimestamp()
  };
  await assertFails(setDoc(doc(db, "parcelOrders", "parcel-no-gps"), parcelBase));
  await assertFails(setDoc(doc(db, "parcelOrders", "parcel-with-gps"), {
    ...parcelBase, pickupLat: 23.7806, pickupLng: 90.4070
  }));

  const businessBase = {
    customerId: "gps-customer", businessName: "Example Shop", contactName: "Owner",
    contactPhone: "01712345678", pickupAddress: "Dhaka pickup",
    deliveryAddress: "Airport drop", productDescription: "Business goods",
    status: "pending", assignedRiderId: null, createdAt: serverTimestamp()
  };
  await assertFails(setDoc(doc(db, "businessDeliveryOrders", "business-no-gps"), businessBase));
  await assertFails(setDoc(doc(db, "businessDeliveryOrders", "business-with-gps"), {
    ...businessBase, pickupLat: 23.7806, pickupLng: 90.4070
  }));
});



// Emergency Delivery: verify the Spark-compatible direct Firestore create path.
test("Emergency customer direct Firestore create is denied; Callable Function is required", async () => {
  const uid = "emergency-customer";
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "passengerProfiles", uid), {
      role: "passenger", fullName: "Test Customer"
    });
  });
  const db = env.authenticatedContext(uid).firestore();
  await assertFails(setDoc(doc(db, "emergencyDeliveryOrders", "emergency-valid"), {
    customerId: uid,
    customerName: "Test Customer",
    customerPhone: "01712345678",
    serviceType: "Medicine",
    items: "Paracetamol 1 pack",
    deliveryAddress: "House 1, Road 2, Dhaka",
    pickupLat: 23.8103,
    pickupLng: 90.4125,
    notes: "",
    status: "pending",
    assignedRiderId: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
});

test("Emergency order creation is denied when the passenger profile is missing", async () => {
  const uid = "emergency-no-profile";
  const db = env.authenticatedContext(uid).firestore();
  await assertFails(setDoc(doc(db, "emergencyDeliveryOrders", "emergency-no-profile"), {
    customerId: uid,
    customerName: "Test Customer",
    customerPhone: "01712345678",
    serviceType: "Medicine",
    items: "Paracetamol 1 pack",
    deliveryAddress: "House 1, Road 2, Dhaka",
    pickupLat: 23.8103,
    pickupLng: 90.4125,
    notes: "",
    status: "pending",
    assignedRiderId: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
});


// Emergency Delivery assignment is intentionally admin-controlled on Firebase Spark.
test("Parcel Admin can assign an Emergency order only to an approved Parcel Rider", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "emergencyDeliveryOrders", "emergency-to-assign"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry",
      countryCode: "BD", serviceKey: "emergency_medicine", serviceAreaId: "dhaka-north",
      customerId: "emergency-customer", customerName: "Test Customer",
      customerPhone: "01712345678", serviceType: "Medicine",
      items: "Medicine", deliveryAddress: "Dhaka", pickupLat: 23.8, pickupLng: 90.4,
      notes: "", status: "pending", assignedRiderId: null,
      createdAt: new Date(), updatedAt: new Date()
    });
    await setDoc(doc(db, "parcelRiderProfiles", "approved-emergency-rider"), {
      role: "parcel_rider", status: "approved"
    });
  });
  const adminDb = dbByRole.parcel;
  await assertSucceeds(updateDoc(doc(adminDb, "emergencyDeliveryOrders", "emergency-to-assign"), {
    status: "assigned",
    assignedRiderId: "approved-emergency-rider",
    assignedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
});

test("Emergency order is visible only to its customer, admin, or assigned approved Parcel Rider", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "emergencyDeliveryOrders", "emergency-assigned-read"), {
      customerId: "emergency-customer", customerName: "Test Customer",
      customerPhone: "01712345678", serviceType: "Medicine",
      items: "Medicine", deliveryAddress: "Dhaka", pickupLat: 23.8, pickupLng: 90.4,
      notes: "", status: "assigned", assignedRiderId: "approved-emergency-rider",
      createdAt: new Date(), updatedAt: new Date()
    });
    await setDoc(doc(db, "parcelRiderProfiles", "approved-emergency-rider"), {
      role: "parcel_rider", status: "approved"
    });
  });
  const assigned = env.authenticatedContext("approved-emergency-rider").firestore();
  const other = env.authenticatedContext("another-approved-rider").firestore();
  const customer = env.authenticatedContext("emergency-customer").firestore();
  await assertSucceeds(getDoc(doc(assigned, "emergencyDeliveryOrders", "emergency-assigned-read")));
  await assertSucceeds(getDoc(doc(customer, "emergencyDeliveryOrders", "emergency-assigned-read")));
  await assertFails(getDoc(doc(other, "emergencyDeliveryOrders", "emergency-assigned-read")));
});



test("Emergency assignment accepts an approved Bike/Car driver profile", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "emergencyDeliveryOrders", "emergency-bike-assignment"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry",
      countryCode: "BD", serviceKey: "emergency_medicine", serviceAreaId: "dhaka-north",
      customerId: "emergency-customer", customerName: "Test Customer",
      customerPhone: "01712345678", serviceType: "Medicine",
      items: "Medicine", deliveryAddress: "Dhaka", pickupLat: 23.8, pickupLng: 90.4,
      notes: "", status: "pending", assignedRiderId: null,
      createdAt: new Date(), updatedAt: new Date()
    });
    await setDoc(doc(db, "driverApplications", "approved-bike-emergency"), {
      vehicleType: "bike", status: "approved"
    });
  });
  await assertSucceeds(updateDoc(doc(dbByRole.parcel, "emergencyDeliveryOrders", "emergency-bike-assignment"), {
    status: "assigned", assignedRiderId: "approved-bike-emergency",
    assignedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("Emergency assignment accepts an approved Food Rider profile", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "emergencyDeliveryOrders", "emergency-food-assignment"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry",
      countryCode: "BD", serviceKey: "emergency_grocery", serviceAreaId: "dhaka-north",
      customerId: "emergency-customer", customerName: "Test Customer",
      customerPhone: "01712345678", serviceType: "Grocery",
      items: "Rice", deliveryAddress: "Dhaka", pickupLat: 23.8, pickupLng: 90.4,
      notes: "", status: "pending", assignedRiderId: null,
      createdAt: new Date(), updatedAt: new Date()
    });
    await setDoc(doc(db, "foodRiderProfiles", "approved-food-emergency"), {
      role: "food_rider", status: "approved"
    });
  });
  await assertSucceeds(updateDoc(doc(dbByRole.parcel, "emergencyDeliveryOrders", "emergency-food-assignment"), {
    status: "assigned", assignedRiderId: "approved-food-emergency",
    assignedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("Emergency assignment rejects an unapproved Parcel Rider", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "emergencyDeliveryOrders", "emergency-unapproved-target"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry",
      countryCode: "BD", serviceKey: "emergency_medicine", serviceAreaId: "dhaka-north",
      customerId: "emergency-customer", customerName: "Test Customer",
      customerPhone: "01712345678", serviceType: "Medicine",
      items: "Medicine", deliveryAddress: "Dhaka", pickupLat: 23.8, pickupLng: 90.4,
      notes: "", status: "pending", assignedRiderId: null,
      createdAt: new Date(), updatedAt: new Date()
    });
    await setDoc(doc(context.firestore(), "parcelRiderProfiles", "pending-parcel-rider"), {
      role: "parcel_rider", status: "pending"
    });
  });
  await assertFails(updateDoc(doc(dbByRole.parcel, "emergencyDeliveryOrders", "emergency-unapproved-target"), {
    status: "assigned",
    assignedRiderId: "pending-parcel-rider",
    assignedAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
});

test("Emergency assignment cannot modify customer order details", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "emergencyDeliveryOrders", "emergency-immutable-details"), {
      marketMetadataVersion: 1, marketMetadataSource: "server_registry",
      countryCode: "BD", serviceKey: "emergency_medicine", serviceAreaId: "dhaka-north",
      customerId: "emergency-customer", customerName: "Test Customer",
      customerPhone: "01712345678", serviceType: "Medicine",
      items: "Medicine", deliveryAddress: "Original address", pickupLat: 23.8, pickupLng: 90.4,
      notes: "", status: "pending", assignedRiderId: null,
      createdAt: new Date(), updatedAt: new Date()
    });
    await setDoc(doc(context.firestore(), "parcelRiderProfiles", "approved-immutable-rider"), {
      role: "parcel_rider", status: "approved"
    });
  });
  await assertFails(updateDoc(doc(dbByRole.parcel, "emergencyDeliveryOrders", "emergency-immutable-details"), {
    status: "assigned",
    assignedRiderId: "approved-immutable-rider",
    assignedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    deliveryAddress: "Tampered address"
  }));
});

test("Emergency Rider cannot self-assign an unassigned order", async () => {
  const riderDb = env.authenticatedContext("parcel-rider-1").firestore();
  await assertFails(setDoc(doc(riderDb, "emergencyDeliveryOrders", "emergency-self-assign"), {
    customerId: "emergency-customer", customerName: "Test Customer",
    customerPhone: "01712345678", serviceType: "Medicine",
    items: "Medicine", deliveryAddress: "Dhaka", pickupLat: 23.8, pickupLng: 90.4,
    notes: "", status: "assigned", assignedRiderId: "parcel-rider-1",
    createdAt: new Date(), assignedAt: new Date(), updatedAt: new Date()
  }));
});


test("Assigned approved Emergency Rider can accept an assigned order", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "emergencyDeliveryOrders", "emergency-rider-accept"), {
      customerId: "emergency-customer", customerName: "Test Customer",
      customerPhone: "01712345678", serviceType: "Medicine",
      items: "Medicine", deliveryAddress: "Dhaka", pickupLat: 23.8, pickupLng: 90.4,
      notes: "", status: "assigned", assignedRiderId: "approved-accept-rider",
      createdAt: new Date(), assignedAt: new Date(), updatedAt: new Date()
    });
    await setDoc(doc(db, "parcelRiderProfiles", "approved-accept-rider"), {
      role: "parcel_rider", status: "approved"
    });
  });
  const riderDb = env.authenticatedContext("approved-accept-rider").firestore();
  await assertSucceeds(updateDoc(doc(riderDb, "emergencyDeliveryOrders", "emergency-rider-accept"), {
    status: "accepted", updatedAt: serverTimestamp()
  }));
});

test("Assigned Emergency Rider cannot change customer details while accepting", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "emergencyDeliveryOrders", "emergency-rider-tamper"), {
      customerId: "emergency-customer", customerName: "Test Customer",
      customerPhone: "01712345678", serviceType: "Medicine",
      items: "Medicine", deliveryAddress: "Original address", pickupLat: 23.8, pickupLng: 90.4,
      notes: "", status: "assigned", assignedRiderId: "approved-tamper-rider",
      createdAt: new Date(), assignedAt: new Date(), updatedAt: new Date()
    });
    await setDoc(doc(db, "parcelRiderProfiles", "approved-tamper-rider"), {
      role: "parcel_rider", status: "approved"
    });
  });
  const riderDb = env.authenticatedContext("approved-tamper-rider").firestore();
  await assertFails(updateDoc(doc(riderDb, "emergencyDeliveryOrders", "emergency-rider-tamper"), {
    status: "accepted", updatedAt: serverTimestamp(), deliveryAddress: "Changed address"
  }));
});


test("Customer cannot create Ride SOS directly; trusted callable with verified phone is required", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "rideBookings", "sos-active-ride"), {
      passengerId: "sos-customer", driverId: "driver-1", status: "accepted"
    });
  });
  const customerDb = env.authenticatedContext("sos-customer").firestore();
  await assertFails(setDoc(doc(customerDb, "rideSosAlerts", "sos-active-ride"), {
    rideId: "sos-active-ride", customerId: "sos-customer", assignedRiderId: "driver-1",
    customerPhone: "01712345678", pickupLat: 23.8, pickupLng: 90.4, accuracy: 10,
    message: "Customer জরুরি সাহায্য চেয়েছেন।", status: "open", createdAt: serverTimestamp()
  }));
});

test("Customer SOS rejects an unapproved assigned ride driver", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "rideBookings", "sos-unapproved-ride"), {
      passengerId: "sos-customer", driverId: "pending-driver", status: "accepted"
    });
    await setDoc(doc(context.firestore(), "driverApplications", "pending-driver"), {
      status: "pending", vehicleType: "bike"
    });
  });
  const customerDb = env.authenticatedContext("sos-customer").firestore();
  await assertFails(setDoc(doc(customerDb, "rideSosAlerts", "sos-unapproved-ride"), {
    rideId: "sos-unapproved-ride", customerId: "sos-customer", assignedRiderId: "pending-driver",
    customerPhone: "01712345678", pickupLat: 23.8, pickupLng: 90.4, accuracy: 10,
    message: "Customer জরুরি সাহায্য চেয়েছেন।", status: "open", createdAt: serverTimestamp()
  }));
});

test("Customer SOS rejects invalid GPS coordinates", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "rideBookings", "sos-invalid-gps"), {
      passengerId: "sos-customer", driverId: "driver-1", status: "accepted"
    });
  });
  const customerDb = env.authenticatedContext("sos-customer").firestore();
  await assertFails(setDoc(doc(customerDb, "rideSosAlerts", "sos-invalid-gps"), {
    rideId: "sos-invalid-gps", customerId: "sos-customer", assignedRiderId: "driver-1",
    customerPhone: "01712345678", pickupLat: 123, pickupLng: 90.4, accuracy: 10,
    message: "Customer জরুরি সাহায্য চেয়েছেন।", status: "open", createdAt: serverTimestamp()
  }));
});

test("Only the assigned approved driver can read a customer's SOS alert", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "rideSosAlerts", "sos-private"), {
      rideId: "ride-private", customerId: "sos-customer", assignedRiderId: "driver-1",
      customerPhone: "01712345678", pickupLat: 23.8, pickupLng: 90.4, accuracy: 10,
      message: "Customer জরুরি সাহায্য চেয়েছেন।", status: "open", createdAt: new Date()
    });
  });
  const assignedDriverDb = env.authenticatedContext("driver-1").firestore();
  const otherDriverDb = env.authenticatedContext("other-driver").firestore();
  await assertSucceeds(getDoc(doc(assignedDriverDb, "rideSosAlerts", "sos-private")));
  await assertFails(getDoc(doc(otherDriverDb, "rideSosAlerts", "sos-private")));
});

test("Customer cannot send SOS for another customer's ride", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "rideBookings", "sos-other-ride"), {
      passengerId: "real-owner", driverId: "driver-1", status: "accepted"
    });
  });
  const attackerDb = env.authenticatedContext("not-owner").firestore();
  await assertFails(setDoc(doc(attackerDb, "rideSosAlerts", "sos-other-ride"), {
    rideId: "sos-other-ride", customerId: "not-owner", assignedRiderId: "driver-1",
    customerPhone: "01712345678", pickupLat: 23.8, pickupLng: 90.4, accuracy: 10,
    message: "Customer জরুরি সাহায্য চেয়েছেন।", status: "open", createdAt: serverTimestamp()
  }));
});


test("Public SOS history is private from Super Admin; customer can only cancel own request", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "publicSosRequests", "public-sos-own"), {
      customerId: "public-sos-customer", customerPhone: "01712345678",
      pickupLat: 23.8, pickupLng: 90.4, accuracy: 10,
      status: "open", countryCode: "BD", serviceKey: "customer_support",
      serviceAreaId: "dhaka", marketMetadataVersion: 1,
      marketMetadataSource: "server_registry",
      createdAt: new Date(), updatedAt: new Date()
    });
    await setDoc(doc(db, "publicSosRequests", "public-sos-other"), {
      customerId: "another-customer", customerPhone: "01812345678",
      pickupLat: 23.9, pickupLng: 90.5, accuracy: 10,
      status: "open", countryCode: "BD", serviceKey: "customer_support",
      serviceAreaId: "dhaka", marketMetadataVersion: 1,
      marketMetadataSource: "server_registry",
      createdAt: new Date(), updatedAt: new Date()
    });
  });
  const ownerDb = env.authenticatedContext("public-sos-customer").firestore();
  const otherDb = env.authenticatedContext("another-user").firestore();
  const ownRef = doc(ownerDb, "publicSosRequests", "public-sos-own");
  await assertSucceeds(getDoc(ownRef));
  await assertFails(getDoc(doc(otherDb, "publicSosRequests", "public-sos-own")));
  await assertFails(updateDoc(ownRef, {
    status: "resolved", resolvedBy: "public-sos-customer",
    resolvedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
  await assertSucceeds(updateDoc(ownRef, {
    status: "cancelled", cancelledAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(ownerDb, "publicSosRequests", "public-sos-own"), {
    customerId: "public-sos-customer", status: "open"
  }));
  await assertFails(import("firebase/firestore").then(({ deleteDoc }) =>
    deleteDoc(doc(ownerDb, "publicSosRequests", "public-sos-own"))));
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertFails(getDoc(doc(superDb, "publicSosRequests", "public-sos-other")));
});

test("Customer cannot create Public SOS or forge server market metadata", async () => {
  const customerDb = env.authenticatedContext("public-sos-customer").firestore();
  await assertFails(setDoc(doc(customerDb, "publicSosRequests", "forged-public-sos"), {
    customerId: "public-sos-customer",
    customerPhone: "01712345678",
    pickupLat: 23.8,
    pickupLng: 90.4,
    accuracy: 10,
    message: "Customer BLAZING-WAY Public SOS সহায়তা চেয়েছেন।",
    status: "open",
    countryCode: "BD",
    serviceKey: "customer_support",
    serviceAreaId: "dhaka",
    marketMetadataVersion: 1,
    marketMetadataSource: "server_registry",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  }));
});


test("Global Account Control hold and suspend revoke existing Firestore sessions; active restores access", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    for (const [uid, status] of [
      ["gac-held-user", "hold"],
      ["gac-suspended-user", "suspended"],
      ["gac-active-user", "active"],
      ["gac-super-admin", "suspended"]
    ]) {
      await setDoc(doc(db, "accountControlStates", uid), { uid, status, disabled: status !== "active" });
      await setDoc(doc(db, "adminAccounts", uid), { uid, role: "support", status: "active" });
    }
    await setDoc(doc(db, "adminAccounts", "gac-legacy-user"), {
      uid: "gac-legacy-user", role: "support", status: "active"
    });
  });

  const held = env.authenticatedContext("gac-held-user").firestore();
  const suspended = env.authenticatedContext("gac-suspended-user").firestore();
  const active = env.authenticatedContext("gac-active-user").firestore();
  const legacy = env.authenticatedContext("gac-legacy-user").firestore();
  const superAdmin = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();

  await assertFails(getDoc(doc(held, "adminAccounts", "gac-held-user")));
  await assertFails(getDoc(doc(suspended, "adminAccounts", "gac-suspended-user")));
  await assertSucceeds(getDoc(doc(active, "adminAccounts", "gac-active-user")));
  await assertSucceeds(getDoc(doc(legacy, "adminAccounts", "gac-legacy-user")));
  await assertSucceeds(getDoc(doc(superAdmin, "adminAccounts", "gac-held-user")));
});

test("Held user can read only own account status and cannot modify it", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "accountControlStates", "held-own-user"), {
      uid: "held-own-user", status: "hold", disabled: true
    });
    await setDoc(doc(context.firestore(), "accountControlStates", "other-user"), {
      uid: "other-user", status: "active", disabled: false
    });
  });
  const heldDb = env.authenticatedContext("held-own-user").firestore();
  await assertSucceeds(getDoc(doc(heldDb, "accountControlStates", "held-own-user")));
  await assertFails(getDoc(doc(heldDb, "accountControlStates", "other-user")));
  await assertFails(setDoc(doc(heldDb, "accountControlStates", "held-own-user"), {
    uid: "held-own-user", status: "active", disabled: false
  }));
});
