# BLAZING-WAY SOS Security Status

Audit date: 2026-12-26
Branch: `security/ride-sos-response`
Pull request: #12 (Draft; not merged)

## Code present in this branch

- Public SOS and private Ride SOS creation are Callable Function paths; direct client Firestore creates are denied by Rules.
- Public SOS validates the signed-in Customer profile, profile phone, GPS coordinates and trusted Country/Service/Area registry before server-stamping market metadata.
- Ride SOS validates the Customer's own Ride, accepted/in-progress lifecycle, assigned approved Bike/Car driver, profile phone and GPS values.
- Ride SOS re-reads the Ride, Customer, existing SOS record and assigned Driver in one Firestore transaction before creating the alert. This prevents stale pre-transaction reads from creating an alert after a Ride state/assignment change and prevents duplicate per-Ride alerts.
- SOS GPS accuracy accepts any finite non-negative numeric value; no arbitrary accuracy cutoff is applied.
- Customer may cancel their own open/acknowledged alert. Only the assigned approved driver may acknowledge and resolve. Customer identity, phone, GPS, driver assignment and creation time remain immutable.
- Privacy boundary: Public SOS is visible only to its owner and active Support Admins whose trusted Country/Service/Area scope matches; Super Admin and other Admin roles have no direct read access to Public SOS intake. Private Ride SOS is visible to its Customer, assigned approved Bike/Car Driver, and Super Admin for read-only oversight. Super Admin cannot change SOS lifecycle status; other Admin roles have no direct private Ride SOS access. No Super Admin browser inbox subscribes to raw SOS intake.
- Policy unit tests cover Customer ownership, active Ride states, approved Bike/Car driver eligibility, rejection of unapproved/Food/Parcel drivers, and SOS rate-limit boundaries.
- Public SOS and Ride SOS now share an atomic per-Customer rate limit: at most 5 accepted SOS submissions per rolling 10-minute window. The counter is updated in the same Firestore transaction as SOS creation; Firestore's default-deny rule blocks direct client access to `sosRateLimits`.
- Rate limiting is a spam/abuse control, not a substitute for staffed emergency response; users who hit the limit must still be able to contact Support through an independent verified channel.

## Privacy hardening in this revision

- Removed Super Admin direct-read access from `publicSosRequests`; Public SOS remains limited to its owner and correctly scoped Support Admins.
- Added read-only Super Admin access to `rideSosAlerts` for private Ride SOS oversight. Super Admin cannot update lifecycle status or delete alerts; other Admin roles remain denied.
- Removed Super Admin dashboard subscriptions to raw Public SOS and private Ride SOS collections; the Support Admin SOS inbox remains scope-filtered.
- Added Firestore Emulator assertions for Customer/assigned approved Driver access, Super Admin read-only oversight, and denied unauthorized lifecycle updates.
- This change does not create a Super Admin raw SOS inbox; any future oversight UI must be separately reviewed and purpose-limited.

## CI status

The latest PR head `2d7c6ebfe47cde9c40d4700a1b554663f5cccc13` completed all five required pull-request workflows successfully (run IDs `51979466045`, `51979466064`, `51979466231`, `51979466044`, `51979466111`):
- Cloud Functions validation — SUCCESS
- Admin Scope validation — SUCCESS
- Customer/Admin Dashboard JavaScript validation — SUCCESS
- Firestore Rules Security Tests — SUCCESS
- Firestore Rules validation — SUCCESS

The latest head also aligns the emulator fixtures with the approved assigned-driver path and Super Admin read-only oversight. The 63-test Firestore Rules Emulator suite and Firestore Rules/index validation both passed. These CI results prove repository checks only, not deployment or live end-to-end readiness.

## Not deployed / not live-verified

- Firebase Callable Functions are not deployed. The current Spark-only / $0 constraint prevents assuming a deployable Cloud Functions runtime.
- Firestore Rules and indexes in this branch are not published to the live Firebase project.
- The active Country/Service/Area registry is not configured and verified against a real service area.
- No real Customer → Support Team → assigned Driver SOS end-to-end device test has been completed.
- Staffed Support coverage, escalation/response time and operational readiness have not been verified.
- No production SOS service may be advertised or activated based only on this repository code or CI.

## Release gates

