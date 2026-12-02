"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { SUPER_ADMIN_UID, isSuperAdminUid } = require("./admin-auth");

test("recognizes only the fixed Super Admin UID", () => {
  assert.equal(isSuperAdminUid(SUPER_ADMIN_UID), true);
  assert.equal(isSuperAdminUid("another-user-uid"), false);
});

test("does not trust custom-claim-shaped or malformed values", () => {
  assert.equal(isSuperAdminUid(null), false);
  assert.equal(isSuperAdminUid(undefined), false);
  assert.equal(isSuperAdminUid({ admin: true }), false);
  assert.equal(isSuperAdminUid(""), false);
});
