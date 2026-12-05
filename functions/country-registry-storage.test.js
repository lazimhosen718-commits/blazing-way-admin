"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { validateShardSizes, MAX_COUNTRY_SHARD_BYTES, readCountryRegistry, writeCountryRegistryV2 } = require("./country-registry-storage");

function fakeDb(seed = {}) {
  const store = new Map(Object.entries(seed));
  const ref = (path) => ({ path });
  const collection = (name) => ({
    doc: (id) => ({ path: name + "/" + id,
      collection: (sub) => ({ doc: (child) => ref(name + "/" + id + "/" + sub + "/" + child) }) })
  });
  const db = { collection, store };
  const tx = {
    async get(documentRef) { const value = store.get(documentRef.path); return { exists: value !== undefined, data: () => value }; },
    set(documentRef, value) { store.set(documentRef.path, value); },
    delete(documentRef) { store.delete(documentRef.path); },
    create(documentRef, value) { store.set(documentRef.path, value); }
  };
  return { db, tx, store };
}

function registry(countryCount = 1) {
  const countries = {};
  for (let i = 0; i < countryCount; i++) {
    const code = i.toString().padStart(2, "0").replace(/^0/, "A");
    countries[code] = { countryCode: code, status: "planned", serviceAreas: [] };
  }
  return { countries };
}

test("accepts an empty registry and normal country-sized shards", () => {
  assert.deepEqual(validateShardSizes({ countries: {} }), { valid: true, countries: [] });
  const result = validateShardSizes(registry());
  assert.equal(result.valid, true);
  assert.equal(result.countries.length, 1);
  assert.ok(result.countries[0].bytes < MAX_COUNTRY_SHARD_BYTES);
});

test("rejects a single country shard before it approaches Firestore's 1 MiB limit", () => {
  const large = { countries: { BD: { countryCode: "BD", payload: "x".repeat(MAX_COUNTRY_SHARD_BYTES) } } };
  const result = validateShardSizes(large);
  assert.equal(result.valid, false);
  assert.equal(result.reason, "country_shard_too_large_BD");
});

test("rejects malformed registry and country counts above the index bound", () => {
  assert.equal(validateShardSizes(null).reason, "registry_invalid");
  const tooMany = { countries: {} };
  for (let i = 0; i < 101; i++) {
    const code = "C" + String(i).padStart(1, "0");
    tooMany.countries[code] = { countryCode: code };
  }
  assert.equal(validateShardSizes(tooMany).reason, "too_many_countries");
});

test("reads legacy v1 registry without changing its source document", async () => {
  const legacy = registry();
  const { db, tx } = fakeDb({ "platformConfig/countryServiceRegistry": { schemaVersion: 1, countries: legacy.countries } });
  const loaded = await readCountryRegistry(tx, db);
  assert.equal(loaded.exists, true);
  assert.equal(loaded.schemaVersion, 1);
  assert.deepEqual(loaded.registry.countries, legacy.countries);
});

test("reads all v2 country shards from the root index and fails closed on a missing shard", async () => {
  const country = { countryCode: "BD", status: "planned" };
  const seed = {
    "platformConfig/countryServiceRegistry": { schemaVersion: 2, countryCodes: ["BD"] },
    "platformConfig/countryServiceRegistryCountries/items/BD": { countryCode: "BD", country }
  };
  const { db, tx } = fakeDb(seed);
  const loaded = await readCountryRegistry(tx, db);
  assert.equal(loaded.schemaVersion, 2);
  assert.deepEqual(loaded.registry.countries.BD, country);
  const missing = fakeDb({ "platformConfig/countryServiceRegistry": seed["platformConfig/countryServiceRegistry"] });
  assert.equal((await readCountryRegistry(missing.tx, missing.db)).valid, false);
});

test("migrates legacy registry by writing country shards and root pointer atomically", async () => {
  const legacy = registry();
  const { db, tx, store } = fakeDb({ "platformConfig/countryServiceRegistry": { schemaVersion: 1, countries: legacy.countries } });
  const result = await writeCountryRegistryV2(tx, db, legacy, "super-admin", { id: "migration-1" }, "test_migration", () => "server-time");
  assert.deepEqual(result.countryCodes, Object.keys(legacy.countries));
  const root = store.get("platformConfig/countryServiceRegistry");
  assert.equal(root.schemaVersion, 2);
  assert.deepEqual(root.countryCodes, Object.keys(legacy.countries).sort());
  assert.deepEqual(store.get("platformConfig/countryServiceRegistryCountries/items/A0").country, legacy.countries.A0);
  assert.equal(store.get("platformConfig/countryServiceRegistryBackups/items/v1-migration-1").schemaVersion, 1);
  assert.deepEqual(store.get("platformConfig/countryServiceRegistryBackups/items/v1-migration-1").countries, legacy.countries);
});

test("aborts the whole transaction when the audit create is rejected", async () => {
  const legacy = registry();
  const seed = {
    "platformConfig/countryServiceRegistry": {
      schemaVersion: 1,
      countries: legacy.countries,
      legacyNote: "must-remain-exact"
    },
    "platformConfig/countryServiceRegistryCountries/items/OLD": {
      countryCode: "OLD",
      country: { countryCode: "OLD", status: "planned" }
    }
  };
  const { db, store } = fakeDb(seed);
  const before = new Map(store);
  const writes = [];
  const tx = {
    async get(documentRef) {
      const value = store.get(documentRef.path);
      return { exists: value !== undefined, data: () => value };
    },
    set(documentRef, value) { writes.push(["set", documentRef.path, value]); },
    delete(documentRef) { writes.push(["delete", documentRef.path]); },
    create(documentRef, value) {
      if (documentRef.path.startsWith("adminAuditLogs/")) {
        throw new Error("injected_audit_write_failure");
      }
      writes.push(["create", documentRef.path, value]);
    }
  };

  await assert.rejects(
    writeCountryRegistryV2(tx, db, legacy, "super-admin", { id: "audit-failure", path: "adminAuditLogs/audit-failure" },
      "test_migration", () => "server-time"),
    /injected_audit_write_failure/
  );
  // Firestore only commits queued transaction writes after the callback
  // succeeds. Since audit creation failed, none of the queued writes apply.
  assert.deepEqual([...store.entries()], [...before.entries()]);
  assert.ok(writes.some(([kind, path]) => kind === "set" && path === "platformConfig/countryServiceRegistry"));
});
