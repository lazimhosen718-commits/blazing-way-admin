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

The latest browser-test commit is `9fe35665dabc025235c1e416189036cd2c32a6d3`; the tested Parcel dashboard application code is `0db7a86bc37172051cc63e2cebf1262a5c0a6a35`. All relevant CI checks passed:

- Cloud Functions syntax/unit tests + Callable Admin Scope Emulator: **PASS** — [run 47558416715](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47558416715).
- Firestore Rules Emulator: **PASS** — [run 47558416653](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47558416653).
- Admin Dashboard JavaScript syntax: **PASS** — [run 47558416652](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47558416652).
- Root and Cloud Functions dependency audits: **PASS, 0 vulnerabilities** — [run 47558416655](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47558416655).
- Emulator-backed Playwright Browser E2E: **PASS, 9 tests** — [run 47558443947](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47558443947).

Browser coverage includes Super Admin cross-scope ticket listing, two Support Admin area scopes, disabled Support Admin denial, callable reply persistence, Ride Admin Support-panel isolation, Parcel Admin scoped Parcel/Business Delivery order visibility, and Food/Food Rider Admin role-panel isolation.

Parcel Admin cannot read unscoped Parcel Rider profiles or assign riders yet. Rider assignment remains Super Admin-only until approved Rider profiles carry trusted market metadata. Food profile and wallet panels remain hidden from Food/Food Rider Admins while those collections lack trusted scope metadata.

The browser tests use test-only Auth, Firestore, and Functions emulator fixtures. A localhost-only query switch routes the dashboard to emulators; deployed hosts cannot enable this mode. No production credentials are used by the tests.

## Still required before production

- Add explicit backup-restore and audit-failure injection tests for Country Registry migration; current emulator coverage verifies exact backup preservation, idempotency, concurrent saves, and oversized-write rejection.
- Add trusted market metadata and scoped dashboard queries for the currently fail-closed driver applications/presence, passenger and provider profiles, wallets, payments, deposits/payouts, Food profiles/ledger, and Parcel Rider profiles.
- Complete full role-specific browser coverage for Ride, Food, Food Rider, Parcel and System Admin workflows, including writes, role visibility, and global stop/restart behavior.
- Verify deployed Firebase Rules and Cloud Functions versions and run a separately approved staging validation. The emulator tests do not prove the live Firebase project is running this PR's code.

**Deployment status:** No Firebase Rules publication, Cloud Functions deployment, production scope assignment, Country Registry migration, or PR merge was performed. PR #4 remains Draft and unmerged.

## Validation addendum — 2026-12-06

This addendum supersedes older test counts and outstanding-test notes above where they conflict.

- Commit `8364a31b7db5a4bc318a509b7527bcb3d3177098` added an emulator-only Country Registry backup-restore recovery drill and an audit-create failure-injection unit test. The restore drill restores only emulator fixture data and creates a test audit event; it is not a production restore endpoint.
- Commit `011e8ce8a8b4e8b0ec2a5b8ac98dd092f6aa1851` adds a Firestore Rules regression test that seeds 18 sensitive identity/financial collections and verifies all six Service Admin roles are denied access while the immutable Super Admin retains access.
- Firestore Rules Emulator on commit `011e8ce8a8b4e8b0ec2a5b8ac98dd092f6aa1851`: **PASS, 57/57 tests** — [run 47559380387](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559380387).
- Admin Dashboard JavaScript validation: **PASS** — [run 47559380471](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559380471).
- Root and Functions dependency audit: **PASS, 0 reported vulnerabilities** — [run 47559380410](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559380410).
- Cloud Functions syntax/unit validation completed successfully; the Callable Admin Scope Emulator job is still running at the time of this addendum — [run 47559380380](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559380380).
- Browser E2E is still running — [run 47559380388](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559380388).

