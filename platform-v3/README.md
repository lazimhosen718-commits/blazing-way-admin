# BLAZING-WAY Platform V3 — Clean Foundation

Status: isolated, non-production foundation. This version is deliberately separate from the current application and does not read or write Firebase production data.

## Principles
- New contracts and modules are the source of truth for V3; legacy implementation is not imported.
- Existing customer/provider identities, bookings, balances, deposits, payouts and financial history are preserved unchanged.
- V3 starts with new versioned collection namespaces. No production writes, deployment, migration, or cutover is included.
- Currency is represented as integer minor units (BDT poisha: 100 = ৳1); never use floating-point money.
- Financial records are immutable balanced journal transactions. A balance is derived from posted ledger entries, never trusted from a client.
- Every market-sensitive record carries a server-validated country/service/area tuple.
- GPS accuracy is separate from route distance: location fixes with accuracy greater than 100 metres are rejected; 100 metres or better is accepted. Server-side verified active polygons determine service area. Coordinates are not retained by this core.
- Ride, Food, Bike, Car and SOS route distance is capped at 200 km inclusively: exactly 200 km is allowed; only routes greater than 200 km are blocked. Dispatch must call the trusted-distance guard before accepting an order.
- Admin scope is checked on every operation; client-provided role/scope is not authoritative.
- Migration is additive and reversible: inventory → snapshot → reconcile → shadow-read → explicit approval → controlled cutover. Legacy records remain read-only and retained.

## V3 namespace proposal
Use top-level Firestore collections with explicit version suffixes:
- `marketRegistryV3`
- `providerProfilesV3`
- `adminPrincipalsV3`
- `walletAccountsV3`
- `financialJournalV3`
- `depositRequestsV3`
- `payoutRequestsV3`
- `auditEventsV3`
- `migrationBatchesV3`

These are schema names only; no collection is created by this repository change.

## Core contracts
- `core.mjs`: market tuples, exact admin scope, verified GPS polygon matching, balanced journal validation and safe migration gate.
- `workflows.mjs`: ride/food/parcel/delivery dispatch eligibility, inclusive 200 km route-distance guard, state transitions, OTP completion, ride commission split, food acceptance fees, deposit and payout state checks.
- `firestore.rules`: deny-by-default candidate rules for V3 collections. This is not wired to `firebase.json` and is not deployed.
- `ADMIN-CONSOLE-INTEGRATION.md`: server API contract for future dashboard/app connection.
- `RELEASE-BLOCKERS.md`: evidence required before production launch.

All domain modules are pure Node.js: no Firebase dependency, network, clock or production I/O. Run the full isolated suite with `node --test platform-v3/*.test.mjs`.

## Run tests
```sh
node --test platform-v3/*.test.mjs
```

## Not production-ready
The core does not implement Firebase adapters, Firestore Rules, authentication, payment-provider integration, SMS/OTP, device attestation, GIS source verification, or release APK signing. Those must be separately implemented and tested before launch. Firebase Spark Free does not provide a basis to promise scheduled payouts or scheduler-based automation.
