import { readFile } from "node:fs/promises";
import test, { before, after } from "node:test";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc } from "firebase/firestore";

const PROJECT_ID = "blazing-way-v3-rules-test";
const SUPER_ADMIN_UID = "fINwRzYnqVUy6to1ZBvHzvACyqm1";
let env;

before(async () => {
  const rules = await readFile(new URL("./firestore.rules", import.meta.url), "utf8");
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules }
  });
});

after(async () => {
  if (env) await env.cleanup();
});

test("unauthenticated clients cannot read or write protected V3 collections", async () => {
  const db = env.unauthenticatedContext().firestore();
  for (const collection of ["marketRegistryV3", "adminPrincipalsV3", "migrationBatchesV3", "walletAccountsV3", "rideOrdersV3"]) {
    await assertFails(getDoc(doc(db, collection, "probe")));
    await assertFails(setDoc(doc(db, collection, "probe"), { value: "unauthenticated" }));
  }
});

test("ordinary authenticated users cannot access privileged or server-only V3 data", async () => {
  const db = env.authenticatedContext("ordinary-user").firestore();
  for (const collection of ["marketRegistryV3", "adminPrincipalsV3", "migrationBatchesV3", "providerProfilesV3", "walletAccountsV3", "financialJournalV3", "depositRequestsV3", "payoutRequestsV3", "auditEventsV3", "rideOrdersV3", "foodOrdersV3", "parcelOrdersV3", "deliveryOrdersV3"]) {
    await assertFails(getDoc(doc(db, collection, "probe")));
    await assertFails(setDoc(doc(db, collection, "probe"), { value: "ordinary-user" }));
  }
});

test("the fixed Super Admin can manage only the explicitly privileged registry collections", async () => {
  const db = env.authenticatedContext(SUPER_ADMIN_UID).firestore();
  for (const collection of ["marketRegistryV3", "adminPrincipalsV3", "migrationBatchesV3"]) {
    const ref = doc(db, collection, "probe");
    await assertSucceeds(setDoc(ref, { value: collection }));
    await assertSucceeds(getDoc(ref));
  }
  for (const collection of ["providerProfilesV3", "walletAccountsV3", "financialJournalV3", "depositRequestsV3", "payoutRequestsV3", "auditEventsV3", "rideOrdersV3", "foodOrdersV3", "parcelOrdersV3", "deliveryOrdersV3"]) {
    await assertFails(getDoc(doc(db, collection, "probe")));
    await assertFails(setDoc(doc(db, collection, "probe"), { value: "super-admin-client-write" }));
  }
});

test("unlisted V3 collections remain denied by default", async () => {
  const db = env.authenticatedContext(SUPER_ADMIN_UID).firestore();
  await assertFails(getDoc(doc(db, "unlistedV3Collection", "probe")));
  await assertFails(setDoc(doc(db, "unlistedV3Collection", "probe"), { value: "no-access" }));
});