The newly tested sensitive collections remain intentionally fail-closed for Service Admins. No trusted market metadata migration or scoped financial/profile dashboard access was introduced in this commit. The Firestore Rules test proves direct document denial for seeded fixtures; it does not prove every possible query path or deployed project state.

**Operational status remains unchanged:** PR #4 is Draft and unmerged. No Firebase deploy, production migration, scope assignment, or live backup restore was performed.

## Validation addendum — 2026-12-06 (Wallet owner privacy)

Commit `4c5ffe5677b9dc65d6d6f9a9b590d0b7ba1dcfdb` adds a wallet/payment access regression test using seeded emulator records. It verifies that the matching customer, driver, merchant, or Food Rider can read the corresponding own financial records; unrelated customer/driver identities are denied; all six Service Admin roles remain denied; and the immutable Super Admin retains access.

All CI workflows for this exact commit completed successfully:

- Firestore Rules Emulator: **PASS, 58/58 tests** — [run 47559627606](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559627606).
- Cloud Functions syntax, ride settlement tests, and Callable Admin Scope Emulator: **PASS** — [run 47559627611](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559627611).
- Admin Dashboard JavaScript validation: **PASS** — [run 47559627592](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559627592).
- Root and Functions dependency audits: **PASS, 0 reported vulnerabilities in each audit** — [run 47559627591](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559627591).
- Emulator-backed Playwright Browser E2E: **PASS, 10/10 tests** — [run 47559627597](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559627597).

This commit adds test coverage only; it does not introduce trusted market metadata, new Service Admin financial access, a wallet migration, or new production callable endpoints. The owner-access checks exercise direct document reads with emulator fixtures; they do not certify all query shapes, payment workflows, provider ownership edge cases, or deployed Firebase configuration. Keep all financial records closed to Service Admins until a trusted server-side source, schema migration plan, exact scoped query design, callable authorization, audit events, and complete regression coverage are implemented.

**Operational status:** PR #4 remains Draft and unmerged. No Firebase deploy, production migration, scope assignment, or live financial data change was performed.

## Validation addendum — 2026-12-06 (Server-side passenger deposit review)

Commit `1ae8917f371542da61cf7facd65ac109eaa56de6` moves Passenger Deposit approval/rejection from a browser-side Firestore transaction to the new Super Admin-only `reviewPassengerDeposit` callable. The callable validates the pending request, and on approval atomically updates the Passenger Wallet, creates the immutable ledger entry, changes the request status, and writes an audit event. Rejection changes only the request status and audit event. Duplicate reviews are rejected.

Firestore Rules now deny direct client writes to `passengerWallets`, `depositRequests` review fields, and `walletTransactions`, including direct writes from the Super Admin browser session. Customer creation of a valid pending Deposit Request and owner read access remain available. Trusted Cloud Functions use the Admin SDK for the financial transaction.

Emulator coverage verifies:
- Non-Super Admin cannot invoke the review callable.
- Super Admin approval credits the exact amount once and writes one ledger entry plus one audit record.
- Repeated approval is rejected without a second credit.
- Rejection does not credit the wallet or create a ledger entry.
- Direct browser-side financial writes are denied by Firestore Rules.
- Existing wallet owner-read and Super Admin read coverage remains in place.

All primary CI validations passed for commit `1ae8917f371542da61cf7facd65ac109eaa56de6`:

- Firestore Rules Emulator: **PASS, 59/59 tests** — [run 47559952956](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559952956).
- Cloud Functions syntax + Callable Admin Scope Emulator (including deposit approval/rejection and idempotency): **PASS** — [run 47559953162](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559953162).
- Admin Dashboard JavaScript validation: **PASS** — [run 47559955567](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559955567).
- Root and Functions dependency audits: **PASS, 0 reported vulnerabilities in each audit** — [run 47559953488](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559953488).
- Emulator-backed Playwright Browser E2E: **PASS, 10/10 tests** — [run 47559946823](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47559946823).