1. Select and security-review a Spark-compatible trusted backend before enabling SOS. The current Callable Functions implementation is still not deployed; the rate-limit code is not active in production. Never expose a service-account private key to browser/APK clients or open direct Firestore writes to bypass the callable boundary.
2. Configure a least-privilege server credential only in the chosen backend's secret store; verify token validation, App Check, origin, rate limiting, audit logging and Firestore transaction behavior.
3. Configure and verify real Country/Service/Area registry records and keep unapproved markets inactive.
4. Publish Rules/indexes only after review and owner approval.
5. Run emulator tests and real-device end-to-end tests with Customer, assigned approved Driver and Support/Super Admin accounts.
6. Confirm staffed support operations, escalation and incident response before any public launch.

No PR merge, Firebase Rules/index publication, billing-plan change or production deployment is authorized by this status document.

## Verified-phone enforcement and latest CI — 26 Dec 2026

- Both `createPublicSosRequest` and `createRideSosAlert` now require the Firebase Authentication ID-token `phone_number` claim and compare its normalized value with the Customer Profile phone.
- Public SOS also compares the submitted contact number with that same verified canonical number; Ride SOS stores the canonical verified number rather than a client-supplied value.
- Bangladesh local `01XXXXXXXXX`, `8801XXXXXXXXX`, and E.164 `+...` values are normalized before comparison. Missing, invalid or mismatched values fail closed.
- Unit tests cover local/international normalization and missing/invalid/mismatched verified numbers.
- Latest branch head: `92e7c546b1b3eafe61697acb03b74d37406d271d`. All five PR workflows completed successfully: Cloud Functions (51980144454), Admin Scope (51980144424), Customer/Admin JavaScript (51980144539), Firestore Rules Security Tests (51980144392), and Firestore Rules Validation (51980144461).
- These are repository CI results only. Existing accounts without a Firebase Auth verified phone claim cannot submit SOS until phone verification is completed. No live Firebase deployment, Rules/index publication, merge, billing change, or production activation has occurred.

## Registry / payment exclusion audit — 26 Dec 2026

- Audited `functions/country-registry.js` and its unit tests on this branch.
- The current country activation policy requires all six launch gates, including `payments: true`, a configured OTP provider reference, and at least one active payment method in the country's currency. The same payment readiness requirement is enforced again when resolving a GPS point to an active service area.
- This is a real dependency for market activation, not merely a missing registry document. With the BLAZING-WAY Payment System excluded, do not invent an active payment method or mark the payment gate complete just to activate Ride/SOS.
- No Bangladesh country/area has been activated by this audit. No boundary polygon, OTP secret reference, compliance approval, staffed support coverage, or payment method was fabricated.
- Decision required before registry activation: confirm whether non-wallet services may launch with cash/manual settlement while BLAZING-WAY Pay remains disabled. If yes, the registry policy needs a reviewed separation between service-operational launch gates and optional platform-payment readiness, plus regression tests proving that disabling B-W Pay does not expose wallet/withdrawal/payment APIs. If no, keep market services and SOS disabled until a real payment method is approved.
- This audit makes no code-policy change because either choice changes service launch and settlement behavior. It preserves fail-closed behavior until the owner decision and supporting tests are available.

## Payment activation audit — 26 Dec 2026 (owner requested Payment switch)

- Audited the current `functions/index.js` payment-related paths. There is no configured payment-gateway adapter or verified merchant-provider integration in this branch.
- Ride completion currently credits passenger refunds and driver earnings into Firestore wallet balances and writes a ledger entry. These are internal accounting writes; they do not prove that the customer payment was collected or that funds are held/settled by a regulated provider.
- `requestWalletWithdrawal` debits an internal wallet and creates a pending withdrawal request. It explicitly does not transfer funds; an administrator must manually review and pay through a provider. `setDriverPayoutPreference` only stores a payout preference. No provider transfer API is implemented.
- The current withdrawal request accepts payout account details in the callable payload and stores them in Firestore. Before enabling it for production, review data minimization, encryption/access controls, retention, fraud checks, approval separation, idempotency and audit trail.
- The Country Registry requires an active payment method and a completed `payments` launch gate, but the repo does not currently prove that a real provider is configured. Do not mark a provider active using a placeholder or switch on real money movement without credentials, webhook signature verification, reconciliation and refund/dispute handling.
- Payment activation is therefore prepared for implementation but is NOT live. No merchant credentials were requested or stored, no Firebase billing was changed, no payment gateway was connected, and no production transactions were enabled.
- Required next steps: select the Bangladesh payment provider and merchant account; store secrets only in a server-side secret manager; implement signed webhook verification, idempotent payment intents, payment status state machine, reconciliation, refund/cancel, payout approval and immutable ledger tests; then run sandbox end-to-end tests and owner-approved live verification.
- SOS and service-market activation remain blocked until the Country/Service/Area registry and trusted backend release gates are independently satisfied.


