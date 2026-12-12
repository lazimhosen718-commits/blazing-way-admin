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
  // X.509 certificate SubjectPublicKeyInfo is the first SEQUENCE after TBSCertificate fields.
  // A minimal DER reader avoids shipping a Node-only crypto dependency to Workers.
  let offset = 0;
  const readLength = () => {
    const first = certificateDer[offset++];
    if (first < 128) return first;
    const count = first & 0x7f;
    let length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + certificateDer[offset++];
    return length;
  };
  if (certificateDer[offset++] !== 0x30) throw new Error("Invalid certificate DER");
  readLength();
  if (certificateDer[offset++] !== 0x30) throw new Error("Invalid certificate TBS");
  const tbsLength = readLength();
  const tbsEnd = offset + tbsLength;
  if (certificateDer[offset] === 0xa0) { offset++; offset += readLength(); }
  // serial, signature, issuer, validity, subject
  for (let i = 0; i < 5; i++) { offset++; offset += readLength(); }
  if (certificateDer[offset++] !== 0x30) throw new Error("Invalid certificate public key");
  const spkiLength = readLength();
  const start = offset - 2 - (spkiLength >= 128 ? (spkiLength < 256 ? 1 : 2) : 0);
  // Re-scan the SPKI tag/length start to preserve its complete DER encoding.
  let p = offset;
  let lengthBytes = 0;
  let firstLength = certificateDer[p - 1];
  if (firstLength >= 128) lengthBytes = firstLength & 0x7f;
  const spkiStart = p - 2 - lengthBytes;
  const spkiEnd = offset + spkiLength;
  if (spkiEnd > tbsEnd) throw new Error("Invalid certificate public key length");
  return certificateDer.slice(spkiStart, spkiEnd);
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
