# Admin Security Review — 2026-12-04

## Scope of this review

Static review of the Super Admin dashboard, Firestore Rules, Admin scope callables, and automated Rules tests. This review is code-only. It does not establish which Rules or Functions are currently deployed to Firebase.

## Findings addressed in this change set

1. **Unscoped Ride writes:** Ride Admin previously had a role-only path to update any Ride booking. Admin updates now require either the immutable Super Admin identity or a Ride Admin with a matching server-stamped country/service/area tuple for the booking's vehicle type.
2. **Parcel/Business Delivery assignment:** Parcel Admin assignment now requires a matching server-stamped 'parcel' or 'business_delivery' market tuple. Rider self-service state transitions remain separate.
3. **Unscoped personal and financial records:** Role-only access to driver applications/presence, passenger profiles/wallets, deposit and payout records, Food customer/merchant/rider profiles, Food wallets/ledger/events, and Parcel Rider profiles has been closed to Service Admins. Super Admin retains full access; customers/providers retain their own-record access where applicable.
4. **Support Inbox:** Support Admin collection-wide access has been closed while conversations lack trusted country/service/area metadata. Customer self-access and Super Admin access remain. A scoped support workflow must be added before Support Admins receive inbox access.
5. **Admin scope assignment:** setServiceAdminAccessScope now checks the normalized scope against the server-managed Country Registry. Every assigned country, service, and area must exist and be active; missing, invalid, planned, paused, or service-incompatible entries fail closed. Scope changes remain Super Admin-only; account/scope validation, registry snapshot reads, scope update and append-only audit record now commit in one Firestore transaction.

## Important operational consequence

The existing dashboard screenshot shows all three Service Admin accounts as Assigned Scope: Not assigned. These accounts therefore must not access any scoped operational records.

Even after a scope is assigned, several non-order collections still do not carry trusted market metadata. Service Admin access to those collections intentionally remains blocked until server-side metadata stamping, safe data migration, scoped dashboard queries, and emulator coverage are implemented. This is a deliberate fail-closed restriction, not a claim that all Service Admin workflows are complete.

Current country/area draft records are not active launch areas. Do not assign a live scope to a planned Dhaka draft area or fabricate an Area ID.

## Tests added/updated

- Unscoped Service Admin access to driver, passenger, wallet, Food profile/ledger, and Support Inbox records is denied.
- Scoped Ride booking updates are allowed only for a matching server-stamped market; legacy/unverified Ride updates are denied.
- Parcel assignment is allowed only inside the assigned market and denied outside it.
- Super Admin retains cross-division access.
- Admin scope registry validation accepts active matching tuples and rejects missing, paused, or mismatched country/service/area entries.

## Still required before production

- Updated Firestore Rules Emulator suite: **49/49 passed** (GitHub Actions run 47392034500).
- Updated Cloud Functions test/syntax suite: **71/71 passed** (GitHub Actions run 47392034392).
- Admin Dashboard JavaScript syntax: **passed** (GitHub Actions run 47392034382).
- Cloud Functions dependency audit: **0 advisories** (GitHub Actions run 47392034367).
- Root dependency audit: **15 Moderate, 0 High, 0 Critical**; job remains failed (same run).
- Add callable-level Firebase Emulator tests for scope assignment, registry migration, audit atomicity, concurrent changes, and rollback. The scope grant + audit write is now transactionally atomic in code, but still needs callable-level Emulator coverage.
- Add server-stamped market metadata and scoped queries for driver applications/presence, passenger and provider profiles, wallets, payments, deposits, Food profiles/ledger, Parcel Rider profiles, and Support conversations.
- Add scoped support-inbox read/reply callable or trusted metadata and corresponding Rules.
- Complete browser end-to-end tests and verify deployed Firebase Rules/Functions versions.
- Resolve the outstanding root dependency audit advisories.

**Deployment status:** No Firebase Rules publication, Cloud Functions deployment, production scope assignment, or Country Registry migration was performed as part of this review. PR remains Draft and unmerged.
