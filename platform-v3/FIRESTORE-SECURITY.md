# Platform V3 Firestore Rules

This file is intentionally isolated and is NOT referenced by the production `firebase.json`. It cannot affect the live project until separately reviewed and explicitly wired/deployed.

## Security posture
- Client writes to admin principals, wallet accounts, ledger transactions and audit events are denied.
- Provider self-registration is limited to a pending profile; client cannot set verified market or approval status.
- Deposit/payout requests can only be submitted for the authenticated user's own wallet. Client-side status changes are denied.
- Wallet reads are owner-only or server-stamped market-scoped admin reads.
- Admin scope is checked against the complete country/service/area tuple.
- Super Admin has global read access through a server-managed V3 principal record.
- Market resolution, provider approval, ledger posting and payout transitions must be performed by trusted server code using Admin SDK after validating source events.

## Important deployment notes
- This ruleset is a V3 draft, not production-ready until emulator tests pass and the trusted server adapter is reviewed.
- Keep the root `firestore.rules` unchanged.
- Firestore queries must include filters compatible with the rules; rules are not filters.
- Server/Admin SDK bypasses Firestore Rules. Every server callable must independently authenticate, validate idempotency, enforce market scope and append audit events.
- GPS input must be resolved against server-owned active area boundaries. Never trust client-provided market IDs or persist raw GPS coordinates by default.
- No automatic payout/scheduler claim: scheduled execution may require Firebase Blaze. Manual, reviewed transitions can be implemented on Spark within quota.