This is code and emulator validation only. It does not process any real deposit, connect a payment provider, migrate existing financial records, or prove production Firebase is running these changes. Other wallet/payout and Food financial workflows still need equivalent server-side review, trusted data provenance, and scoped authorization before broader Service Admin access is enabled.

**Operational status:** PR #4 remains Draft and unmerged. No Firebase deploy, production migration, real deposit approval, or live financial data change was performed.


## Validation addendum — 2026-12-06 (Server-side Driver Payment recording)

Application-code commit `7afd6838b3f1c0c14562737026350353143863db` adds the Super Admin-only `recordDriverPayment` callable and routes the Admin Dashboard Payment form through it. The callable verifies the Driver is approved, recomputes earnings from completed Ride records using the server's commission settings (or the stored per-Ride driver earnings), sums prior Payment records, and rejects a payment above the outstanding due. It creates the immutable Driver Payment record and an audit event in one Firestore transaction. A caller-provided idempotency key prevents replay of the same submission; non-`N/A` transaction references are checked against prior records. This records a payment already made outside the platform; it does not transfer money.

Firestore Rules now deny direct browser create/update/delete on `driverPayments`, including from the Super Admin browser session. Direct client writes to `withdrawalRequests` were already denied; the existing `requestWalletWithdrawal` callable continues to create a pending request, debit the owner's wallet, and create its request ledger entry transactionally. The payout preference callable remains server-side.

Emulator tests cover:
- Non-Super Admin cannot record Driver Payment.
- Super Admin can record a payment only up to the server-computed outstanding due.
- Repeated idempotency key and reused transaction reference are rejected.
- Exactly one Driver Payment record and one audit event are created.
- Direct Super Admin browser writes to Driver Payments and Withdrawal Requests are denied by Firestore Rules.

All five CI validations passed for the Driver Payment code/test commit `7afd6838b3f1c0c14562737026350353143863db`:
- Cloud Functions syntax + Callable Admin Scope Emulator: **PASS** — [PR run 47560689368](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47560689368) and [push run 47560684753](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47560684753).
- Firestore Rules Emulator: **PASS** — [run 47560689391](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47560689391).
- Admin Dashboard JavaScript validation: **PASS** — [run 47560689364](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47560689364).
- Root + Functions dependency audits: **PASS** — [run 47560689434](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47560689434).
- Emulator-backed Playwright Browser E2E: **PASS, 10/10** — [run 47560689376](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47560689376).

The Firestore index file also includes the composite index needed for the server-side completed-Ride earnings query.

**Remaining withdrawal limitation:** this change does not yet add the Super Admin withdrawal review/mark-paid/reject-and-refund workflow, nor connect bKash/Nagad/Rocket/Bank payout APIs or a real 24-hour scheduler. A withdrawal request is currently debited when submitted and remains pending until that review workflow exists. Do not treat this as completed payout automation.

**Operational status:** PR #4 remains Draft and unmerged. No Firebase deployment, production migration, real Driver Payment recording, withdrawal settlement, or live financial data change was performed.

## Validation addendum — 2026-12-06 (Driver withdrawal review)

The latest implementation extends the financial fail-closed model to Driver withdrawals:

- requestWalletWithdrawal now verifies that a Driver withdrawal belongs to an approved Driver before debiting the Driver Wallet.
- Added Super Admin-only reviewDriverWithdrawal.
- paid is a settlement-state record for an already executed external payout; it does not call bKash, Nagad, Rocket, or Bank APIs and does not debit the wallet a second time.
- rejected atomically refunds the previously debited totalDebited amount, closes the request, creates an immutable refund ledger entry, and writes an audit event.
- Repeated review of a non-pending request is rejected.
- Passenger withdrawal requests are deliberately not handled by the Driver-only review callable; they remain a separate future workflow.
- Firestore Rules continue to deny direct client create/update/delete for withdrawalRequests, driverWallets, and walletTransactions, including direct Super Admin browser writes.

