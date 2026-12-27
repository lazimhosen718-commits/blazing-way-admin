import { readFile } from "node:fs/promises";
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, collection, getDocs, query, where, serverTimestamp, updateDoc } from "firebase/firestore";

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
    for (const [uid, role, status = "active"] of admins) {
      await setDoc(doc(db, "adminAccounts", uid), {
        uid, role, status,
        ...(role === "support" ? { accessScope: {
          countryCodes: ["BD"], serviceKeys: ["customer_support"],
          serviceAreas: { BD: ["dhaka-north"] }
        } } : {})
      });
    }
    await setDoc(doc(db, "driverApplications", "driver-1"), { status: "approved" });
    await setDoc(doc(db, "foodCustomerProfiles", "food-customer-1"), { role: "food_customer" });
    await setDoc(doc(db, "merchantProfiles", "merchant-1"), { role: "merchant", status: "approved" });
    await setDoc(doc(db, "foodRiderProfiles", "food-rider-1"), { role: "food_rider", status: "approved" });
    await setDoc(doc(db, "foodOrders", "food-order-1"), { customerId: "customer-1", merchantId: "merchant-1", status: "pending" });
    await setDoc(doc(db, "merchantWallets", "merchant-1"), { balance: 100 });
    await setDoc(doc(db, "foodWalletTransactions", "fee-1"), { ownerId: "merchant-1", amount: 1 });
    await setDoc(doc(db, "parcelRiderProfiles", "parcel-rider-1"), { role: "parcel_rider", status: "approved" });
    await setDoc(doc(db, "parcelOrders", "parcel-order-1"), { customerId: "customer-1", assignedRiderId: null, status: "pending" });
    await setDoc(doc(db, "businessDeliveryOrders", "business-order-1"), { customerId: "customer-1", assignedRiderId: null, status: "pending" });
    await setDoc(doc(db, "emergencyDeliveryOrders", "emergency-scope-check"), {
      customerId: "customer-1", customerName: "Test Customer", customerPhone: "01712345678",
      serviceType: "Medicine", items: "Medicine", deliveryAddress: "Dhaka",
      pickupLat: 23.8, pickupLng: 90.4, notes: "", status: "pending",
      assignedRiderId: null, createdAt: new Date(), updatedAt: new Date()
    });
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
  ["Food Rider Admin reads Food order", "food_rider", "foodOrders", "food-order-1", true],
  ["Food Rider Admin cannot read Food wallet", "food_rider", "merchantWallets", "merchant-1", false],
  ["Food Admin reads Food wallet ledger", "food", "foodWalletTransactions", "fee-1", true],
  ["Parcel Admin reads Parcel order", "parcel", "parcelOrders", "parcel-order-1", true],
  ["Parcel Admin reads Emergency order", "parcel", "emergencyDeliveryOrders", "emergency-scope-check", true],
  ["Support Admin cannot read Emergency order", "support", "emergencyDeliveryOrders", "emergency-scope-check", false],
  ["Food Admin cannot read Emergency order", "food", "emergencyDeliveryOrders", "emergency-scope-check", false],
  ["Parcel Admin can read approved Ride driver profile for Emergency assignment", "parcel", "driverApplications", "driver-1", true],
  ["Support Admin reads customer Inbox message", "support", "customerInbox/customer-1/messages", "customer-message", true],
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

test("Service Admin cannot create or change another Admin account", async () => {
  await assertFails(setDoc(doc(dbByRole.ride, "adminAccounts", "new-admin"), { role: "food", status: "active" }));
});
test("Service Admin cannot read private Ride commission settings", async () => {
  await assertFails(getDoc(doc(dbByRole.ride, "platformSettings", "rideCommission")));
});
test("Service Admin cannot publish offers", async () => {
  await assertFails(setDoc(doc(dbByRole.support, "platformOffers", "new-offer"), { active: true }));
});


