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
- A market is the tuple `countryCode + serviceCode + areaId` for scoped administration and accounting.
- GPS dispatch for Ride, Food, Bike Ride, Car Ride and SOS does not require a fixed service area or area ID.
- Every scoped admin operation remains authorized server-side; Super Admin is the only global-scope principal.
- Bike Ride requests go only to approved online Bike Drivers; Car Ride requests go only to approved online Car Drivers.
- Food and SOS requests may go to approved online Bike Drivers, Car Drivers, General Riders, Food Riders and Parcel Riders.
- All five request types use a maximum 200,000 metre GPS radius and closest-first ranking. Providers beyond 200 km are excluded.
- Each provider receives a 30-second offer window; on timeout the next closest eligible provider is offered the request. Acceptance stops the sequence.
- Provider GPS must be fresh (at most 120 seconds old) and accurate within 100 metres. Customer GPS must also be fresh and accurate within 100 metres.
- Ride completion requires passenger OTP; Food delivery completion requires customer OTP.
- Ride commission: 5% total, split 2.5% driver incentive and 2.5% platform income; customer discount 2.5% is report-only.
- Food fees are fixed ৳1 merchant accepted-order fee and ৳1 food-rider accepted-delivery fee; no 5% food commission.

## Local tests
Run from repository root:
```sh
node --test platform-v3/*.test.js
```

This foundation is a domain kernel only. A trusted backend must atomically persist dispatch state, re-check current online/GPS/request status before each offer, send push notifications and trigger the 30-second timeout transition. It is not yet wired to production Firebase or live app traffic. GPS distance is straight-line distance; road distance can differ.
