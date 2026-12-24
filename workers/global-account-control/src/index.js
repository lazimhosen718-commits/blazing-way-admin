/**
 * BLAZING-WAY Global Account Control API
 * Cloudflare Workers runtime; Firebase Spark-compatible (no Firebase Functions).
 *
 * Required Worker secrets/vars:
 * FIREBASE_SERVICE_ACCOUNT_JSON (secret), FIREBASE_WEB_API_KEY (secret or var),
 * FIREBASE_PROJECT_ID (var), ADMIN_ORIGIN (var), and three Cloudflare Rate Limit bindings.
 * Rate limits are approximate per Cloudflare location; they are an abuse-control layer, not a strict global quota.
 */
import { resolveAccountRoles, normalizeLegacyRole } from "./role-projection.js";
import { verifyFirebaseAppCheckToken } from "./app-check.js";

const SUPER_ADMIN_UID = "fINwRzYnqVUy6to1ZBvHzvACyqm1";
const AUTH_SCOPE = "https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore";
const AUTH_BASE = "https://identitytoolkit.googleapis.com/v1";
const FIRESTORE_BASE = "https://firestore.googleapis.com/v1";

function json(data, status = 200, origin = "*") {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store, max-age=0",
      "pragma": "no-cache",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
      "access-control-allow-origin": origin,
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type, x-firebase-appcheck",
      "vary": "Origin"
    }
  });
}
function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}
function pemBytes(pem) {
  const raw = pem.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, "");
  const binary = atob(raw);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}
function firestoreString(value) { return { stringValue: String(value ?? "") }; }
function firestoreNumber(value) { return { integerValue: String(value) }; }
function firestoreTimestamp(value) { return { timestampValue: value }; }
function firestoreBoolean(value) { return { booleanValue: Boolean(value) }; }

function readTokenAuthTime(idToken) {
  const segments = String(idToken || "").split(".");
  if (segments.length !== 3 || !segments[1]) throw new Error("Firebase authentication token is malformed");
  try {
    const encoded = segments[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = encoded + "=".repeat((4 - encoded.length % 4) % 4);
    const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(padded), c => c.charCodeAt(0))));
    if (!Number.isSafeInteger(payload.auth_time) || payload.auth_time < 0) {
      throw new Error("Firebase authentication time is missing");
    }
    return payload.auth_time;
  } catch {
    throw new Error("Firebase authentication token claims are invalid");
  }
}

async function enforceRateLimit(binding, key, label) {
  if (!binding || typeof binding.limit !== "function") {
    const error = new Error("Security rate-limit binding is not configured");
    error.status = 503;
    throw error;
  }
  let result;
  try {
    result = await binding.limit({ key });
  } catch {
    const error = new Error("Security rate-limit check is unavailable");
    error.status = 503;
    throw error;
  }
  if (!result?.success) {
    const error = new Error("Too many requests; try again shortly");
    error.status = 429;
    error.rateLimit = label;
    throw error;
  }
}

async function googleAccessToken(env) {
  const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON);
  if (!account.client_email || !account.private_key) throw new Error("Service account secret is incomplete");
  const now = Math.floor(Date.now() / 1000);
  const header = b64url(new TextEncoder().encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = b64url(new TextEncoder().encode(JSON.stringify({
    iss: account.client_email,
    scope: AUTH_SCOPE,
    aud: account.token_uri || "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3300
  })));
  const unsigned = header + "." + claim;
  const key = await crypto.subtle.importKey(
    "pkcs8", pemBytes(account.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned));
  const assertion = unsigned + "." + b64url(new Uint8Array(signature));
  const response = await fetch(account.token_uri || "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion
    })
  });
  const result = await response.json();
  if (!response.ok || !result.access_token) throw new Error("Google service authorization failed");
  return result.access_token;
}