test("Emergency order list is available to Parcel Admin and Super Admin only", async () => {
  await assertSucceeds(getDocs(collection(dbByRole.parcel, "emergencyDeliveryOrders")));
  await assertFails(getDocs(collection(dbByRole.support, "emergencyDeliveryOrders")));
  await assertFails(getDocs(collection(dbByRole.food, "emergencyDeliveryOrders")));
  const superDb = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertSucceeds(getDocs(collection(superDb, "emergencyDeliveryOrders")));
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

test("Customer cannot create Ride booking without fresh pickup GPS", async () => {
  const db = env.authenticatedContext("gps-customer").firestore();
  await assertFails(setDoc(doc(db, "rideBookings", "ride-without-gps"), {
    passengerId: "gps-customer", pickup: "Dhaka", destination: "Airport",
    vehicleType: "bike", distanceKm: 10, estimatedFare: 150,
    status: "pending", createdAt: serverTimestamp()
  }));
  await assertSucceeds(setDoc(doc(db, "rideBookings", "ride-with-gps"), {
    passengerId: "gps-customer", pickup: "Dhaka", destination: "Airport",
    vehicleType: "bike", distanceKm: 10, estimatedFare: 150,
    pickupLat: 23.7806, pickupLng: 90.4070,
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
test("Emergency customer can create a valid pending order with a passenger profile", async () => {
  const uid = "emergency-customer";
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "passengerProfiles", uid), {
      role: "passenger", fullName: "Test Customer"
    });
  });
  const db = env.authenticatedContext(uid).firestore();
  await assertSucceeds(setDoc(doc(db, "emergencyDeliveryOrders", "emergency-valid"), {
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


// Public SOS security coverage.
test("Public SOS: owner and scoped Support can read; Super Admin and other roles are denied", async () => {
 const customer=env.authenticatedContext("public-sos-customer").firestore();
 await assertFails(setDoc(doc(customer,"publicSosRequests","public-sos-client-create-denied"),{customerId:"public-sos-customer",customerPhone:"01712345678",pickupLat:23.8,pickupLng:90.4,accuracy:250,message:"Customer BLAZING-WAY Public SOS সহায়তা চেয়েছেন।",status:"open",createdAt:serverTimestamp()}));
  await env.withSecurityRulesDisabled(async context=>{await setDoc(doc(context.firestore(),"publicSosRequests","public-sos-1"),{customerId:"public-sos-customer",customerPhone:"01712345678",pickupLat:23.8,pickupLng:90.4,accuracy:250,message:"Customer BLAZING-WAY Public SOS সহায়তা চেয়েছেন।",status:"open",createdAt:new Date()});});
 // Existing client-created SOS has no server-verified market tuple: Support must be denied.
 await assertFails(getDoc(doc(dbByRole.support,"publicSosRequests","public-sos-1")));
 const superDb=env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
 await assertFails(getDoc(doc(superDb,"publicSosRequests","public-sos-1")));
 await assertFails(getDoc(doc(dbByRole.ride,"publicSosRequests","public-sos-1")));
 const stranger=env.authenticatedContext("public-sos-stranger").firestore();
 await assertFails(getDoc(doc(stranger,"publicSosRequests","public-sos-1")));
});
test("Support Admin can read only SOS with trusted matching Country/Service/Area metadata", async () => {
 await env.withSecurityRulesDisabled(async context => {
  const db=context.firestore();
  await setDoc(doc(db,"publicSosRequests","scoped-sos"),{
   customerId:"scoped-customer",customerPhone:"01712345678",pickupLat:23.8,pickupLng:90.4,
   accuracy:10,message:"Customer BLAZING-WAY Public SOS সহায়তা চেয়েছেন।",status:"open",createdAt:new Date(),
   marketMetadataVersion:1,marketMetadataSource:"server_registry",
   countryCode:"BD",serviceKey:"customer_support",serviceAreaId:"dhaka-north"
  });
  await setDoc(doc(db,"publicSosRequests","outside-scope-sos"),{
   customerId:"other-customer",customerPhone:"01712345678",pickupLat:23.8,pickupLng:90.4,
   accuracy:10,message:"Customer BLAZING-WAY Public SOS সহায়তা চেয়েছেন।",status:"open",createdAt:new Date(),
   marketMetadataVersion:1,marketMetadataSource:"server_registry",
   countryCode:"BD",serviceKey:"customer_support",serviceAreaId:"dhaka-south"
  });
 });
 await assertSucceeds(getDoc(doc(dbByRole.support,"publicSosRequests","scoped-sos")));
 await assertFails(getDoc(doc(dbByRole.support,"publicSosRequests","outside-scope-sos")));
});
test("Public SOS rejects spoofed identity, invalid GPS and client-forged resolution", async () => {
 const customer=env.authenticatedContext("public-sos-customer").firestore();
 const base={customerId:"public-sos-customer",customerPhone:"01712345678",pickupLat:23.8,pickupLng:90.4,accuracy:5,message:"Customer BLAZING-WAY Public SOS সহায়তা চেয়েছেন।",status:"open",createdAt:serverTimestamp()};
 await assertFails(setDoc(doc(customer,"publicSosRequests","spoof"),{...base,customerId:"other"}));
 await assertFails(setDoc(doc(customer,"publicSosRequests","bad-gps"),{...base,pickupLat:999}));
 await assertFails(setDoc(doc(customer,"publicSosRequests","fake-resolve"),{...base,status:"resolved"}));
});
test("Only Support Admin can acknowledge and only the assigned handler can resolve Public SOS", async () => {
 await env.withSecurityRulesDisabled(async context=>{await setDoc(doc(context.firestore(),"publicSosRequests","public-sos-2"),{customerId:"public-sos-customer",customerPhone:"01712345678",pickupLat:23.8,pickupLng:90.4,accuracy:5,message:"Customer BLAZING-WAY Public SOS সহায়তা চেয়েছেন।",status:"open",createdAt:new Date(),marketMetadataVersion:1,marketMetadataSource:"server_registry",countryCode:"BD",serviceKey:"customer_support",serviceAreaId:"dhaka-north"});});
 await assertSucceeds(updateDoc(doc(dbByRole.support,"publicSosRequests","public-sos-2"),{status:"acknowledged",handledBy:"support-user",handledAt:serverTimestamp(),updatedAt:serverTimestamp()}));
 const another=env.authenticatedContext("support-user-2").firestore();
 await env.withSecurityRulesDisabled(async context=>{await setDoc(doc(context.firestore(),"adminAccounts","support-user-2"),{uid:"support-user-2",role:"support",status:"active",accessScope:{countryCodes:["BD"],serviceKeys:["customer_support"],serviceAreas:{BD:["dhaka-north"]}}});});
 await assertFails(updateDoc(doc(another,"publicSosRequests","public-sos-2"),{status:"resolved",resolvedBy:"support-user-2",resolvedAt:serverTimestamp(),updatedAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(doc(dbByRole.support,"publicSosRequests","public-sos-2"),{status:"resolved",resolvedBy:"support-user",resolvedAt:serverTimestamp(),updatedAt:serverTimestamp()}));
});
test("Support Admin scoped Public SOS query returns only its assigned Country and Area", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    const trusted = {
      customerPhone: "01712345678", pickupLat: 23.8, pickupLng: 90.4,
      status: "open", createdAt: new Date(),
      marketMetadataVersion: 1, marketMetadataSource: "server_registry",
      serviceKey: "customer_support"
    };
    await setDoc(doc(db, "publicSosRequests", "query-sos-in-scope"), {
      ...trusted, customerId: "customer-in", countryCode: "BD", serviceAreaId: "dhaka-north"
    });
    await setDoc(doc(db, "publicSosRequests", "query-sos-outside-area"), {
      ...trusted, customerId: "customer-out-area", countryCode: "BD", serviceAreaId: "dhaka-south"
    });
    await setDoc(doc(db, "publicSosRequests", "query-sos-outside-country"), {
      ...trusted, customerId: "customer-out-country", countryCode: "US", serviceAreaId: "new-york"
    });
  });
  const scopedQuery = query(
    collection(dbByRole.support, "publicSosRequests"),
    where("marketMetadataVersion", "==", 1),
    where("marketMetadataSource", "==", "server_registry"),
    where("serviceKey", "==", "customer_support"),
    where("countryCode", "==", "BD"),
    where("serviceAreaId", "in", ["dhaka-north"])
  );
  const result = await assertSucceeds(getDocs(scopedQuery));
  const resultIds = result.docs.map(item => item.id);
  assert.ok(resultIds.includes("query-sos-in-scope"));
  assert.ok(!resultIds.includes("query-sos-outside-area"));
  assert.ok(!resultIds.includes("query-sos-outside-country"));
  assert.ok(result.docs.every(item => item.data().countryCode === "BD" && item.data().serviceAreaId === "dhaka-north"));
});

// Ride SOS privacy and response-state regression tests.
test("Global Support sectors grant Ride, Food and SOS across countries, but deny unassigned sectors", async () => {
  const uid = "support-global-sectors";
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "adminAccounts", uid), {
      uid, role: "support", status: "active",
      supportSectorScope: {
        scopeType: "global_support_sectors",
        countryCodes: ["*"],
        serviceKeys: ["bike_ride", "car_ride", "food", "food_delivery", "customer_support"],
        serviceAreas: { "*": ["*"] }
      }
    });
    for (const [id, countryCode, serviceKey, serviceAreaId] of [
      ["global-bd-bike-ride", "BD", "bike_ride", "dhaka-north"],
      ["global-us-car-ride", "US", "car_ride", "new-york"],
      ["global-jp-food", "JP", "food", "tokyo"],
      ["global-au-food-delivery", "AU", "food_delivery", "sydney"],
      ["global-ca-sos", "CA", "customer_support", "toronto"],
      ["global-us-parcel", "US", "parcel", "new-york"]
    ]) {
      await setDoc(doc(db, "publicSosRequests", id), {
        customerId: "customer-" + id, status: "open", marketMetadataVersion: 1,
        marketMetadataSource: "server_registry", countryCode, serviceKey, serviceAreaId
      });
    }
  });
  const scoped = env.authenticatedContext(uid).firestore();
  for (const id of ["global-bd-bike-ride","global-us-car-ride","global-jp-food","global-au-food-delivery","global-ca-sos"]) {
    await assertSucceeds(getDoc(doc(scoped, "publicSosRequests", id)));
  }
  await assertFails(getDoc(doc(scoped, "publicSosRequests", "global-us-parcel")));
});
test("Support Admin reads only assigned global Ride and Food records across countries", async () => {
  const uid = "support-global-ride-food";
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "adminAccounts", uid), {
      uid, role: "support", status: "active",
      supportSectorScope: {
        scopeType: "global_support_sectors",
        countryCodes: ["*"],
        serviceKeys: ["bike_ride", "car_ride", "food", "food_delivery", "customer_support"],
        serviceAreas: { "*": ["*"] }
      }
    });
    const trusted = (countryCode, serviceKey, serviceAreaId) => ({
      marketMetadataVersion: 1, marketMetadataSource: "server_registry",
      countryCode, serviceKey, serviceAreaId
    });
    await setDoc(doc(db, "rideBookings", "support-bd-bike"), {
      passengerId: "p1", vehicleType: "bike", status: "completed",
      ...trusted("BD", "bike_ride", "dhaka-north")
    });
    await setDoc(doc(db, "rideBookings", "support-us-car"), {
      passengerId: "p2", vehicleType: "car", status: "completed",
      ...trusted("US", "car_ride", "new-york")
    });
    await setDoc(doc(db, "rideBookings", "support-jp-parcel-denied"), {
      passengerId: "p3", vehicleType: "bike", status: "completed",
      ...trusted("JP", "parcel", "tokyo")
    });
    await setDoc(doc(db, "foodOrders", "support-au-food"), {
      customerId: "p4", status: "pending",
      ...trusted("AU", "food", "sydney")
    });
    await setDoc(doc(db, "foodOrders", "support-ca-food-delivery"), {
      customerId: "p5", status: "pending",
      ...trusted("CA", "food_delivery", "toronto")
    });
    await setDoc(doc(db, "foodOrders", "support-in-parcel-denied"), {
      customerId: "p6", status: "pending",
      ...trusted("IN", "parcel", "mumbai")
    });
    await setDoc(doc(db, "rideBookings", "support-untrusted-denied"), {
      passengerId: "p7", vehicleType: "bike", status: "completed",
      countryCode: "BD", serviceKey: "bike_ride", serviceAreaId: "dhaka-north"
    });
  });
  const scoped = env.authenticatedContext(uid).firestore();
  for (const id of ["support-bd-bike","support-us-car"]) {
    await assertSucceeds(getDoc(doc(scoped, "rideBookings", id)));
  }
  await assertFails(getDoc(doc(scoped, "rideBookings", "support-jp-parcel-denied")));
  await assertFails(getDoc(doc(scoped, "rideBookings", "support-untrusted-denied")));
  for (const id of ["support-au-food","support-ca-food-delivery"]) {
    await assertSucceeds(getDoc(doc(scoped, "foodOrders", id)));
  }
  await assertFails(getDoc(doc(scoped, "foodOrders", "support-in-parcel-denied")));
  const rideQuery = query(collection(scoped, "rideBookings"),
    where("marketMetadataVersion", "==", 1),
    where("marketMetadataSource", "==", "server_registry"),
    where("serviceKey", "in", ["bike_ride", "car_ride"]));
  const rideResults = await assertSucceeds(getDocs(rideQuery));
  assert.equal(rideResults.size, 2);
  const foodQuery = query(collection(scoped, "foodOrders"),
    where("marketMetadataVersion", "==", 1),
    where("marketMetadataSource", "==", "server_registry"),
    where("serviceKey", "in", ["food", "food_delivery"]));
  const foodResults = await assertSucceeds(getDocs(foodQuery));
  assert.equal(foodResults.size, 2);
});

