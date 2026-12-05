# Admin Security Review — 2026-12-04

## Scope of this review

Review of the Super Admin dashboard, Firestore Rules, Admin scope callables, automated Rules tests, and emulator-backed Playwright browser tests. This review validates the Draft PR code only. It does not establish which Rules or Functions are currently deployed to Firebase.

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
- Playwright browser tests cover Super Admin global ticket listing, Support Admin exact-area filtering (two different scopes), disabled Support Admin denial, and Support Admin callable reply persistence.

## Latest automated validation

All five automated workflows passed on code commit `0db7a86bc37172051cc63e2cebf1262a5c0a6a35`:

- Cloud Functions syntax/unit tests + Callable Admin Scope Emulator: **PASS** — [run 47558186343](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47558186343).
- Firestore Rules Emulator: **PASS** — [run 47558186323](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47558186323).
- Admin Dashboard JavaScript syntax: **PASS** — [run 47558186401](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47558186401).
- Root and Cloud Functions dependency audits: **PASS, 0 vulnerabilities** — [run 47558186338](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47558186338).
- Emulator-backed Playwright Browser E2E: **PASS, 7 tests** — [run 47558186345](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47558186345).

Browser coverage includes Super Admin ticket visibility, two Support Admin area scopes, disabled Support Admin denial, callable reply persistence, Ride Admin Support-panel isolation, and Parcel Admin visibility of only scoped Parcel/Business Delivery orders. Parcel Rider profile access remains restricted to Super Admin; Rider assignment remains Super Admin-only until trusted market metadata is available on approved Rider profiles.

Callable/Rules tests also enforce Support role boundaries independently of market scope, plus Registry v1-to-v2 migration, exact backup preservation, idempotency, concurrent saves, and oversized-shard rejection.

The browser tests use test-only Auth, Firestore, and Functions emulator fixtures. A localhost-only query switch routes the dashboard to emulators; deployed hosts cannot enable this mode. No production credentials are used by the tests.

## Still required before production

- Add explicit backup-restore and audit-failure injection tests for Country Registry migration; current emulator coverage verifies exact backup preservation, idempotency, concurrent saves, and oversized-write rejection.
- Add trusted market metadata and scoped dashboard queries for the currently fail-closed driver applications/presence, passenger and provider profiles, wallets, payments, deposits/payouts, Food profiles/ledger, and Parcel Rider profiles.
- Complete full role-specific browser coverage for Ride, Food, Food Rider, Parcel and System Admin workflows, including writes, role visibility, and global stop/restart behavior.
- Verify deployed Firebase Rules and Cloud Functions versions and run a separately approved staging validation. The emulator tests do not prove the live Firebase project is running this PR's code.

**Deployment status:** No Firebase Rules publication, Cloud Functions deployment, production scope assignment, Country Registry migration, or PR merge was performed. PR #4 remains Draft and unmerged.