async function verifyFirebaseUser(request, env) {
  const header = request.headers.get("authorization") || "";
  const idToken = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!idToken) throw new Error("Authentication required");
  const response = await fetch(
    AUTH_BASE + "/accounts:lookup?key=" + encodeURIComponent(env.FIREBASE_WEB_API_KEY),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ idToken })
    }
  );
  const result = await response.json();
  const user = result.users?.[0];
  if (!response.ok || !user?.localId) throw new Error("Firebase authentication failed");
  if (user.disabled === true) { const error = new Error("Firebase account is disabled"); error.status = 401; throw error; }
  // accounts:lookup validates the ID token with Firebase and returns validSince.
  // Compare the signed token's auth_time to the server-returned revocation boundary.
  if (user.validSince !== undefined && user.validSince !== null && user.validSince !== "") {
    const authTime = readTokenAuthTime(idToken);
    const validSince = Number(user.validSince);
    if (!Number.isSafeInteger(validSince) || validSince < 0) {
      throw new Error("Firebase session revocation status is unavailable");
    }
    if (authTime <= validSince) { const error = new Error("Firebase session has been revoked; sign in again"); error.status = 401; throw error; }
  }
  return user;
}

async function verifySuperAdmin(request, env) {
  const user = await verifyFirebaseUser(request, env);
  if (user.localId !== SUPER_ADMIN_UID) throw new Error("Super Admin access denied");
  return user;
}

async function adminFetch(path, accessToken, init = {}) {
  const response = await fetch(AUTH_BASE + path, {
    ...init,
    headers: {
      authorization: "Bearer " + accessToken,
      "content-type": "application/json",
      ...(init.headers || {})
    }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || "Firebase Auth operation failed");
  return data;
}

async function writeFirestore(env, accessToken, collection, documentId, fields, method = "PATCH") {
  const url = FIRESTORE_BASE + "/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID)
    + "/databases/(default)/documents/" + collection + "/" + encodeURIComponent(documentId);
  const response = await fetch(url, {
    method,
    headers: { authorization: "Bearer " + accessToken, "content-type": "application/json" },
    body: JSON.stringify({ fields })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || "Audit/archive write failed");
  return data;
}

async function audit(env, token, actor, action, targetUid, details = {}) {
  const fields = {
    actorUid: firestoreString(actor),
    action: firestoreString(action),
    targetUid: firestoreString(targetUid),
    detailsJson: firestoreString(JSON.stringify(details)),
    createdAt: firestoreTimestamp(new Date().toISOString())
  };
  const url = FIRESTORE_BASE + "/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID)
    + "/databases/(default)/documents/accountControlAuditLogs";
  const response = await fetch(url, {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ fields })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error?.message || "Audit log write failed");
}

async function findAuthUserByUid(projectId, token, uid) {
  let pageToken = "";
  do {
    const query = new URLSearchParams({ maxResults: "1000" });
    if (pageToken) query.set("nextPageToken", pageToken);
    const result = await adminFetch("/projects/" + encodeURIComponent(projectId)
      + "/accounts:batchGet?" + query.toString(), token);
    const found = (result.users || []).find(user => user.localId === uid);
    if (found) return found;
    pageToken = result.nextPageToken || "";
  } while (pageToken);
  return null;
}

async function listAccountControlStates(env, token, users) {
  const states = new Map();
  if (!users.length) return states;
  const project = encodeURIComponent(env.FIREBASE_PROJECT_ID);
  const documents = users.map(user =>
    "projects/" + env.FIREBASE_PROJECT_ID
      + "/databases/(default)/documents/accountControlStates/" + encodeURIComponent(user.localId)
  );
  const response = await fetch(FIRESTORE_BASE + "/projects/" + project
    + "/databases/(default)/documents:batchGet", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ documents })
  });
  const data = await response.json().catch(() => []);
  if (!response.ok || !Array.isArray(data)) {
    throw new Error("Account status lookup failed");
  }
  for (const item of data) {
    const document = item.found;
    if (!document?.name) continue;
    const uid = document.name.split("/").pop();
    states.set(uid, document.fields?.status?.stringValue || "");
  }
  return states;
}

