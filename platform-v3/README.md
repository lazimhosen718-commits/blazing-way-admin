# BLAZING-WAY Platform V3 Foundation

This is a clean, isolated foundation. It does not import or call the legacy Firebase modules and is not wired to production traffic.

## Boundaries
- New source-of-truth namespace: `platformV3`.
- Legacy records remain untouched and read-only until a separately approved, reconciled migration.
- No production Firestore writes, Rules deployment, Functions deployment, PR merge, payment, or payout is performed here.
- All money is represented as integer minor units (for BDT, poisha); floating-point currency is forbidden.
- A financial event is an immutable, balanced journal transaction with a stable idempotency key.
- Market attribution is supplied by a trusted server-side business event, never by a client-selected market or a wallet's current GPS.
- GPS coordinates are transient eligibility input; do not persist raw coordinates in provider profiles by default.

## V3 collection namespace
Use Firestore collections only after security review and emulator validation:
- `platformV3/marketRegistry/areas/{areaId}`
- `platformV3/providerProfiles/{uid}`
- `platformV3/adminPrincipals/{uid}`
- `platformV3/ledgerTransactions/{transactionId}`
- `platformV3/walletAccounts/{accountId}`
- `platformV3/depositRequests/{requestId}`
- `platformV3/payoutRequests/{requestId}`
- `platformV3/auditEvents/{eventId}`

The above are logical collection paths; deployment-specific Firestore path layout must be finalized before implementation.

## Initial domain invariants
- A market is the tuple `countryCode + serviceCode + areaId`.
- Every scoped admin operation must be authorized server-side against all three dimensions.
- Super Admin is the only global-scope principal.
- Ride acceptance: approved Bike Driver accepts Bike; approved Car Driver accepts Car. Other provider classes cannot accept passenger rides.
- Delivery acceptance is separately permissioned for eligible approved delivery providers.
- Ride commission: 5% total, split 2.5% driver incentive and 2.5% platform income; customer discount 2.5% is report-only.
- Food fees are fixed ৳1 merchant accepted-order fee and ৳1 food-rider accepted-delivery fee; no 5% food commission.

## Local tests
Run from repository root:
```sh
node --test platform-v3/*.test.js
```

This foundation is a domain kernel only. It is not a payment processor, geospatial polygon engine, Firebase adapter, or production security boundary.


## SOS and Food GPS dispatch

- SOS and Food Delivery use a 20,000 metre GPS search radius; there is no fixed area-ID restriction for nearby dispatch.
- Eligible providers must be approved, online, have a recent GPS fix (at most 120 seconds old), and GPS accuracy of 100 metres or better.
- Candidates are ranked by straight-line GPS distance. The closest provider receives the first offer.
- Each offer has a 30-second response window. If it expires without acceptance, the server advances to the next closest candidate. Acceptance closes the dispatch.
- This is a deterministic dispatch policy/state machine. A trusted backend must persist the dispatch atomically and trigger `advanceSequentialDispatch` when an offer expires; the pure core does not itself send push notifications or run a timer.
- Routing/road distance may differ from straight-line GPS distance. Revalidate provider online status, location freshness, and request state before each offer.