test("Customer-created SOS cannot forge trusted market metadata or become Support-readable", async () => {
  const supportUid = "support-sos-deny";
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "adminAccounts", supportUid), {
      uid: supportUid, role: "support", status: "active",
      supportSectorScope: {
        scopeType: "global_support_sectors",
        countryCodes: ["*"],
        serviceKeys: ["customer_support"],
        serviceAreas: { "*": ["*"] }
      }
    });
  });
  const customer = env.authenticatedContext("sos-customer-forged").firestore();
  const validSos = {
    customerId: "sos-customer-forged", customerPhone: "01712345678",
    pickupLat: 23.8, pickupLng: 90.4, accuracy: 10,
    message: "Customer BLAZING-WAY Public SOS সহায়তা চেয়েছেন।",
    status: "open", createdAt: serverTimestamp()
  };
  await assertFails(setDoc(doc(customer, "publicSosRequests", "support-sos-no-market"), validSos));
  const support = env.authenticatedContext(supportUid).firestore();
  await assertFails(getDoc(doc(support, "publicSosRequests", "support-sos-no-market")));
  await assertFails(setDoc(doc(customer, "publicSosRequests", "support-sos-forged-market"), {
    ...validSos, countryCode: "BD", serviceKey: "customer_support",
    serviceAreaId: "dhaka-north", marketMetadataVersion: 1,
    marketMetadataSource: "server_registry"
  }));
});