async function getAccountProfileRoles(env, token, users) {
  const collections = [
    "adminAccounts", "passengerProfiles", "driverApplications",
    "foodRiderProfiles", "parcelRiderProfiles", "merchantProfiles", "foodCustomerProfiles"
  ];
  const documents = users.flatMap(user =>
    collections.map(collection => ({
      collection,
      name: "projects/" + env.FIREBASE_PROJECT_ID + "/databases/(default)/documents/" + collection + "/" + user.localId
    }))
  );
  if (!documents.length) return new Map();
  if (documents.length > 1000) throw new Error("Account page is too large for safe role lookup");
  const response = await fetch(FIRESTORE_BASE + "/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID)
    + "/databases/(default)/documents:batchGet", {
    method: "POST",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ documents: documents.map(item => item.name) })
  });
  const data = await response.json().catch(() => []);
  if (!response.ok || !Array.isArray(data)) throw new Error("Account role lookup failed");
  const collectionByName = new Map(documents.map(item => [item.name, item.collection]));
  const byUid = new Map();
  for (const item of data) {
    if (!item.found?.name) continue;
    const parts = item.found.name.split("/");
    const uid = parts[parts.length - 1];
    const collection = collectionByName.get(item.found.name);
    if (!collection) continue;
    const fields = {};
    for (const [key, value] of Object.entries(item.found.fields || {})) {
      if (value.stringValue !== undefined) fields[key] = value.stringValue;
    }
    if (!byUid.has(uid)) byUid.set(uid, []);
    byUid.get(uid).push({ collection, fields });
  }
  return new Map(users.map(user => [user.localId, resolveAccountRoles(byUid.get(user.localId) || [])]));
}

function safeUser(user) {
  let claims = {};
  try { claims = JSON.parse(user.customAttributes || "{}"); } catch {}
  return {
    uid: user.localId,
    email: user.email || null,
    phoneNumber: user.phoneNumber || null,
    role: normalizeLegacyRole(claims.role || claims.accountRole || ""),
    disabled: Boolean(user.disabled),
    createdAt: user.createdAt || null,
    lastLoginAt: user.lastLoginAt || null,
    emailVerified: Boolean(user.emailVerified)
  };
}

async function readJsonBody(request) {
  const contentType = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    const error = new Error("Content-Type must be application/json");
    error.status = 415;
    throw error;
  }
  const declaredLength = Number(request.headers.get("content-length") || 0);
  const maxBytes = 16 * 1024;
  if (declaredLength > maxBytes) {
    const error = new Error("Request body is too large");
    error.status = 413;
    throw error;
  }
  if (!request.body) throw new Error("JSON request body is required");
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        const error = new Error("Request body is too large");
        error.status = 413;
        throw error;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let body;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("Request body must contain valid JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("JSON request body must be an object");
  }
  return body;
}