Emulator coverage added for:
- non-Super Admin denial;
- passenger-request rejection by the Driver-only review callable;
- successful Driver payout marking without a second wallet debit;
- duplicate paid review rejection;
- rejected Driver withdrawal refund;
- refund ledger and audit creation;
- duplicate rejection without a second refund.

The implementation/test commits are 611de2085467423daae6059a1ee1c007971787f6, da86c3e3a43f562362a6d4250f1f2fe54c619908, 7f982cd0f8a84041bd4f1a23827266be89ada838, and 734f7dd7a4d55bf427b81ae8da88ca24bc469201. CI results for the latest code are not yet confirmed in this review entry.

**Operational status:** PR #4 remains Draft and unmerged. No Firebase deployment, provider payout, production migration, or live financial data change was performed.

## Driver Withdrawal Dashboard follow-up — 2026-12-06

Commits `572b6bb5b073675ef594a333a1a28e811a0c3710` and `6b85afcf4e92d1be6b2e51ddcb501d9f4c38d2d3` add a Super Admin-only Driver Withdrawal panel to the Admin Dashboard. It lists Driver withdrawal requests, displays the destination and amounts, permits marking a request paid only with an externally supplied payout reference, or rejecting it through the refund callable. The Firestore listener is stopped on auth changes and logout. Service Admins do not start this listener or see the panel.

CI validation for the latest dashboard/listener commit is running; no final PASS claim is made here until all workflows complete.

**Operational status:** no provider transfer, production deployment, live financial write, or PR merge was performed.

## Driver Withdrawal request hardening — 2026-12-06

Commits `566c80737e0250b31e158a8efed2e84d7a637228`, `7487d64be7ed498b635aff88766aec17876d0dde`, `1d4ccdce37295ec96142958fe4c7d0debaa16f20`, and `bc351e1b2557a9c2d1e9605f2606bb3ccb45022b` further harden the Driver withdrawal path:

- Driver withdrawal must use the exact payout method and account number already saved in the Driver's server-side payout preference.
- A request requires a client-generated idempotency key. The request document and ledger ID are deterministic for that key; retrying the same submission returns the original request and does not debit the wallet twice.
- Reusing a key with different amount, method, or destination is rejected.
- Amounts must be positive, finite, within the configured upper bound, and no more precise than two decimal places.
- The withdrawal request, wallet debit, and ledger record are created atomically.
- Driver Payment Management and Passenger Deposit Approval panels in the Admin Dashboard are now Super Admin-only while scoped Service Admin financial access remains fail-closed.
- The Driver Wallet retains the same idempotency key after a failed request so a retry cannot accidentally create a second debit.

New emulator assertions cover saved payout destination matching, successful withdrawal request, retry idempotency, and conflicting reuse of a key. CI for the newest application-code commit is running; no final PASS claim is made until all workflows finish.

**Operational status:** no production deployment, automatic payout, external provider transfer, live wallet debit, or PR merge was performed.

### External payout reference uniqueness

Commits `61e6c2e21f2b9d892be58edd036be076d7263ece` and `7cd095e8157e082807c5d861cf0a5c6eb84592bb` add a transaction-level duplicate check for external payout references before a Driver withdrawal can be marked paid. A reference already attached to another withdrawal cannot be reused; the new request remains pending. Emulator regression coverage verifies this rejection. CI for this newest code is pending.

## Withdrawal policy correction — 2026-12-06

The current PR head now supports **both Passenger and Driver withdrawal review** through the Super Admin-only `reviewDriverWithdrawal` callable (the callable name is retained for compatibility, but the implementation accepts `walletType: passenger` and `walletType: driver`).

