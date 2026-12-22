const JWKS_URL = "https://firebaseappcheck.googleapis.com/v1/jwks";
const MAX_CLOCK_SKEW_SECONDS = 60;
const jwksCaches = new WeakMap();

function decodeBase64Url(value) {
  const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  return Uint8Array.from(atob(padded), char => char.charCodeAt(0));
}

function decodeJsonSegment(segment) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(segment)));
}

async function getJwks(fetchImpl, nowMs) {
  const cached = jwksCaches.get(fetchImpl);
  if (cached && nowMs < cached.until) return cached.data;
  let response;
  let data;
  try {
    response = await fetchImpl(JWKS_URL, { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error("JWKS endpoint returned a non-success response");
    data = await response.json();
  } catch {
    const error = new Error("Firebase App Check signing keys are unavailable");
    error.status = 503;
    throw error;
  }
  if (!Array.isArray(data?.keys) || data.keys.length === 0
    || data.keys.some(key => !key || typeof key.kid !== "string" || key.kty !== "RSA"
      || key.use !== "sig" || typeof key.n !== "string" || typeof key.e !== "string")) {
    const error = new Error("Firebase App Check signing keys are invalid");
    error.status = 503;
    throw error;
  }
  const cacheControl = response.headers?.get?.("cache-control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] || 3600);
  jwksCaches.set(fetchImpl, {
    data,
    until: nowMs + Math.min(Math.max(maxAge, 60), 21600) * 1000
  });
  return data;
}

export async function verifyFirebaseAppCheckToken(token, options = {}) {
  const projectNumber = String(options.projectNumber || "");
  const projectId = String(options.projectId || "");
  const allowedAppIds = new Set((options.allowedAppIds || []).map(String).filter(Boolean));
  const fetchImpl = options.fetchImpl || fetch;
  const nowSeconds = Number.isSafeInteger(options.nowSeconds)
    ? options.nowSeconds : Math.floor(Date.now() / 1000);
  const nowMs = nowSeconds * 1000;

  if (!/^\d+$/.test(projectNumber) || !projectId || allowedAppIds.size === 0) {
    const error = new Error("Firebase App Check verification is not configured");
    error.status = 503;
    throw error;
  }
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || parts.some(part => !part)) {
    const error = new Error("Firebase App Check token is missing or malformed");
    error.status = 401;
    throw error;
  }

  let header;
  let claims;
  try {
    header = decodeJsonSegment(parts[0]);
    claims = decodeJsonSegment(parts[1]);
  } catch {
    const error = new Error("Firebase App Check token claims are malformed");
    error.status = 401;
    throw error;
  }
  if (header.alg !== "RS256" || header.typ !== "JWT" || typeof header.kid !== "string") {
    const error = new Error("Firebase App Check token header is invalid");
    error.status = 401;
    throw error;
  }

  const jwks = await getJwks(fetchImpl, nowMs);
  const jwk = jwks.keys.find(key => key.kid === header.kid && key.kty === "RSA" && key.use === "sig");
  if (!jwk) {
    jwksCaches.delete(fetchImpl);
    const refreshed = await getJwks(fetchImpl, nowMs);
    const refreshedKey = refreshed.keys.find(key => key.kid === header.kid && key.kty === "RSA" && key.use === "sig");
    if (!refreshedKey) {
      const error = new Error("Firebase App Check signing key was not found");
      error.status = 401;
      throw error;
    }
    return verifySignatureAndClaims(parts, header, claims, refreshedKey, {
      projectNumber, projectId, allowedAppIds, nowSeconds
    });
  }
  return verifySignatureAndClaims(parts, header, claims, jwk, {
    projectNumber, projectId, allowedAppIds, nowSeconds
  });
}

async function verifySignatureAndClaims(parts, header, claims, jwk, context) {
  const { projectNumber, projectId, allowedAppIds, nowSeconds } = context;
  let validSignature = false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]
    );
    validSignature = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5", key, decodeBase64Url(parts[2]),
      new TextEncoder().encode(parts[0] + "." + parts[1])
    );
  } catch {
    validSignature = false;
  }
  if (!validSignature) {
    const error = new Error("Firebase App Check token signature is invalid");
    error.status = 401;
    throw error;
  }

  const expectedIssuer = "https://firebaseappcheck.googleapis.com/" + projectNumber;
  const expectedAudiences = new Set(["projects/" + projectNumber, projectId]);
  const audience = Array.isArray(claims.aud) ? claims.aud : [];
  if (claims.iss !== expectedIssuer
    || !audience.some(value => expectedAudiences.has(value))
    || !Number.isSafeInteger(claims.exp) || claims.exp <= nowSeconds
    || !Number.isSafeInteger(claims.iat) || claims.iat > nowSeconds + MAX_CLOCK_SKEW_SECONDS
    || (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf)
      || claims.nbf > nowSeconds + MAX_CLOCK_SKEW_SECONDS))
    || typeof claims.sub !== "string" || !allowedAppIds.has(claims.sub)) {
    const error = new Error("Firebase App Check token claims are not authorized");
    error.status = 401;
    throw error;
  }
  return { appId: claims.sub, issuedAt: claims.iat, expiresAt: claims.exp };
}