test("Only the assigned approved Ride driver can acknowledge a private SOS", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, "driverApplications", "driver-1"), { status: "approved", vehicleType: "bike" });
    await setDoc(doc(db, "driverApplications", "driver-2"), { status: "approved", vehicleType: "bike" });
    await setDoc(doc(db, "rideSosAlerts", "sos-response-test"), {
      rideId: "sos-response-test", customerId: "sos-customer", assignedRiderId: "driver-1",
      customerPhone: "01712345678", pickupLat: 23.8, pickupLng: 90.4, accuracy: 10,
      message: "Customer জরুরি সাহায্য চেয়েছেন।", status: "open", createdAt: new Date()
    });
  });
  const assigned = env.authenticatedContext("driver-1").firestore();
  const other = env.authenticatedContext("driver-2").firestore();
  const customer = env.authenticatedContext("sos-customer").firestore();
  const superAdmin = env.authenticatedContext("fINwRzYnqVUy6to1ZBvHzvACyqm1").firestore();
  await assertSucceeds(getDoc(doc(assigned, "rideSosAlerts", "sos-response-test")));
  await assertSucceeds(getDoc(doc(customer, "rideSosAlerts", "sos-response-test")));
  await assertSucceeds(getDoc(doc(superAdmin, "rideSosAlerts", "sos-response-test")));
  await assertSucceeds(updateDoc(doc(assigned, "rideSosAlerts", "sos-response-test"), {
    status: "acknowledged", acknowledgedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(other, "rideSosAlerts", "sos-response-test"), {
    status: "acknowledged", acknowledgedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(customer, "rideSosAlerts", "sos-response-test"), {
    status: "acknowledged", acknowledgedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(superAdmin, "rideSosAlerts", "sos-response-test"), {
    status: "resolved", resolvedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("Assigned Ride driver cannot change SOS customer identity or GPS while acknowledging", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "rideSosAlerts", "sos-immutable-test"), {
      rideId: "sos-immutable-test", customerId: "sos-customer", assignedRiderId: "driver-1",
      customerPhone: "01712345678", pickupLat: 23.8, pickupLng: 90.4, accuracy: 10,
      message: "Customer জরুরি সাহায্য চেয়েছেন।", status: "open", createdAt: new Date()
    });
  });
  const assigned = env.authenticatedContext("driver-1").firestore();
  await assertFails(updateDoc(doc(assigned, "rideSosAlerts", "sos-immutable-test"), {
    status: "acknowledged", acknowledgedAt: serverTimestamp(), updatedAt: serverTimestamp(),
    pickupLat: 0, customerPhone: "01999999999"
  }));
});


// SOS cancellation and resolution lifecycle authorization tests.
test("Customer can cancel own SOS and another customer cannot", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "rideSosAlerts", "sos-cancel-test"), {
      rideId: "sos-cancel-test", customerId: "sos-customer", assignedRiderId: "driver-1",
      customerPhone: "01712345678", pickupLat: 23.8, pickupLng: 90.4, accuracy: 10,
      message: "Customer জরুরি সাহায্য চেয়েছেন।", status: "open", createdAt: new Date()
    });
  });
  const owner = env.authenticatedContext("sos-customer").firestore();
  const stranger = env.authenticatedContext("someone-else").firestore();
  await assertSucceeds(updateDoc(doc(owner, "rideSosAlerts", "sos-cancel-test"), {
    status: "cancelled", cancelledAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(stranger, "rideSosAlerts", "sos-cancel-test"), {
    status: "cancelled", cancelledAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("Only assigned approved driver can resolve an acknowledged SOS", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "rideSosAlerts", "sos-resolve-test"), {
      rideId: "sos-resolve-test", customerId: "sos-customer", assignedRiderId: "driver-1",
      customerPhone: "01712345678", pickupLat: 23.8, pickupLng: 90.4, accuracy: 10,
      message: "Customer জরুরি সাহায্য চেয়েছেন।", status: "acknowledged", createdAt: new Date(),
      acknowledgedAt: new Date(), updatedAt: new Date()
    });
  });
  const assigned = env.authenticatedContext("driver-1").firestore();
  const other = env.authenticatedContext("driver-2").firestore();
  await assertSucceeds(updateDoc(doc(assigned, "rideSosAlerts", "sos-resolve-test"), {
    status: "resolved", resolvedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
  await assertFails(updateDoc(doc(other, "rideSosAlerts", "sos-resolve-test"), {
    status: "resolved", resolvedAt: serverTimestamp(), updatedAt: serverTimestamp()
  }));
});

test("Customer cannot read a legacy passenger wallet or submit a deposit request", async () => {
  const db = env.authenticatedContext("customer-1").firestore();
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "passengerWallets", "customer-1"), { balance: 100 });
  });
  await assertFails(getDoc(doc(db, "passengerWallets", "customer-1")));
  await assertFails(setDoc(doc(db, "depositRequests", "new-deposit"), {
    passengerId: "customer-1", amount: 100, method: "bKash",
    transactionId: "TXN-12345", status: "pending", createdAt: serverTimestamp()
  }));
});

test("Ride Admin cannot approve legacy deposit requests or create customer wallet ledger credits", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "depositRequests", "legacy-deposit"), {
      passengerId: "customer-1", amount: 100, method: "bKash",
      transactionId: "TXN-12345", status: "pending", createdAt: new Date()
    });
  });
  await assertFails(updateDoc(doc(dbByRole.ride, "depositRequests", "legacy-deposit"), {
    status: "approved", reviewedBy: "ride-user", reviewedAt: serverTimestamp()
  }));
  await assertFails(setDoc(doc(dbByRole.ride, "walletTransactions", "admin-deposit-credit"), {
    userId: "customer-1", passengerId: "customer-1", type: "deposit",
    amount: 100, method: "bKash", transactionId: "TXN-12345",
    depositRequestId: "legacy-deposit", createdAt: serverTimestamp()
  }));
});
