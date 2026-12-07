import { test, expect } from "@playwright/test";

const password = "TestOnly-Password-123!";

async function signIn(page, email) {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto("/admin.html?emulator=1");
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator("#loginBtn").click();
  await expect.poll(async () => {
    if (await page.locator("#dashboard").isVisible()) return "dashboard";
    const message = (await page.locator("#message").textContent())?.trim();
    // Login writes progress text before Firebase Auth's onAuthStateChanged callback
    // finishes loading the admin profile. Do not mistake those transient messages
    // for a terminal login failure.
    if (message && !message.startsWith("Firebase-এর সঙ্গে সংযোগ করা হচ্ছে")
      && !message.startsWith("Login সফল। Admin অনুমতি যাচাই হচ্ছে")) {
      return "message: " + message;
    }
    if (pageErrors.length) return "pageerror: " + pageErrors.join(" | ");
    return "waiting";
  }, { timeout: 20_000 }).toBe("dashboard");
  await expect(page.locator("#dashboard")).toBeVisible();
}

test("Super Admin can see tickets across market scopes", async ({ page }) => {
  await signIn(page, "superadmin.e2e@blazing-way.test");
  await expect(page.locator("#onlineDriversCard")).toBeVisible();
  await expect(page.locator("#liveDriverMap")).toBeVisible();
  await expect(page.locator("#liveDriverMapStatus")).toContainText("GPS");
  await expect(page.locator("#adminCustomerMessages")).toContainText("ticket-in-scope-e2e");
  await expect(page.locator("#adminCustomerMessages")).toContainText("ticket-out-scope-e2e");
});

test("Support Admin sees only tickets inside its exact country/service/area scope", async ({ page }) => {
  await signIn(page, "support.in.scope@blazing-way.test");
  const panel = page.locator("#adminCustomerMessages");
  await expect(panel).toContainText("ticket-in-scope-e2e");
  await expect(panel).not.toContainText("ticket-out-scope-e2e");
  await expect(panel).toContainText("Browser test message for ticket-in-scope-e2e");
});

test("Support Admin scoped to Chattogram sees only tickets inside that area", async ({ page }) => {
  await signIn(page, "support.out.scope@blazing-way.test");
  const panel = page.locator("#adminCustomerMessages");
  await expect(panel).toContainText("ticket-out-scope-e2e");
  await expect(panel).not.toContainText("ticket-in-scope-e2e");
});

test("Disabled Support Admin is denied dashboard access", async ({ page }) => {
  await page.goto("/admin.html?emulator=1");
  await page.locator("#email").fill("support.disabled@blazing-way.test");
  await page.locator("#password").fill(password);
  await page.locator("#loginBtn").click();
  await expect(page.locator("#login")).toBeVisible();
  await expect(page.locator("#message")).toContainText("Admin অনুমতি নেই");
});

test("Scoped Support Admin can reply through the callable and see the persisted reply", async ({ page }) => {
  await signIn(page, "support.in.scope@blazing-way.test");
  page.on("dialog", async dialog => {
    if (dialog.type() === "prompt") await dialog.accept("Support E2E reply from scoped admin");
    else await dialog.accept();
  });
  const panel = page.locator("#adminCustomerMessages");
  await expect(panel).toContainText("ticket-in-scope-e2e");
  await panel.getByRole("button", { name: "Reply দিন" }).click();
  await expect(panel).toContainText("support: Support E2E reply from scoped admin");
});

test("Ride Admin with a matching market tuple does not receive the Support Ticket panel", async ({ page }) => {
  await signIn(page, "ride.admin@blazing-way.test");
  await expect(page.locator("#onlineDriversCard")).toBeHidden();
  await expect(page.locator("#customerSupportInboxCard")).toBeHidden();
  await expect(page.locator("#adminCustomerMessages")).not.toContainText("ticket-in-scope-e2e");
});

test("Parcel Admin sees only scoped Parcel and Business Delivery orders without rider-profile access", async ({ page }) => {
  await signIn(page, "parcel.admin@blazing-way.test");
  const panel = page.locator("#parcelOrderManagement");
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("parcel-order-in-scope-e2e");
  await expect(panel).toContainText("business-order-in-scope-e2e");
  await expect(panel).not.toContainText("parcel-order-out-of-scope-e2e");
  await expect(panel).not.toContainText("business-order-out-of-scope-e2e");
  await expect(page.locator("#parcelRiderManagement")).toBeHidden();
  await expect(panel.getByRole("button", { name: "Rider Assign করুন" })).toHaveCount(0);
});