- Both wallet types can be marked `paid` only after an external payout has actually been sent; the callable records the payout reference and audit event but does not transfer money.
- Both wallet types can be `rejected`; the callable atomically refunds the recorded `totalDebited` to the matching wallet and creates an immutable refund ledger entry.
- Passenger withdrawal requests retain the configured BDT 5 fee; Driver withdrawal requests use a zero fee.
- Duplicate review and duplicate external payout references are rejected.
- Emulator integration coverage on PR head `c978030d6995294c21386de15a63db75cb2d8bde` exercises Passenger Paid/Rejected, Driver Paid/Rejected, refund balances and ledgers, duplicate payout reference, replay protection, and non-Super Admin denial. The five PR CI workflows on that head completed successfully.

This supersedes earlier paragraphs in this document that described Passenger withdrawal review as a future workflow. It does **not** add automatic bKash/Nagad/Rocket/Bank transfer or scheduled 24-hour payout.


## Android screenshot and casual-copy hardening — 2026-12-06

The Customer Android wrapper (used by customer and provider-facing flows in that app) and the Super Admin Android wrapper now:
- set Android `FLAG_SECURE` on the app window to request OS-level blocking of screenshots and screen recording while the app window is visible;
- disable WebView long-press selection/context-menu interaction to reduce casual copying;
- set `android:allowBackup="false"` to prevent standard Android app backup of app data.

This is a **deterrent, not absolute copy protection**. It does not stop photographing the screen with another device, rooted/compromised devices, all OEM/OS capture paths, browser-based use of the web app, or extraction of information already delivered to a user's device. Long-press restrictions are not a substitute for server-side authorization.

The Android changes have been committed to the Draft PR. They still require successful Customer and Super Admin Android builds and testing on physical devices, including screenshot, screen-recording, clipboard/selection, navigation, GPS, and login regression checks.

### Security controls not yet implemented or verified

- No blanket VPN blocking has been added. VPN use alone is not proof of malicious activity; blocking all VPNs can lock out legitimate users. Risk-based IP reputation, proxy/Tor signals, velocity limits, and abuse review need a server-side design with false-positive handling.
- Firebase App Check enforcement has **not** been enabled. It must be rolled out only after App Check providers/tokens are initialized in every supported Android and web client and callable/Firestore enforcement is tested; enabling enforcement prematurely can lock out all customers and providers.
- No claim is made that the platform is immune to cyberattacks. Rate limiting/abuse throttling, monitoring/alerting, incident response, dependency updates, and independent penetration testing remain required.
- Role restrictions must be enforced by Firestore Rules and trusted Cloud Functions, not by hiding UI controls alone. Customer, Driver, Food Rider, Parcel Rider, Merchant, and Admin actions require role-specific allow/deny tests before production release.

**Operational status:** no Firebase Rules/Functions deployment, VPN/IP blocking, App Check enforcement, PR merge, or production release was performed.


## Risk-based Security Review workflow (2026-12-06)

- VPN, foreign-country IP and paid/mobile carrier networks are not standalone abuse indicators and must not trigger an automatic restriction.
- A server-managed `securityRestrictions/{uid}` record is checked by authenticated Cloud Functions. A `restricted` account is denied normal callable actions; the security appeal callable remains available.
- Customers can submit a private `securityReviewTickets` appeal. Super Admin can assign it to an active Support Admin. Only the customer, Super Admin and specifically assigned Support Admin can read the ticket; client-side writes are denied by Firestore Rules.
- Support Admin review decisions are allowlisted: restore, keep restricted, or monitor. Every restriction, assignment and review is audit logged.
- Current risk scoring helper is a policy/unit-test scaffold only. It intentionally ignores VPN/foreign-IP/paid-network flags. It is NOT yet wired to trusted IP reputation, App Check attestation, rate-limit telemetry, automated risk scoring or a customer-facing UI.
- The callable restriction gate does not by itself block direct Firestore writes or every external endpoint. Those require separate Firestore Rules integration and complete endpoint coverage.
- No Firebase deployment, App Check enforcement, IP blocking, automatic restriction or production customer-support rollout has been performed. Validate all emulator workflows and implement UI before launch.