## Sandbox payment switch — 26 Dec 2026

- Added `functions/payment-policy.js` and unit tests. The default policy is sandbox simulation; real-money top-ups, provider refunds and payouts remain disabled unless all live gates are explicitly satisfied.
- Sandbox intents are deterministic by idempotency key and marked `sandbox_simulated`; they carry no provider transaction ID, never collect real funds and never credit a wallet.
- Supported provider identifiers are allow-listed (SSLCOMMERZ, bKash, Nagad), but no provider is selected or connected because the owner has no merchant account.
- This is a safety policy/test module, not a connected checkout or deployed payment service. Existing wallet and withdrawal callables are not converted into provider-backed transactions by this change. Do not advertise them as real payment or payout.
- Live activation remains blocked until merchant onboarding, server-side secret storage, verified adapter, signed webhook validation, reconciliation, refund/dispute controls, payout approval, end-to-end sandbox tests and explicit owner approval are complete.
- No secrets, merchant credentials, billing changes, production deployment, PR merge or real-money movement occurred.


## Current-head verification — 27 Dec 2026

- Current PR #12 head: `147fe60586ef9b8448e86872ab561f6c6e683e10`.
- All five workflows on this exact head completed successfully: Cloud Functions Validation, Admin Scope Validation, Customer/Admin Dashboard JavaScript, Firestore Rules Security Tests, and Firestore Rules Validation.
- Added the customer-facing `payment-sandbox.html` demo and dashboard link. The page generates a display-only reference; it does not call a payment provider, persist a transaction, collect funds, credit a wallet, or mark an order paid.
- This does not implement or deploy a provider-backed checkout. No merchant account is available, no provider credentials are configured, and live payments, wallet top-ups, refunds and payouts remain disabled.
- PR #12 remains Draft and unmerged. No Firebase/Cloudflare deployment, production Rules/index publication, billing change, or live transaction was performed.


## Owner scope decision — Payment removed (27 Dec 2026)

- Owner explicitly removed the BLAZING-WAY Pay / Payment feature from the remaining delivery scope.
- Removed the customer dashboard Wallet and Sandbox links, removed the BLAZING-WAY Pay service tile and route, and replaced the direct customer Wallet URL with a disabled notice that warns users not to send money to any displayed number.
- Removed the sandbox checkout page and its payment-policy module/tests from this branch, and removed the obsolete payment-policy syntax check from the Functions lint script.
- Existing wallet/ledger records and legacy server-side settlement/deposit/withdrawal code have not been deleted or migrated. They must not be represented as provider-backed funds; production access to those legacy financial paths still needs a separate security audit and disablement plan before any live launch.
- No provider, merchant account, payment credentials, deposit destination or real-money flow is active. No production deployment, merge, Firebase Rules publication or billing change occurred.
- Country/Service/Area activation remains fail-closed because payment-independent settlement policy, live OTP configuration, compliance approval, trusted area boundaries, support coverage and backend deployment are not yet verified. No cash/manual settlement mode or active Bangladesh market has been invented.


## Legacy customer Wallet disablement — 27 Dec 2026

- Disabled server callable `requestWalletWithdrawal` and `setDriverPayoutPreference` with a fail-closed precondition response; no new payout destination or withdrawal request can be submitted through these callables.
- Firestore Rules now make legacy `passengerWallets` read-only for Ride Admin audit (customer reads and all client writes denied), keep `depositRequests` readable for audit but deny all new creates/updates/deletes, and deny client writes to `walletTransactions` (trusted Admin SDK server writes remain separate).
- Hid the Super Admin passenger-deposit approval panel and stopped its live request listener. Historical deposit requests are not deleted.
- Added emulator regression tests for denied customer wallet reads/deposit submissions and denied Admin deposit approvals/client ledger credits.
- This does not remove legacy server-side ride/food settlement ledger logic or merchant/Food Rider fee accounting; those are separate operational accounting paths and require their own audit before any launch. No production Rules publication or backend deployment occurred.
