"use strict";

/**
 * Transactional Service Admin scope assignment.
 * Dependencies are injected so the transaction boundary and audit atomicity
 * can be tested without importing the Firebase Functions runtime.
 */
async function assignServiceAdminAccessScope({
  actorUid, uid, proposedScope, db, FieldValue, HttpsError,
  readCountryRegistry, normalizeAdminAccessScope,
  validateAdminScopeAgainstRegistry
}) {
  if (typeof uid !== "string" || !uid.trim() || uid.trim() !== uid || uid === actorUid || uid.includes("/") || uid.length > 128) {
    throw new HttpsError("invalid-argument", "সঠিক Service Admin UID দিন।");
  }

  const adminRef = db.collection("adminAccounts").doc(uid);
  const auditRef = db.collection("adminAuditLogs").doc();

  const result = await db.runTransaction(async (tx) => {
    const adminSnap = await tx.get(adminRef);
    if (!adminSnap.exists) throw new HttpsError("not-found", "Admin account পাওয়া যায়নি।");
    const admin = adminSnap.data();
    if (admin.status !== "active" || !admin.role) {
      throw new HttpsError("failed-precondition", "শুধু সক্রিয় Service Admin-এর Scope নির্ধারণ করা যাবে।");
    }

    const normalized = normalizeAdminAccessScope(admin.role, proposedScope);
    if (!normalized.valid) {
      throw new HttpsError("invalid-argument", "Access Scope সঠিক নয়: " + normalized.reason);
    }

    const loadedRegistry = await readCountryRegistry(tx, db);
    if (!loadedRegistry.exists || loadedRegistry.valid === false) {
      throw new HttpsError("failed-precondition", "Country Registry অনুপস্থিত বা অবৈধ; Admin Scope দেওয়া যাবে না।");
    }
    const registryDecision = validateAdminScopeAgainstRegistry(normalized.accessScope, loadedRegistry.registry);
    if (!registryDecision.valid) {
      throw new HttpsError("failed-precondition", "Registry-তে সক্রিয় Country/Service/Area পাওয়া যায়নি: " + registryDecision.reason);
    }

    tx.update(adminRef, {
      accessScope: normalized.accessScope,
      scopeUpdatedBy: actorUid,
      scopeUpdatedAt: FieldValue.serverTimestamp()
    });
    tx.create(auditRef, {
      actorUid,
      targetUid: uid,
      action: "admin_access_scope_updated",
      role: admin.role,
      accessScope: normalized.accessScope,
      createdAt: FieldValue.serverTimestamp()
    });
    return { uid, role: admin.role, accessScope: normalized.accessScope };
  });

  return { success: true, ...result,
    enforcementStatus: "new_orders_server_registry_stamped_legacy_orders_fail_closed" };
}

module.exports = { assignServiceAdminAccessScope };
