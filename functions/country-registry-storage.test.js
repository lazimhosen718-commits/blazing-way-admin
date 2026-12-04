"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { validateShardSizes, MAX_COUNTRY_SHARD_BYTES } = require("./country-registry-storage");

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
