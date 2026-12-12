# BLAZING-WAY Cloudflare Free routing gateway (pre-production)

This is a $0-tier candidate for authenticated road-distance checks. It does **not** create orders, write Firestore, assign riders, or authorize payments. Do not connect it to customer booking as a production trust boundary yet.

## GitHub-connected Cloudflare setup

Use the existing repository `lazimhosen718-commits/blazing-way-admin` and branch `platform/v3-clean-foundation`.

- Project / Worker name: `blazing-way-routing-gateway`
- Root directory: `/`
- Build command: leave blank
- Deploy command: `npx wrangler deploy --config cloudflare-worker/wrangler.toml`
- Preview command: leave blank unless Cloudflare requires a value
- Keep the account on Workers Free. Do not add a payment method or upgrade.
- Do not create or paste API tokens into repository files, build variables, or chat.

After deployment, verify `GET /health` returns `mode: "routing-gateway-only"` and `dispatchEnabled: false`. The Worker URL and live deployment must be confirmed in the Cloudflare dashboard; a GitHub CI pass is not a deployment.

## Security and functional boundary

- Verifies Firebase ID tokens against Google's published Firebase Auth signing certificates and validates project, issuer, expiry, issued-at, auth-time, and UID claims.
- Computes road distance from coordinates on the Worker; ignores any client-supplied distance.
- Allows exactly 200.000 km; rejects anything above 200 km.
- Fails closed when routing is unavailable.
- Restricts browser CORS to the configured GitHub Pages origin.
- It returns `authoritativeBooking: false` intentionally. Firestore Rules cannot verify this HTTP response, so the browser must not use it as proof of an allowed booking.
- It does not verify market polygons/registry, service toggles, rider eligibility, provider status, emergency stop, or dispatch races.
- OSRM's public demo endpoint is best-effort and has no production SLA.

## Free plan constraints

Cloudflare Workers Free has usage limits that may change; check the current dashboard limits before relying on capacity. The Worker is not deployed until its deployment is explicitly confirmed in Cloudflare.

## Validation

The Node.js test suite covers the inclusive 200 km boundary, invalid coordinates, ignored client distance, fail-closed routing errors, bearer-token rejection, unknown paths, and CORS origin/preflight enforcement (including rejecting disallowed preflight origins). GitHub Actions runs syntax checks and these tests. The latest checked PR head passed the Cloudflare Worker, V3 clean foundation, Firestore Rules, and Cloud Functions workflows. Passing tests do not deploy the Worker.

No Firebase service-account key, private key, or user credential belongs in this repository or browser code. A trusted Firestore transaction/dispatch adapter is still required before any live booking can rely on this route check.