test("Food Admin sees Food Order monitoring but not unscoped profile or wallet panels", async ({ page }) => {
  await signIn(page, "food.admin@blazing-way.test");
  await expect(page.locator("#foodOrderMonitoring")).toBeVisible();
  await expect(page.locator("#foodCustomerManagement")).toBeHidden();
  await expect(page.locator("#merchantManagement")).toBeHidden();
  await expect(page.locator("#foodRiderManagement")).toBeHidden();
  await expect(page.locator("#foodWalletReport")).toBeHidden();
});

test("Food Rider Admin sees Food Order monitoring without merchant, customer or wallet panels", async ({ page }) => {
  await signIn(page, "food.rider.admin@blazing-way.test");
  await expect(page.locator("#foodOrderMonitoring")).toBeVisible();
  await expect(page.locator("#foodCustomerManagement")).toBeHidden();
  await expect(page.locator("#merchantManagement")).toBeHidden();
  await expect(page.locator("#foodRiderManagement")).toBeHidden();
  await expect(page.locator("#foodWalletReport")).toBeHidden();
});

test("Food Admin and Food Rider Admin see only Food orders in their assigned area", async ({ page }) => {
  for (const email of ["food.admin@blazing-way.test", "food.rider.admin@blazing-way.test"]) {
    await signIn(page, email);
    const panel = page.locator("#foodOrderMonitoring");
    await expect(panel).toContainText("food-order-in-scope-e2e");
    await expect(panel).not.toContainText("food-order-out-of-scope-e2e");
    await page.locator("#logoutBtn").click();
    await expect(page.locator("#login")).toBeVisible();
  }
});

test("System Admin receives only the limited read-only diagnostics panel", async ({ page }) => {
  await signIn(page, "system.admin@blazing-way.test");
  await expect(page.locator("#systemAdminPanel")).toBeVisible();
  await expect(page.locator("#rideBookingsCard")).toBeHidden();
  await expect(page.locator("#foodOrderMonitoring")).toBeHidden();
  await expect(page.locator("#parcelOrderManagement")).toBeHidden();
  await expect(page.locator("#customerSupportInboxCard")).toBeHidden();
  await expect(page.locator("#driverPaymentManagement")).toBeHidden();
  await expect(page.locator("#adminAccountManagement")).toBeHidden();
});

test("Ride Admin cannot access Super Admin global, registry, fare or finance controls", async ({ page }) => {
  await signIn(page, "ride.admin@blazing-way.test");
  for (const id of [
    "#adminAccountManagement", "#countryRegistryControl", "#globalOperationsControl",
    "#commissionSettings", "#rideOperationsSettings", "#driverPaymentManagement"
  ]) await expect(page.locator(id)).toBeHidden();
});

test("Food Admin and Food Rider Admin cannot access global or financial controls", async ({ page }) => {
  for (const email of ["food.admin@blazing-way.test", "food.rider.admin@blazing-way.test"]) {
    await signIn(page, email);
    for (const id of [
      "#adminAccountManagement", "#countryRegistryControl", "#globalOperationsControl",
      "#commissionSettings", "#rideOperationsSettings", "#driverPaymentManagement",
      "#foodWalletReport"
    ]) await expect(page.locator(id)).toBeHidden();
    await page.locator("#logoutBtn").click();
    await expect(page.locator("#login")).toBeVisible();
  }
});

test("Parcel Admin sees only assigned-area orders and cannot read or approve unscoped Rider profiles", async ({ page }) => {
  await signIn(page, "parcel.admin@blazing-way.test");
  for (const id of [
    "#adminAccountManagement", "#countryRegistryControl", "#globalOperationsControl",
    "#commissionSettings", "#rideOperationsSettings", "#driverPaymentManagement",
    "#parcelRiderManagement"
  ]) await expect(page.locator(id)).toBeHidden();
  const orders = page.locator("#parcelAdminOrders");
  await expect(orders).toContainText("parcel-order-in-scope-e2e");
  await expect(orders).toContainText("business-order-in-scope-e2e");
  await expect(orders).not.toContainText("parcel-order-out-of-scope-e2e");
  await expect(orders).not.toContainText("business-order-out-of-scope-e2e");
  await expect(page.locator("#parcelOrderManagement").getByRole("button")).toHaveCount(0);
});

