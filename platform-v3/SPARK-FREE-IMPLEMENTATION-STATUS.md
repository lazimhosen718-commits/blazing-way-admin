# BLAZING-WAY — Spark Free implementation status

Reviewed: 2026-12-12
Branch: `platform/v3-clean-foundation`
Release status: NOT LIVE / NOT GLOBAL-LAUNCH READY

## Owner cost constraint

- Keep Firebase on Spark Free.
- Do not enable Blaze, attach a payment card, deploy Cloud Functions, or enable a paid Google Cloud API.
- Do not introduce a service with a required paid plan.
- GitHub Actions validation and local Firebase Emulator tests are not production deployment.

## GPS and route policy

- GPS coordinates must be valid latitude/longitude values.
- GPS accuracy has no upper threshold. A valid, finite, non-negative accuracy value is accepted; accuracy is not route distance.
- Ride/Bike/Car, Food, and SOS route limit is 200 km inclusive.
- Exactly 200 km is allowed; a route above 200 km must be rejected.
- Route distance must be calculated from trusted pickup and destination coordinates by a trusted backend. Never trust a client-supplied distance or fare.
- The current `functions/route-distance.js` resolver uses the public OSRM routing endpoint. It is covered by unit tests and fails closed on missing/invalid route responses, but this public endpoint has no production availability or SLA guarantee.

## What is validated in this repository

- Cloud Functions source syntax and unit tests pass in GitHub Actions.
- The Admin Scope emulator workflow passes.
- V3 domain-core and Firestore Rules workflows pass.
- Ride booking source calculates road distance server-side and rejects routes above 200 km.
- Food order source resolves Merchant GPS and Customer delivery GPS server-side and rechecks the stored route limit at merchant acceptance, rider assignment, and rider acceptance.
- GPS accuracy upper caps have been removed from the relevant customer/provider validation paths.

These results validate repository code and emulator behavior only. They do not mean Cloud Functions are deployed or callable in the live Firebase Spark project.

## Spark Free production boundary

Firebase Spark Free cannot deploy Cloud Functions. A static GitHub Pages page or browser JavaScript is not a trusted replacement for privileged backend logic. Firestore Rules can validate identity, ownership, fields, and document shape, but cannot call a road-routing service or securely calculate an authoritative road route.

Therefore:
- Do not show Ride/Food/SOS as live-dispatched based only on a client-side route calculation.
- Do not allow client writes to trigger rider assignment, wallet movement, payout, OTP completion, or payment settlement.
- Keep emergency/SOS intake as unverified and non-dispatched until a trusted, no-cost backend architecture is selected, implemented, security-tested, and deployed.
- Do not weaken security to make a feature appear functional.

## Remaining work before a $0 production launch

1. Select and verify a genuinely free backend that can securely validate Firebase user identity, call routing, and perform trusted Firestore writes without Firebase Blaze or a paid API. Confirm the free-tier limits and operational constraints first.
2. Add an authenticated backend adapter for Ride, Food, and SOS; never put service-account credentials or signing secrets in browser code or GitHub.
3. Add SOS destination coordinates, server-side route resolution, eligible-provider matching, participant-only location/contact access, cancellation, audit trail, and emergency stop behavior.
4. Add end-to-end emulator/security tests for route boundary (200.000 km allowed; >200 km denied), spoofed client distance, stale GPS, provider role, market scope, and dispatch races.
5. Run real-device tests and verify Firestore Rules/Indexes are published manually by the owner.
6. Only then consider enabling customer-facing live service status. Keep this PR Draft and do not merge/deploy before all release gates pass.

## Cost and release promise

No paid plan, card, or paid API is required for the repository changes and CI tests already performed. A secure live dispatch backend is not yet established under the Spark Free constraint. Do not claim that BLAZING-WAY is fully live or globally ready until the remaining gates above pass.
