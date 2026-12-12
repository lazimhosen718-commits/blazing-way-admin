# BLAZING-WAY Cloudflare Free routing gateway (pre-production)

This is a $0-tier candidate for authenticated road-distance checks. It does **not** create orders, write Firestore, assign riders, or authorize payments. Do not connect it to customer booking as a production trust boundary yet.

## Why this is only a first step

- Verifies Firebase ID tokens against Google's published Firebase Auth signing certificates and validates project, issuer, expiry, issued-at, auth-time, and UID claims.
- Computes road distance from coordinates on the Worker; ignores any client-supplied distance.
- Allows exactly 200.000 km; rejects anything above 200 km.
- Fails closed when routing is unavailable.
- Restricts browser CORS to the configured GitHub Pages origin.
- It returns `authoritativeBooking: false` intentionally. Firestore Rules cannot verify this HTTP response, so the browser must not use it as proof of an allowed booking.
- It does not verify market polygons/registry, service toggles, rider eligibility, provider status, emergency stop, or dispatch races.
- OSRM's public demo endpoint is best-effort and has no production SLA.

## Free plan constraints

Cloudflare's documented Workers Free allowance currently lists 100,000 requests/day and 10 ms CPU per invocation. Limits can change. The Worker has not been deployed, and no account or billing settings were changed.

## Owner setup (only after reviewing)

1. Create a Cloudflare account and confirm Workers Free is selected; do not add a payment method or upgrade.
2. From this folder, install Wrangler locally and authenticate with your own Cloudflare account.
3. Deploy with `npx wrangler deploy`.
4. Set `FIREBASE_PROJECT_ID=blazing-way` and `ALLOWED_ORIGIN` to the exact customer-app origin in the Cloudflare Worker settings.
5. Test `GET /health`, then authenticated `POST /v1/route-check`.
6. Do not expose a live booking button based on this endpoint alone. A subsequent trusted Firestore transaction adapter is required.

No Firebase service-account key, private key, or user credential belongs in this repository or browser code.

## Validation

The gateway has a Node.js test suite for the inclusive 200 km boundary, invalid coordinates, ignored client distance, and fail-closed routing errors. GitHub Actions runs syntax checks and these tests on subsequent changes.