test("System Admin diagnostics are read-only and all operational controls remain hidden", async ({ page }) => {
  await signIn(page, "system.admin@blazing-way.test");
  await expect(page.locator("#systemAdminPanel")).toBeVisible();
  await expect(page.locator("#systemAdminPanel button, #systemAdminPanel input, #systemAdminPanel select, #systemAdminPanel textarea")).toHaveCount(0);
  for (const id of [
    "#adminAccountManagement", "#countryRegistryControl", "#globalOperationsControl",
    "#commissionSettings", "#rideOperationsSettings", "#driverPaymentManagement",
    "#rideBookingsCard", "#foodOrderMonitoring", "#parcelOrderManagement"
  ]) await expect(page.locator(id)).toBeHidden();
});



test("Ride Admin can update an in-scope Bike booking but cannot see another area booking", async ({ page }) => {
  await signIn(page, "ride.admin@blazing-way.test");
  page.on("dialog", async dialog => { await dialog.accept(); });
  const panel = page.locator("#rideBookings");
  await expect(panel).toContainText("ride-order-in-scope-e2e");
  await expect(panel).not.toContainText("ride-order-out-of-scope-e2e");
  const booking = panel.locator(".booking").filter({ hasText: "ride-order-in-scope-e2e" });
  await expect(booking.getByRole("button", { name: "Accept Booking" })).toBeVisible();
  await booking.getByRole("button", { name: "Accept Booking" }).click();
  await expect(booking).toContainText("Booking Status: accepted");
  await expect(page.locator("#rideOperationsSettings")).toBeHidden();
  await expect(page.locator("#commissionSettings")).toBeHidden();
});


test("Ride Admin does not subscribe to unscoped driver application or presence collections", async ({ page }) => {
  const permissionErrors = [];
  page.on("console", message => {
    if (message.type() === "error" && /permission-denied|Missing or insufficient permissions/i.test(message.text())) {
      permissionErrors.push(message.text());
    }
  });
  await signIn(page, "ride.admin@blazing-way.test");
  await expect(page.locator("#rideBookings")).toContainText("ride-order-in-scope-e2e");
  await expect(page.locator("#driverApplicationsCard")).toBeHidden();
  await expect(page.locator("#onlineDriversCard")).toBeHidden();
  await page.waitForTimeout(1200);
  expect(permissionErrors).toEqual([]);
});


test("Food Service Admins do not subscribe to unscoped wallet or ledger collections", async ({ page }) => {
  const permissionErrors = [];
  page.on("console", message => {
    if (message.type() === "error" && /permission-denied|Missing or insufficient permissions/i.test(message.text())) {
      permissionErrors.push(message.text());
    }
  });
  for (const email of ["food.admin@blazing-way.test", "food.rider.admin@blazing-way.test"]) {
    await signIn(page, email);
    await expect(page.locator("#foodOrderMonitoring")).toBeVisible();
    await expect(page.locator("#foodWalletReport")).toBeHidden();
    await page.waitForTimeout(700);
    await page.locator("#logoutBtn").click();
    await expect(page.locator("#login")).toBeVisible();
  }
  expect(permissionErrors).toEqual([]);
});

test("Super Admin can save and reload Emergency Stop using the emulator callable", async ({ page }) => {
  await signIn(page, "superadmin.e2e@blazing-way.test");
  const panel = page.locator("#globalOperationsControl");
  await expect(panel).toBeVisible();
  await expect(page.locator("#globalEmergencyStop")).not.toBeChecked();

  page.on("dialog", async dialog => { await dialog.accept(); });
  await page.locator("#globalEmergencyStop").check();
  await page.locator("#saveGlobalOperations").click();
  await expect(page.locator("#globalOperationsMessage")).toContainText("সংরক্ষিত হয়েছে");

  await page.locator("#logoutBtn").click();
  await expect(page.locator("#login")).toBeVisible();
  await signIn(page, "superadmin.e2e@blazing-way.test");
  await expect(page.locator("#globalEmergencyStop")).toBeChecked();
  await expect(page.locator("#globalOperationsControl")).toBeVisible();
});
