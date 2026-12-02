"use strict";

const SUPER_ADMIN_UID = "fINwRzYnqVUy6to1ZBvHzvACyqm1";

function isSuperAdminUid(uid) {
  return typeof uid === "string" && uid === SUPER_ADMIN_UID;
}

module.exports = { SUPER_ADMIN_UID, isSuperAdminUid };
