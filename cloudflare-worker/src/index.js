import { resolveRoadDistanceKm } from "./route.js";

const FIREBASE_CERT_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
let certCache = { expiresAt: 0, certs: null };

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders }
  });
}

function base64UrlToBytes(value) {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

function decodePart(value) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(value)));
}

async function getFirebaseCerts(fetchImpl = fetch) {
  if (certCache.certs && certCache.expiresAt > Date.now()) return certCache.certs;
  const response = await fetchImpl(FIREBASE_CERT_URL, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error("Firebase signing certificates unavailable");
  const certs = await response.json();
  const cacheControl = response.headers.get("cache-control") || "";
  const maxAge = Number(cacheControl.match(/max-age=(\d+)/i)?.[1] || 300);
  certCache = { certs, expiresAt: Date.now() + Math.max(60, Math.min(maxAge, 3600)) * 1000 };
  return certs;
}

export async function verifyFirebaseIdToken(token, projectId, fetchImpl = fetch) {
  if (typeof token !== "string" || token.length > 8192) throw new Error("Missing or invalid bearer token");
  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Malformed Firebase ID token");
  const header = decodePart(parts[0]);
  const claims = decodePart(parts[1]);
  if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("Unsupported token signature");
  const now = Math.floor(Date.now() / 1000);
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}`
    || typeof claims.sub !== "string" || !claims.sub || claims.sub.length > 128
    || !Number.isFinite(claims.exp) || claims.exp <= now
    || !Number.isFinite(claims.iat) || claims.iat > now
    || !Number.isFinite(claims.auth_time) || claims.auth_time > now) {
    throw new Error("Firebase ID token claims rejected");
  }
  const certs = await getFirebaseCerts(fetchImpl);
  const pem = certs[header.kid];
  if (typeof pem !== "string") throw new Error("Unknown Firebase signing key");
  const body = pem.replace(/-----BEGIN CERTIFICATE-----|-----END CERTIFICATE-----|\s/g, "");
  const der = Uint8Array.from(atob(body), c => c.charCodeAt(0));
  const cert = await crypto.subtle.importKey("spki", await extractSpki(der), {
    name: "RSASSA-PKCS1-v1_5", hash: "SHA-256"
  }, false, ["verify"]);
  const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cert, base64UrlToBytes(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
  if (!valid) throw new Error("Firebase ID token signature rejected");
  return { uid: claims.sub, claims };
}

async function extractSpki(certificateDer) {
  let offset = 0;
  const readTlv = () => {
    const start = offset;
    const tag = certificateDer[offset++];
    const firstLength = certificateDer[offset++];
    let length = firstLength;
    if (firstLength & 0x80) {
      const count = firstLength & 0x7f;
      if (!count || count > 4) throw new Error("Invalid DER length");
      length = 0;
      for (let i = 0; i < count; i++) length = length * 256 + certificateDer[offset++];
    }
    const contentStart = offset;
    const end = contentStart + length;
    if (end > certificateDer.length) throw new Error("Truncated certificate DER");
    return { tag, start, contentStart, end, length };
  };
  const outer = readTlv();
  if (outer.tag !== 0x30) throw new Error("Invalid certificate sequence");
  offset = outer.contentStart;
  const tbs = readTlv();
  if (tbs.tag !== 0x30) throw new Error("Invalid TBSCertificate");
  offset = tbs.contentStart;
  if (certificateDer[offset] === 0xa0) {
    const version = readTlv();
    offset = version.end;
  }
  // serialNumber, signature, issuer, validity, subject
  for (let i = 0; i < 5; i++) {
    const field = readTlv();
    offset = field.end;
  }
  const spki = readTlv();
  if (spki.tag !== 0x30 || spki.end > tbs.end) throw new Error("Invalid certificate public key");
  return certificateDer.slice(spki.start, spki.end);
}

function corsHeaders(origin, allowedOrigin) {
  if (!origin || origin !== allowedOrigin) return {};
  return { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "authorization, content-type", "vary": "Origin" };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("origin");
    const cors = corsHeaders(origin, env.ALLOWED_ORIGIN);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (origin && !Object.keys(cors).length) return json({ error: "origin-not-allowed" }, 403);
    const url = new URL(request.url);
    if (url.pathname === "/health" && request.method === "GET") return json({ ok: true, mode: "routing-gateway-only", dispatchEnabled: false }, 200, cors);
    if (url.pathname !== "/v1/route-check" || request.method !== "POST") return json({ error: "not-found" }, 404, cors);
    const authorization = request.headers.get("authorization") || "";
    const match = authorization.match(/^Bearer (.+)$/i);
    if (!match) return json({ error: "unauthorized" }, 401, cors);
    try {
      await verifyFirebaseIdToken(match[1], env.FIREBASE_PROJECT_ID);
    } catch {
      return json({ error: "unauthorized" }, 401, cors);
    }
    let body;
    try { body = await request.json(); } catch { return json({ error: "invalid-json" }, 400, cors); }
    try {
      const distanceKm = await resolveRoadDistanceKm(body?.pickup, body?.destination, fetch, env.ROUTING_BASE_URL);
      return json({ ok: true, distanceKm, maxDistanceKm: 200, inclusiveLimit: true, authoritativeBooking: false }, 200, cors);
    } catch (error) {
      if (error.code === "route-too-long") return json({ error: "route-too-long", maxDistanceKm: 200, distanceKm: error.distanceKm }, 422, cors);
      if (error.code === "invalid-coordinates") return json({ error: "invalid-coordinates" }, 400, cors);
      return json({ error: "route-unavailable" }, 503, cors);
    }
  }
};
