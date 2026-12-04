"use strict";

const ROOT_COLLECTION = "platformConfig";
const ROOT_DOCUMENT = "countryServiceRegistry";
const SHARD_COLLECTION = "countryServiceRegistryCountries";
const MAX_COUNTRIES = 100;
const MAX_COUNTRY_SHARD_BYTES = 700 * 1024;

function rootRef(db) {
  return db.collection(ROOT_COLLECTION).doc(ROOT_DOCUMENT);
}
function shardRef(db, code) {
  return db.collection(ROOT_COLLECTION).doc(SHARD_COLLECTION).collection("items").doc(code);
}
function validCountryCodes(codes) {
  return Array.isArray(codes) && codes.length <= MAX_COUNTRIES &&
    codes.every((code) => typeof code === "string" && /^[A-Z]{2}$/.test(code)) &&
    new Set(codes).size === codes.length;
}

/**
 * Read the root pointer and every referenced shard in one Firestore
 * transaction. This gives order creation a consistent registry snapshot.
 * Legacy v1 documents are returned unchanged for backwards-compatible reads.
 */
async function readCountryRegistry(tx, db) {
  const rootSnapshot = await tx.get(rootRef(db));
  if (!rootSnapshot.exists) {
    return { exists: false, schemaVersion: 0, registry: { countries: {} }, countryCodes: [] };
  }
  const root = rootSnapshot.data() || {};
  if (root.schemaVersion !== 2) {
    return {
      exists: true,
      schemaVersion: 1,
      registry: { countries: root.countries || {} },
      countryCodes: Object.keys(root.countries || {}),
      rootSnapshot
    };
  }
  const codes = root.countryCodes;
  if (!validCountryCodes(codes)) {
    return { exists: true, valid: false, reason: "registry_shard_index_invalid", schemaVersion: 2 };
  }
  const countries = {};
  for (const code of codes) {
    const snapshot = await tx.get(shardRef(db, code));
    if (!snapshot.exists) {
      return { exists: true, valid: false, reason: "registry_shard_missing_" + code, schemaVersion: 2 };
    }
    const shard = snapshot.data() || {};
    if (shard.countryCode !== code || !shard.country || shard.country.countryCode !== code) {
      return { exists: true, valid: false, reason: "registry_shard_invalid_" + code, schemaVersion: 2 };
    }
    countries[code] = shard.country;
  }
  return {
    exists: true,
    valid: true,
    schemaVersion: 2,
    registry: { countries },
    countryCodes: codes.slice(),
    rootSnapshot
  };
}

function validateShardSizes(registry) {
  const countries = registry && registry.countries;
  if (!countries || typeof countries !== "object" || Array.isArray(countries)) {
    return { valid: false, reason: "registry_invalid", countries: [] };
  }
  const entries = Object.entries(countries);
  if (entries.length > MAX_COUNTRIES) {
    return { valid: false, reason: "too_many_countries", countries: [] };
  }
  const sizes = entries.map(([countryCode, country]) => ({
    countryCode,
    bytes: Buffer.byteLength(JSON.stringify({ countryCode, country }), "utf8")
  }));
  const oversized = sizes.find((item) => item.bytes > MAX_COUNTRY_SHARD_BYTES);
  if (oversized) {
    return { valid: false, reason: "country_shard_too_large_" + oversized.countryCode, countries: sizes };
  }
  return { valid: true, countries: sizes };
}

/**
 * Write all country shards and the root pointer atomically. Call only after
 * all reads in the transaction have completed. Root pointer is the commit
 * marker; removed countries are deleted in the same transaction.
 */
async function writeCountryRegistryV2(tx, db, registry, actorUid, auditRef, action, timestampFactory) {
  const loaded = await readCountryRegistry(tx, db);
  if (loaded.valid === false) throw new Error(loaded.reason);
  const sizeCheck = validateShardSizes(registry);
  if (!sizeCheck.valid) throw new Error(sizeCheck.reason);
  const nextCodes = Object.keys(registry.countries).sort();
  const previousCodes = loaded.countryCodes.slice().sort();
  if (loaded.schemaVersion === 1 && loaded.rootSnapshot && auditRef) {
    const backupRef = db.collection(ROOT_COLLECTION).doc("countryServiceRegistryBackups")
      .collection("items").doc("v1-" + auditRef.id);
    // Preserve the exact legacy payload without adding bytes to a document
    // that may already be close to Firestore's 1 MiB document limit.
    tx.create(backupRef, loaded.rootSnapshot.data());
  }
  for (const code of nextCodes) {
    tx.set(shardRef(db, code), {
      countryCode: code,
      country: registry.countries[code],
      schemaVersion: 2,
      updatedBy: actorUid
    });
  }
  for (const code of previousCodes) {
    if (!nextCodes.includes(code)) tx.delete(shardRef(db, code));
  }
  tx.set(rootRef(db), {
    schemaVersion: 2,
    countryCodes: nextCodes,
    updatedBy: actorUid,
    updatedAt: timestampFactory()
  });
  if (auditRef) {
    tx.create(auditRef, {
      actorUid,
      action: action || "country_service_registry_saved_v2",
      previousCountryCodes: previousCodes,
      countryCodes: nextCodes,
      schemaVersion: 2,
      createdAt: timestampFactory()
    });
  }
  return { previousCountryCodes: previousCodes, countryCodes: nextCodes, shardCount: nextCodes.length };
}

module.exports = {
  ROOT_COLLECTION, ROOT_DOCUMENT, SHARD_COLLECTION, MAX_COUNTRIES,
  MAX_COUNTRY_SHARD_BYTES, readCountryRegistry, validateShardSizes,
  writeCountryRegistryV2
};