async function handle(request, env) {
  const origin = request.headers.get("origin") || "";
  const allowedOrigin = env.ADMIN_ORIGIN || "";
  if (!allowedOrigin) return json({ error: "Worker origin is not configured" }, 503, "*");
  if (!origin || origin !== allowedOrigin) return json({ error: "Origin not allowed" }, 403, allowedOrigin);
  if (request.method === "OPTIONS") return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": allowedOrigin || origin,
      "access-control-allow-methods": "POST, OPTIONS",
      "access-control-allow-headers": "authorization, content-type, x-firebase-appcheck",
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "vary": "Origin"
    }
  });
  if (request.method !== "POST") return json({ error: "Method not allowed" }, 405, allowedOrigin || "*");

  let actionLabel = "unknown";
  try {
    // IP-level protection runs before JSON parsing and Firebase lookups.
    // CF-Connecting-IP is supplied by Cloudflare; never trust a client body/header for this key.
    const sourceIp = request.headers.get("cf-connecting-ip") || "unknown";
    await enforceRateLimit(env.IP_RATE_LIMITER, sourceIp, "ip");
    const body = await readJsonBody(request);
    const action = body.action;
    actionLabel = typeof action === "string" ? action.slice(0, 40) : "invalid";

    // App Check enforcement remains opt-in until every client app sends tokens.
    // Once enabled, missing/invalid tokens are rejected before privileged operations.
    if (action !== "health" && env.APP_CHECK_ENFORCEMENT === "true") {
      const appCheckToken = request.headers.get("X-Firebase-AppCheck") || "";
      const allowedAppIds = String(env.APP_CHECK_ALLOWED_APP_IDS || "")
        .split(",").map(value => value.trim()).filter(Boolean);
      await verifyFirebaseAppCheckToken(appCheckToken, {
        projectNumber: env.FIREBASE_PROJECT_NUMBER,
        projectId: env.FIREBASE_PROJECT_ID,
        allowedAppIds
      });
    }

    // Any authenticated account may append only its own successful sign-in event.
    // The UID is taken from the verified Firebase token, never from the request body.
    if (action === "recordLogin") {
      const user = await verifyFirebaseUser(request, env);
      await enforceRateLimit(env.ACCOUNT_RATE_LIMITER, user.localId, "account");
      await enforceRateLimit(env.LOGIN_EVENT_RATE_LIMITER, user.localId, "login-event");
      const appKey = String(body.appKey || "");
      const allowedApps = new Set(["customer", "ride_rider", "food_rider", "parcel_rider", "food_customer", "merchant", "admin"]);
      if (!allowedApps.has(appKey)) throw new Error("Unsupported login app");
      const token = await googleAccessToken(env);
      const collectionUrl = FIRESTORE_BASE + "/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID)
        + "/databases/(default)/documents/loginEvents/" + encodeURIComponent(user.localId) + "/loginHistory";
      const eventResponse = await fetch(collectionUrl, {
        method: "POST",
        headers: { authorization: "Bearer " + token, "content-type": "application/json" },
        body: JSON.stringify({ fields: {
          uid: firestoreString(user.localId),
          appKey: firestoreString(appKey),
          eventType: firestoreString("sign_in"),
          createdAt: firestoreTimestamp(new Date().toISOString())
        } })
      });
      const eventData = await eventResponse.json().catch(() => ({}));
      if (!eventResponse.ok) throw new Error(eventData.error?.message || "Login history write failed");
      return json({ success: true, eventId: eventData.name?.split("/").pop() || null }, 201, allowedOrigin);
    }

    if (action === "health") {
      return json({
        ok: true,
        service: "blazing-way-global-account-control",
        projectConfigured: Boolean(env.FIREBASE_PROJECT_ID),
        adminOriginConfigured: Boolean(env.ADMIN_ORIGIN),
        firebaseWebApiKeyConfigured: Boolean(env.FIREBASE_WEB_API_KEY),
        serviceAccountSecretConfigured: Boolean(env.FIREBASE_SERVICE_ACCOUNT_JSON)
      }, 200, allowedOrigin);
    }

    const caller = await verifySuperAdmin(request, env);
    await enforceRateLimit(env.ACCOUNT_RATE_LIMITER, caller.localId, "account");

    if (action === "verifyConfig") {
      // Super Admin-only, read-only deployment check. Never returns account or document data.
      const token = await googleAccessToken(env);
      await adminFetch("/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID)
        + "/accounts:batchGet?maxResults=1", token);
      const probeResponse = await fetch(
        FIRESTORE_BASE + "/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID)
          + "/databases/(default)/documents:runQuery",
        {
          method: "POST",
          headers: { authorization: "Bearer " + token, "content-type": "application/json" },
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: "accountControlStates" }],
              limit: 1
            }
          })
        }
      );
      const probeData = await probeResponse.json().catch(() => ({}));
      if (!probeResponse.ok) {
        throw new Error("Firestore read permission check failed");
      }
      return json({
        success: true,
        projectId: env.FIREBASE_PROJECT_ID,
        serviceAccountToken: "valid",
        firebaseAuthAdminRead: "valid",
        firestoreRead: "valid"
      }, 200, allowedOrigin);
    }

    if (action === "loginHistory") {
      const token = await googleAccessToken(env);
      const limit = Math.max(1, Math.min(Number(body.limit) || 100, 250));
      let cursor = null;
      if (body.pageToken) {
        try {
          const raw = atob(String(body.pageToken).replace(/-/g, "+").replace(/_/g, "/"));
          cursor = JSON.parse(raw);
          if (!cursor || typeof cursor.createdAt !== "string" || typeof cursor.name !== "string"
            || !cursor.name.includes("/loginEvents/") || !cursor.name.includes("/loginHistory/")) {
            throw new Error("Invalid cursor");
          }
        } catch {
          throw new Error("Login history page token is invalid");
        }
      }
      const structuredQuery = {
        from: [{ collectionId: "loginHistory", allDescendants: true }],
        orderBy: [
          { field: { fieldPath: "createdAt" }, direction: "DESCENDING" },
          { field: { fieldPath: "__name__" }, direction: "DESCENDING" }
        ],
        limit
      };
      if (cursor) {
        structuredQuery.startAt = {
          values: [
            { timestampValue: cursor.createdAt },
            { referenceValue: cursor.name }
          ],
          before: false
        };
      }
      const historyResponse = await fetch(
        FIRESTORE_BASE + "/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID)
          + "/databases/(default)/documents:runQuery",
        {
          method: "POST",
          headers: { authorization: "Bearer " + token, "content-type": "application/json" },
          body: JSON.stringify({ structuredQuery })
        }
      );
      const historyRows = await historyResponse.json().catch(() => ({}));
      if (!historyResponse.ok) throw new Error(historyRows.error?.message || "Login history query failed");
      const documents = (Array.isArray(historyRows) ? historyRows : [])
        .map(row => row.document).filter(document =>
          document?.name?.includes("/loginEvents/") && document?.name?.includes("/loginHistory/")
        );
      const events = documents.map(document => {
        const fields = document.fields || {};
        const parts = document.name.split("/");
        return {
          eventId: parts[parts.length - 1],
          uid: fields.uid?.stringValue || parts[parts.indexOf("loginEvents") + 1] || "",
          appKey: fields.appKey?.stringValue || "unknown",
          eventType: fields.eventType?.stringValue || "sign_in",
          createdAt: fields.createdAt?.timestampValue || null
        };
      });
      const lastDocument = documents.length === limit ? documents[documents.length - 1] : null;
      const nextPageToken = lastDocument?.fields?.createdAt?.timestampValue
        ? btoa(JSON.stringify({
            createdAt: lastDocument.fields.createdAt.timestampValue,
            name: lastDocument.name
          })).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_")
        : null;
      return json({ events, nextPageToken }, 200, allowedOrigin);
    }

    if (action === "list") {
      const token = await googleAccessToken(env);
      const pageToken = typeof body.pageToken === "string" ? body.pageToken : "";
      // Seven profile documents are fetched per Auth user; keep batches safely below Firestore batchGet limits.
      const limit = Math.max(1, Math.min(Number(body.limit) || 100, 100));
      const query = new URLSearchParams({ maxResults: String(limit) });
      if (pageToken) query.set("nextPageToken", pageToken);
      const result = await adminFetch("/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID)
        + "/accounts:batchGet?" + query.toString(), token);
      const statuses = await listAccountControlStates(env, token, result.users || []);
      const profileRoles = await getAccountProfileRoles(env, token, result.users || []);
      return json({
        users: (result.users || []).map(user => ({
          ...safeUser(user),
          roles: profileRoles.get(user.localId) || [],
          role: (profileRoles.get(user.localId) || [])[0] || safeUser(user).role,
          status: statuses.get(user.localId) === "active" && user.disabled
            ? "suspended"
            : (statuses.get(user.localId) || (user.disabled ? "suspended" : "active"))
        })),
        nextPageToken: result.nextPageToken || null
      }, 200, allowedOrigin || "*");
    }

    if (action === "sendPasswordReset") {
      const uid = String(body.uid || "");
      const email = String(body.email || "").trim().toLowerCase();
      if (!uid || uid === SUPER_ADMIN_UID || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error("Target account email is invalid or protected");
      }
      const token = await googleAccessToken(env);
      const target = await findAuthUserByUid(env.FIREBASE_PROJECT_ID, token, uid);
      if (!target || String(target.email || "").trim().toLowerCase() !== email) {
        throw new Error("Target account UID and email do not match");
      }
      const response = await fetch(AUTH_BASE + "/accounts:sendOobCode?key="
        + encodeURIComponent(env.FIREBASE_WEB_API_KEY), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestType: "PASSWORD_RESET", email })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error?.message || "Password reset email could not be sent");
      await audit(env, token, caller.localId, "password_reset_email_requested", uid, {
        emailDomain: email.split("@")[1] || ""
      });
      return json({ success: true, emailSent: true }, 200, allowedOrigin || "*");
    }

    if (action === "setStatus") {
      const uid = String(body.uid || "");
      const status = String(body.status || "");
      if (!uid || uid === SUPER_ADMIN_UID) throw new Error("Target UID is invalid or protected");
      if (!["active", "hold", "suspended"].includes(status)) throw new Error("Invalid account status");
      const token = await googleAccessToken(env);
      const disabled = status !== "active";
      const now = new Date().toISOString();
      const stateFields = {
        uid: firestoreString(uid),
        status: firestoreString(status),
        disabled: firestoreBoolean(disabled),
        updatedBy: firestoreString(caller.localId),
        updatedAt: firestoreTimestamp(now)
      };
      // For Hold/Suspend, revoke existing Firestore sessions first. If the
      // Auth update later fails, the account remains safely blocked by Rules.
      // For Restore, enable Auth first; a failed state write leaves Rules closed.
      if (disabled) {
        await writeFirestore(env, token, "accountControlStates", uid, stateFields);
      }
      const updated = await adminFetch("/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID)
        + "/accounts:update", token, {
          method: "POST",
          body: JSON.stringify({ localId: uid, disableUser: disabled })
        });
      if (!disabled) {
        await writeFirestore(env, token, "accountControlStates", uid, stateFields);
      }
      await audit(env, token, caller.localId, "account_status_changed", uid, { status, disabled });
      return json({ success: true, user: safeUser(updated) }, 200, allowedOrigin || "*");
    }

    if (action === "remove") {
      const uid = String(body.uid || "");
      if (!uid || uid === SUPER_ADMIN_UID) throw new Error("Target UID is invalid or protected");
      const token = await googleAccessToken(env);
      const target = await findAuthUserByUid(env.FIREBASE_PROJECT_ID, token, uid);
      if (!target) throw new Error("Account not found");
      const record = safeUser(target);
      const now = new Date().toISOString();
      // Revoke existing Firestore access before archiving or deleting Auth.
      // If a later operation fails, the account remains blocked by Firestore Rules.
      await writeFirestore(env, token, "accountControlStates", uid, {
        uid: firestoreString(uid),
        status: firestoreString("suspended"),
        disabled: firestoreBoolean(true),
        updatedBy: firestoreString(caller.localId),
        updatedAt: firestoreTimestamp(now)
      });
      await writeFirestore(env, token, "accountControlArchives", uid, {
        ...Object.fromEntries(Object.entries(record).map(([key, value]) => [key, firestoreString(value ?? "")])),
        archivedAt: firestoreTimestamp(now),
        archivedBy: firestoreString(caller.localId),
        retentionNote: firestoreString("Auth account removed; business/order/payment/SOS records are not cascade-deleted.")
      });
      // Record intent before the destructive Auth operation. Only write the
      // completed event after Firebase confirms that the Auth identity is gone.
      await audit(env, token, caller.localId, "auth_account_removal_requested", uid, { preservedRecords: true });
      await adminFetch("/projects/" + encodeURIComponent(env.FIREBASE_PROJECT_ID)
        + "/accounts:delete", token, {
          method: "POST",
          body: JSON.stringify({ localId: uid })
        });
      await audit(env, token, caller.localId, "auth_account_removed_archived", uid, { preservedRecords: true });
      return json({ success: true, archived: true }, 200, allowedOrigin || "*");
    }

    return json({ error: "Unsupported action" }, 400, allowedOrigin || "*");
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed";
    const status = error?.status || (message === "Authentication required" || message === "Super Admin access denied" ? 403 : 400);
    if ([401, 403, 429, 503].includes(status)) {
      // Structured security telemetry deliberately excludes IP, UID, email, phone and tokens.
      console.warn(JSON.stringify({
        event: "security_request_rejected",
        status,
        action: actionLabel,
        rayId: request.headers.get("cf-ray") || null,
        at: new Date().toISOString()
      }));
    }
    return json({ error: message }, status, allowedOrigin || "*");
  }
}

export default { fetch: handle };
