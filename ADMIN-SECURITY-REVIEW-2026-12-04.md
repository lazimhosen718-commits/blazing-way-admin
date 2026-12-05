# Admin Security Review — 2026-12-04

## Scope of this review

Static review of the Super Admin dashboard, Firestore Rules, Admin scope callables, and automated Rules tests. This review is code-only. It does not establish which Rules or Functions are currently deployed to Firebase.

## Findings addressed in this change set

1. **Unscoped Ride writes:** Ride Admin previously had a role-only path to update any Ride booking. Admin updates now require either the immutable Super Admin identity or a Ride Admin with a matching server-stamped country/service/area tuple for the booking's vehicle type.
2. **Parcel/Business Delivery assignment:** Parcel Admin assignment now requires a matching server-stamped 'parcel' or 'business_delivery' market tuple. Rider self-service state transitions remain separate.
3. **Unscoped personal and financial records:** Role-only access to driver applications/presence, passenger profiles/wallets, deposit and payout records, Food customer/merchant/rider profiles, Food wallets/ledger/events, and Parcel Rider profiles has been closed to Service Admins. Super Admin retains full access; customers/providers retain their own-record access where applicable.
4. **Support Tickets:** Legacy customer Inbox remains Super Admin-only. A separate Support Ticket workflow now stamps trusted market metadata from the verified order, limits Support Admin reads/replies to exact country/service/area scope, keeps customer access to their own tickets, and permits Super Admin global oversight. Ticket writes and replies go through server callables; direct client writes are denied.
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

- Latest PR head `807a5147e1b21d5a161f7b73cd747312d36965e1`: Cloud Functions + Callable Admin Scope Emulator **PASS** (run 47556160900); Firestore Rules Emulator **PASS** (run 47556160930); Admin Dashboard JavaScript syntax **PASS** (run 47556160882); root and Functions dependency audits **PASS, 0 vulnerabilities** (run 47556160880).
- Add callable-level Firebase Emulator tests for scope assignment, registry migration, audit atomicity, concurrent changes, and rollback. The scope grant + audit write is now transactionally atomic in code, but still needs callable-level Emulator coverage.
- Add server-stamped market metadata and scoped queries for driver applications/presence, passenger and provider profiles, wallets, payments, deposits, Food profiles/ledger, Parcel Rider profiles, and Support conversations.
- Complete live browser end-to-end tests for Super Admin and scoped Support Admin login, ticket listing, reply, and out-of-scope denial. The callable and Rules emulator coverage now passes, but this is not a substitute for browser testing.
- Complete browser end-to-end tests and verify deployed Firebase Rules/Functions versions.
- Keep dependency audit clean and re-run it whenever package overrides or runtime dependencies change.

**Browser / deployment status:** Browser end-to-end login tests and verification of deployed Firebase Rules/Functions versions remain outstanding. No Firebase Rules publication, Cloud Functions deployment, production scope assignment, or Country Registry migration was performed. PR #4 remains Draft and unmerged.
