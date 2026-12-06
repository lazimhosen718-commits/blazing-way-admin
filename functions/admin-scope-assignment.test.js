"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { assignServiceAdminAccessScope } = require("./admin-scope-assignment");
const {
  normalizeAdminAccessScope,
  validateAdminScopeAgainstRegistry
} = require("./admin-scope");

class TestHttpsError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function fixture({ auditFails = false, registryExists = true, adminExists = true, adminStatus = "active", adminRole = "food" } = {}) {
  const committed = [];
  const admin = { status: adminStatus, role: adminRole };
  const db = {
    collection(name) {
      return { doc(id) { return { collection: name, id: id || "generated-audit-id" }; } };
    },
    async runTransaction(callback) {
      const pending = [];
      const tx = {
        async get(ref) {
          if (ref.collection === "adminAccounts") {
            return { exists: adminExists, data: () => admin };
          }
          throw new Error("Unexpected transaction read: " + ref.collection);
        },
        update(ref, data) { pending.push({ type: "update", ref, data }); },
        create(ref, data) {
          if (auditFails && ref.collection === "adminAuditLogs") {
            throw new Error("simulated audit write failure");
          }
          pending.push({ type: "create", ref, data });
        }
      };
      const value = await callback(tx);
      committed.push(...pending);
      return value;
    }
  };
  const registry = { countries: { BD: {
    countryCode: "BD", status: "active",
    services: { food: { enabled: true, status: "active" } },
    serviceAreas: [{ areaId: "dhaka-core", status: "active", serviceKeys: ["food"] }]
  } } };
  return {
    db, committed, admin,
    FieldValue: { serverTimestamp: () => "SERVER_TIMESTAMP" },
    readCountryRegistry: async () => ({
      exists: registryExists, valid: true, registry
    })
  };
}

const scope = {
  countryCodes: ["BD"],
  serviceKeys: ["food"],
  serviceAreas: { BD: ["dhaka-core"] }
};

function invoke(f, overrides = {}) {
  return assignServiceAdminAccessScope({
    actorUid: "super-admin-uid",
    uid: "food-admin-uid",
    proposedScope: scope,
    db: f.db,
    FieldValue: f.FieldValue,
    HttpsError: TestHttpsError,
    readCountryRegistry: f.readCountryRegistry,
    normalizeAdminAccessScope,
    validateAdminScopeAgainstRegistry,
    ...overrides
  });
}

test("scope assignment commits scope update and audit record together", async () => {
  const f = fixture();
  const result = await invoke(f);
  assert.equal(result.success, true);
  assert.equal(result.enforcementStatus, "new_orders_server_registry_stamped_legacy_orders_fail_closed");
  assert.deepEqual(f.committed.map(x => x.type), ["update", "create"]);
  assert.equal(f.committed[0].ref.collection, "adminAccounts");
  assert.equal(f.committed[1].ref.collection, "adminAuditLogs");
  assert.equal(f.committed[1].data.action, "admin_access_scope_updated");
  assert.equal(f.committed[1].data.actorUid, "super-admin-uid");
});

test("failed audit write rejects assignment without committing scope update", async () => {
  const f = fixture({ auditFails: true });
  await assert.rejects(() => invoke(f), /simulated audit write failure/);
  assert.deepEqual(f.committed, []);
});

test("missing registry rejects assignment without writes", async () => {
  const f = fixture({ registryExists: false });
  await assert.rejects(
    () => invoke(f),
    error => error instanceof TestHttpsError && error.code === "failed-precondition"
  );
  assert.deepEqual(f.committed, []);
});

test("invalid registry scope rejects assignment without writes", async () => {
  const f = fixture();
  f.readCountryRegistry = async () => ({
    exists: true, valid: true,
    registry: { countries: { BD: {
      countryCode: "BD", status: "active",
      services: { food: { enabled: false, status: "active" } },
      serviceAreas: [{ areaId: "dhaka-core", status: "active", serviceKeys: ["food"] }]
    } } }
  });
  await assert.rejects(
    () => invoke(f),
    error => error instanceof TestHttpsError && error.code === "failed-precondition"
  );
  assert.deepEqual(f.committed, []);
});

test("self-target and malformed UID are rejected before transaction", async () => {
  const f = fixture();
  await assert.rejects(
    () => invoke(f, { uid: "super-admin-uid" }),
    error => error instanceof TestHttpsError && error.code === "invalid-argument"
  );
  await assert.rejects(
    () => invoke(f, { uid: "bad/path" }),
    error => error instanceof TestHttpsError && error.code === "invalid-argument"
  );
  assert.deepEqual(f.committed, []);
});


test("missing target Admin account is rejected without writes", async () => {
  const f = fixture({ adminExists: false });
  await assert.rejects(
    () => invoke(f),
    error => error instanceof TestHttpsError && error.code === "not-found"
  );
  assert.deepEqual(f.committed, []);
});

test("disabled target Admin account is rejected without writes", async () => {
  const f = fixture({ adminStatus: "disabled" });
  await assert.rejects(
    () => invoke(f),
    error => error instanceof TestHttpsError && error.code === "failed-precondition"
  );
  assert.deepEqual(f.committed, []);
});

test("role without an assignable service scope is rejected without writes", async () => {
  const f = fixture({ adminRole: "unknown" });
  await assert.rejects(
    () => invoke(f),
    error => error instanceof TestHttpsError && error.code === "invalid-argument"
  );
  assert.deepEqual(f.committed, []);
});

test("scope containing an unregistered area is rejected without writes", async () => {
  const f = fixture();
  const invalidScope = {
    ...scope,
    serviceAreas: { BD: ["not-in-registry"] }
  };
  await assert.rejects(
    () => invoke(f, { proposedScope: invalidScope }),
    error => error instanceof TestHttpsError && error.code === "failed-precondition"
  );
  assert.deepEqual(f.committed, []);
});


test("non-string, whitespace-padded, and oversized UIDs are rejected before transaction", async () => {
  const f = fixture();
  for (const uid of [123, {}, " food-admin-uid", "food-admin-uid ", "x".repeat(129)]) {
    await assert.rejects(
      () => invoke(f, { uid }),
      error => error instanceof TestHttpsError && error.code === "invalid-argument"
    );
  }
  assert.deepEqual(f.committed, []);
});
