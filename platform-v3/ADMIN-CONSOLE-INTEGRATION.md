# Admin console and app integration contract

The existing production admin dashboard is not modified by this isolated V3 work. The following API contract is the required integration boundary for a future V3 adapter:

- `getV3Dashboard({market, service})`: server derives caller identity and checks exact country/service/area scope; returns aggregate counts only.
- `reviewV3Provider({providerId, decision, reason})`: Super Admin or explicitly scoped reviewer; server verifies submitted identity documents and face-check result; immutable audit event.
- `transitionV3Order({orderId, expectedVersion, nextStatus, otpProof})`: server checks assignment, allowed state transition, optimistic version and one-time OTP; customer cannot edit provider, fare or delivery address after assignment.
- `createV3DepositRequest({amountMinor,currency,method,clientReference})`: authenticated owner only; pending request, never self-credit.
- `reviewV3Deposit({requestId,decision,providerVerification})`: Super Admin only; credit journal entry only after external provider confirmation.
- `requestV3Payout({amountMinor,currency,method,destinationToken})`: owner only; balance and pending holds computed server-side.
- `reviewV3Payout({requestId,decision,transferReference})`: Super Admin only; paid state requires real external transfer reference and reconciliation.

All calls must be idempotent, rate-limited, audited, and use server-side Auth claims/profile records. Never accept caller-supplied role, market scope, wallet balance, provider approval, OTP success, or payment verification as truth.

This is a contract, not a deployed API. It requires a verified payment/SMS vendor, credentials, Firebase server implementation, emulator tests and explicit deployment approval.
