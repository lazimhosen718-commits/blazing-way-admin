# BLAZING-WAY — Final Readiness Audit

Audit date: 2026-12-02  
Repository branch reviewed: `main`

This document records what is present in the repository and what still blocks a safe production launch. A file or workflow existing in GitHub does not prove that it has been deployed to Firebase or tested on a real device.

## Verified repository state

- GitHub Pages deployment workflow exists and deploys the repository from `main`.
- Customer Android project is configured as package `com.blazingway.customer`, versionCode 12 / versionName 12.0, target SDK 35.
- Super Admin Android project exists as package `com.blazingway.superadmin`, versionCode 2 / versionName 1.1.0.
- Customer and Super Admin APK workflows build debug APKs. Signed release builds require the four repository secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`.
- Firestore rules and `firestore.indexes.json` are present in the repository.
- The Firestore index configuration already declares a collection-group ascending index on `messages.senderRole`. The Support Inbox query in `admin.html` uses `collectionGroup("messages")` filtered by `senderRole == "customer"`.

## Important deployment blocker: Support Inbox index

The repository index declaration is not proof that the index has been deployed to the live Firebase database. The reported Firebase error changed to “index is not ready yet”, which is consistent with an index that is still building or whose configuration has not yet been deployed.

After Firebase CLI authentication on a trusted machine, deploy the repository's index configuration with:

```bash
firebase deploy --only firestore:indexes --project blazing-way
```

Then wait until the `messages / senderRole / Collection group / Ascending` index is shown as **Enabled** in the Firebase Console. Do not create duplicate indexes or enable every collection-group index.

## Global rollout status

- `GLOBAL-PLATFORM-ARCHITECTURE.md` defines country-by-country rollout gates, international identifiers, currency/time/phone/address rules, localization, privacy, payments, and pilot requirements.
- The existing language/country settings are a preference prototype, not a country availability registry. The current country list is limited; choosing a country does not activate services there.
- The repository is not globally production-ready. Server-authoritative country/service allowlisting, E.164 phone verification, currency-safe accounting, local payment and compliance reviews, full human-reviewed translations, and country pilots remain required.

## Production blockers that cannot be solved by a GitHub code commit alone

1. **Firebase plan and backend deployment:** The project is on the Spark plan. Cloud Functions deployment and scheduled Cloud Scheduler jobs may require upgrading to the Blaze plan and attaching a billing account. The user has said they do not want to pay or upgrade. Confirm the actual deployed callable/scheduled functions in Firebase before relying on them. Do not assume the timeout escalation scheduler is running just because its source exists.
2. **APK signing:** A debug APK is for testing only. A production APK must be signed with the owner's original release keystore. Do not generate a replacement key if an older APK has already been distributed; that can prevent in-place updates. Keep signing secrets private and enter them only in GitHub repository secrets.
3. **Food orders and fees:** Current Firestore rules intentionally deny client writes to `foodOrders` and `foodWalletTransactions`. The production order lifecycle and trusted server-side ৳1 merchant / ৳1 rider fee transactions must be deployed and tested before Food ordering is represented as live.
4. **Parcel and Business Delivery:** Firestore rules now restrict assignment to approved Parcel Riders and enforce sequential rider status changes. A server-only OTP secret flow, customer OTP screen, and Rider OTP completion form are committed for Parcel and Business Delivery. These changes are code-only until Firestore Rules are published and Cloud Functions are deployed; test customer ownership, assigned-rider checks, expiry, five-attempt lockout, and delivered-state transition in staging. Real dispatch/assignment, verified contact-number release, and purchase/payment handling remain launch blockers.
5. **Emergency Medicine / Grocery / Products:** The current customer/rider screens include prototype/demo behavior. A demo Accept action is not a real order dispatch or assignment.
6. **GPS, SOS, and contact privacy:** Verify live GPS updates, participant-only location reads, SOS delivery to only the assigned provider, and phone-number visibility only after assignment. Do not advertise these as working until tested with two separate real accounts/devices.
7. **Payments and identity:** No live payment-rail, OTP/SMS-provider, or end-to-end identity-verification integration is confirmed by this repository audit.
8. **Security testing:** Firestore rules need emulator or staging tests for each role (Super Admin, Ride, Food, Food Rider, Parcel, Support, Customer, and each provider type). UI-hidden sections are not a substitute for backend authorization.

## Existing business rules to preserve

- Keep the passenger Ride Engine separate from the Delivery Engine.
- Only approved Bike drivers may accept Bike passenger rides; only approved Car drivers may accept Car passenger rides. General, Food, and Parcel Riders must not accept passenger rides.
- Preserve the existing Ride settlement: total 5% commission, split 2.5% Driver Incentive and 2.5% BLAZING-WAY income; the additional 2.5% Customer Discount is report-only and is not paid, deducted, or collected.
- Only Super Admin may change Ride commission and Ride operational settings.
- Food's fixed ৳1 Merchant Accepted Order fee and ৳1 Food Rider Accepted Delivery fee are separate from Ride commission.
- No in-app chat or calling. After assignment, only the two parties to that order may see each other's phone number; calls use the normal device dialer and are not recorded by the app.

## Release decision

**Not production-ready yet.** The repository contains substantial UI, rules, Android wrappers, and workflow scaffolding, but critical backend deployment, indexing, signing, and real-device/service-flow tests remain unverified or incomplete. Keep the APKs marked as testing builds until those blockers are cleared.


## Emergency Shopping Rider earnings protection — code-only update (2026-12-02)

- Added `EMERGENCY-SHOPPING-RIDER-EARNINGS-POLICY.md` to define upfront fee disclosure, customer approval of the final basket and price, purchase authorization, visit/work fees by cancellation stage, receipt/evidence requirements, and settlement safeguards.
- Updated `emergency-service.html` and `unified-rider.html` to explain that customers must approve the actual basket before purchase and that a Rider's disclosed visit/work fee and approved purchase cost are not erased by a later refusal.
- These pages remain prototypes. No emergency order creation, payment authorization, fee collection, Rider dispatch, consent ledger, cancellation charge, or wage settlement was activated by these UI/document changes. Fee amounts must be configured and disclosed by the authorized Super Admin before any such fee can be charged.


## Admin callable authorization alignment — code-only update (2026-12-02)

- Added `functions/admin-auth.js` and tests so the callable Super Admin gate recognizes only the fixed Super Admin UID already used by the Firestore security model, instead of relying on the legacy `request.auth.token.admin` custom claim.
- Updated `functions/index.js` to use that fixed-UID check and aligned its supported Admin role list with the current divisions (Ride, Food, Food Rider, Parcel, Support, System); the obsolete `finance` role is no longer accepted by these Admin callables.
- The two new Node tests passed in a local isolated run. No GitHub Actions run was returned for the commit, and the Functions change is not deployed to Firebase. Existing callable behavior must be verified in staging before use.
- This does not yet implement Admin country/service/area scope enforcement. That remains blocked until trusted order country/service/area fields, Firestore query constraints, callable authorization, and emulator tests are integrated together.


## Admin scope assignment preparation — code-only update (2026-12-02)

- Added strict `normalizeAdminAccessScope(role, input)` validation in `functions/admin-scope.js`: explicit ISO-2 country codes, only services permitted by the Admin's division role, non-empty explicit area IDs, duplicate/wildcard rejection, bounded list sizes, and no extra country-area mappings.
- Added Node tests for valid scope normalization and rejection of wildcard, cross-role, duplicate and incomplete scopes.
- Added callable `setServiceAdminAccessScope` in `functions/index.js`. It requires the fixed Super Admin UID, updates only an existing active Service Admin document, and writes an audit log.
- Added a Super Admin-only scope editor action to `admin.html`. It accepts a JSON scope and calls the new callable. The UI explicitly warns that saving scope does NOT yet enforce it on order/database access.
- Expanded Functions lint checks to include `admin-scope.js` and `admin-auth.js`.
- No GitHub Actions workflow run was returned for these commits. No Node test execution, Firebase Emulator test, Firebase deploy, or Firestore Rules publication has been verified in this session.

### Remaining blockers before assigning live production data access

1. Replace direct client-side Admin creation/role-change/disable writes in `admin.html` with trusted Admin callables. The current UI still contains direct Firestore writes and must be reconciled with callable-based account provisioning.
2. Audit and normalize trusted country/service/area fields on all order documents and all create/update callables.
3. Enforce Admin scope in Firestore rules and backend functions; constrain queries because Firestore Rules do not filter query results.
4. Add Firebase Emulator tests for cross-country, cross-service, cross-area reads/writes and role boundaries.
5. Deploy Functions and publish Rules only after explicit owner approval and successful staging verification.

**Important:** Scope assignment is now prepared in code but is not an access-control boundary yet. Do not assign production Admin access scopes or rely on them to restrict data until enforcement is complete.


## Admin management UI now uses trusted callables — code-only update (2026-12-02)

- Updated `admin.html` so creating a Service Admin calls `createServiceAdmin` rather than creating an Auth user in the browser and directly writing `adminAccounts`.
- Updated Admin role changes to call `changeServiceAdminRole`, and disabling an Admin to call `disableServiceAdmin`. This aligns those UI actions with the fixed-UID Super Admin authorization added to Functions.
- The Super Admin scope assignment control remains available and calls `setServiceAdminAccessScope`.
- The old secondary Firebase Auth initialization remains in the page but is no longer used for Admin creation; it can be cleaned up later after regression testing.
- These changes are in GitHub only. No Actions run, Firebase Functions deployment, Firestore Rules publication, or live Admin account operation has been verified.


## Order schema audit for Admin scope enforcement (2026-12-02)

- Confirmed existing customer Parcel and Business Delivery forms create `parcelOrders` and `businessDeliveryOrders` directly from the client. The payloads currently include customer/contact/address/status/timestamp fields, but do not include authoritative `countryCode`, `serviceKey`, `serviceAreaId`, or `currencyCode`.
- Existing Food order creation callable also writes its current order schema without those four scope/market identifiers. Existing Ride booking Firestore create rules allow only a fixed field list that does not include those identifiers; Ride creation therefore needs a coordinated rules + client/backend migration.
- Because those fields are absent or client-controlled, adding scope checks to current Firestore rules now would either break existing order creation/reads or create false security. Do not enable Admin scope as an access boundary until the fields are sourced from a trusted country/service-area registry and written consistently.
- Changed Admin division role now clears any prior `accessScope` so a previous role's narrower scope cannot be accidentally carried into a different division.


## Admin callable target validation — code-only update (2026-12-02)

- Hardened `changeServiceAdminRole` and `disableServiceAdmin` so they first require an existing `adminAccounts` record with a recognized Service Admin role. A signed-in ordinary customer UID can no longer be targeted through these Super Admin callables merely because its Firebase Auth user record exists.
- Both callables explicitly reject the fixed Super Admin UID in addition to the legacy Super Admin custom-claim check.
- Changed the Admin scope editor's sample area to an unmistakable placeholder. The Super Admin must replace it with an exact active service-area ID from the authoritative registry; the example is not a claim that a Dhaka area is configured.
- These are repository-only changes. No Functions deploy, Firestore Rules publication, live account operation, or production scope enforcement has occurred.


## Canonical service identifier alignment — code-only update (2026-12-02)

- Added `functions/service-catalog.js` as the shared source of truth for canonical service identifiers and division-role mappings.
- Admin scope validation and Country Service Registry validation now use the same canonical keys. Ride uses `bike_ride` / `car_ride`; Food uses `food`; Food Rider uses `food_delivery`; Parcel uses `parcel`, `business_delivery`, `emergency_medicine`, `emergency_grocery`, and `emergency_products`; Support and System use `customer_support` and `system`.
- Country Registry now rejects legacy camelCase service identifiers instead of silently accepting a second naming convention. Tests cover canonical-key acceptance/rejection and ensure every role mapping points to a known catalog key.
- Functions lint now syntax-checks `service-catalog.js`.
- This is a code/schema consistency improvement only. The live Firestore registry does not exist yet, existing order records still lack trusted market identifiers, and Admin scope is still not enforced by Firestore Rules or dashboard queries. No Firebase deploy or Rules publication occurred. A local isolated Node.js test harness using the current helper/catalog logic passed 17/17 Admin-scope and Country Registry tests. This was not a full repository `npm test` run and does not replace GitHub Actions or Firestore Emulator tests. GitHub Actions has not reported a validation run for these commits.


## Admin scope rollout safety gate — confirmed (2026-12-02)

- The live Firestore Admin role helpers still authorize by division role, not by country/service/area scope. This has deliberately not been changed yet.
- Current Ride, Food, Parcel and Business Delivery records and/or client write paths do not consistently carry server-trusted `countryCode`, `serviceKey`, `serviceAreaId`, and `currencyCode`. In particular, Parcel and Business Delivery create paths write directly from the customer client with only address text; area cannot safely be inferred from an unverified text address.
- Firestore Rules cannot filter broad queries. Every Admin dashboard query must be rewritten with the exact scope fields before scoped rules can be safely enabled. Otherwise an Admin may see query failures or broad-query authorization gaps.
- Next safe implementation sequence: (1) finalize authoritative service-area registry and trusted location resolution; (2) migrate order creation/dispatch to server-validated market metadata without changing current fare/fee policies; (3) update Admin list queries and detail reads; (4) add Firestore Rules scope predicates; (5) add Firestore Emulator tests for every role and cross-country/service/area denial; (6) stage, review and obtain explicit approval before publishing Rules or deploying Functions.
- No Admin scope enforcement was activated by the canonical service catalog commits. This is intentional to avoid breaking existing Bangladesh order access or granting false assurance.


## Server-managed Country Registry foundation — code-only update (2026-12-02)

- Added strict registry normalization and fail-closed eligibility checks for ISO country/currency identifiers, language tags, time zones, phone provider references, payment methods, policy versions, launch gates, canonical service keys, unique area IDs, geographic polygons, and per-area service allowlists.
- Omitted service keys normalize to `enabled: false` and `status: planned`. Active countries/services require all six launch gates (phone verification, payments, provider onboarding, compliance, support, localization), a configured OTP provider reference, at least one active local payment method, and an active area polygon with the requested service explicitly listed.
- Added Super Admin-only callable `saveCountryServiceRegistry`. It validates the complete registry, writes only `platformConfig/countryServiceRegistry`, and records an Admin audit log. It does not alter existing orders or enable any country unless a valid active configuration is explicitly supplied.
- Existing Firestore default-deny rule denies client access to unspecified `platformConfig` documents. Admin SDK callable writes are server-side.
- Added tests for planned defaults, invalid identifiers/configuration, polygons, service-area allowlists, provider/payment readiness, and activation gates. Tests are committed but GitHub Actions/Node execution has not yet been confirmed.
- No registry document has been written to Firebase; no Functions deployment or Rules publication occurred. Bangladesh area polygons, local payment setup, OTP provider references, and all operational/legal gates remain unconfigured. No country or service is live-enabled by this work.


## GPS service-area resolution — code-only update (2026-12-02)

- Added `isPointInPolygon` using GeoJSON-style `[longitude, latitude]` coordinate pairs.
- Added `resolveServiceAreaForPoint` to resolve a trusted GPS coordinate to exactly one active area that explicitly permits the requested service.
- Points outside all eligible areas are denied. Overlapping eligible polygons are treated as ambiguous and denied; the resolver never guesses an Admin/service market.
- Added unit tests for inside/outside coordinates, invalid GPS values, and overlapping-area denial.
- This is a pure helper only. No geocoding provider, authoritative Dhaka boundary dataset, GPS-to-order integration, Admin query filter, Firestore scope enforcement, Functions deployment, or Rules publication has been completed.


## Disabled Bangladesh registry fixture — code-only update (2026-12-02)

- Added `config/country-service-registry.draft.json` as a draft validation fixture only.
- Bangladesh is marked `planned`; all six launch gates are false; no service is enabled; no payment method, OTP provider reference, or service-area polygon is claimed.
- No Dhaka area ID or geographic boundary was guessed. Do not upload this draft to production.


## Order market metadata and Admin query-scope foundation — code-only update (2026-12-02)

- Added `functions/order-market-scope.js` with fail-closed checks for server-stamped order market metadata and the combination of Country Registry eligibility + Service Admin role/country/service/area scope.
- Orders without `marketMetadataVersion: 1`, `marketMetadataSource: "server_registry"`, and a server resolution timestamp are rejected as `order_market_metadata_unverified`. Existing legacy orders are not assigned guessed country, currency, service-area or service values.
- Added a query-scope builder that first validates the complete Admin scope, then emits explicit equality-filter tuples for `countryCode`, `serviceKey`, and `serviceAreaId`. Admin dashboards must issue scoped Firestore queries; fetching entire collections and filtering only in the browser is not an authorization boundary.
- Added unit tests for verified/unverified orders, inactive/mismatched registry data, Admin scope boundaries, and scoped query tuple generation. Added the helper to Functions syntax lint.
- These helpers are not yet wired into Admin dashboard queries, Firestore Rules, or order-creation callables. Existing client-side Parcel and Business Delivery creation remains unchanged. Do not publish Rules or deploy Functions until the coordinated migration and Emulator tests are complete.


## Registry and order-scope hardening — code-only follow-up (2026-12-02)

- Fixed a validator normalization omission: the six launch-gate booleans are now preserved in the normalized registry document, so a saved active registry remains eligible for subsequent server-side checks.
- An enabled service must now be listed in at least one active area's `serviceKeys`, not merely coexist with an unrelated active area.
- Added upper bounds of 500 total service areas and 20,000 polygon vertices across the registry to reduce Firestore document-size risk.
- Country registry document write and its Admin audit record now occur in a single Firestore transaction.
- Added regression tests for normalized launch gates and service-specific area coverage. These are committed; execution in GitHub Actions has still not been confirmed.


## Admin Dashboard query and Firestore role-boundary audit (2026-12-04)

Reviewed the current `main` versions of `admin.html`, `firestore.rules`, and `functions/order-market-scope.js`. This is a static source audit only; it is not a Firebase Emulator test and does not prove the currently published Firebase Rules match GitHub.

### Dashboard query inventory

- Ride Admin / Super Admin: reads `driverApplications`, online `driverPresence`, `rideBookings`, `driverPayments`, `depositRequests`, `platformSettings/rideCommission`, and completed/approved Ride records used for payment calculations.
- Food Admin / Super Admin: reads `foodCustomerProfiles`, `merchantProfiles`, `foodOrders`, `merchantWallets`, `foodRiderWallets`, and `foodWalletTransactions`.
- Food Rider Admin / Super Admin: reads `foodRiderProfiles` and `foodOrders`.
- Parcel Admin / Super Admin: reads `parcelRiderProfiles`, `parcelOrders`, and `businessDeliveryOrders`.
- Support Admin / Super Admin: reads the customer-authored `messages` collection-group query and replies under the individual customer's `customerInbox/{uid}/messages` path.
- Super Admin only: reads `adminAccounts`, `platformOffers`, and private Ride commission / Ride operations settings; publishes and edits offers.

### Positive source-level findings

- Dashboard role visibility and loader invocation are gated by the active Admin's single primary role; Super Admin is separately recognized by the fixed UID.
- Firestore Rules use active `adminAccounts/{uid}` role checks and a default-deny catch-all.
- Ride, Food, Food Rider, Parcel, and Support collection rules are separated by role. Food Rider Admin is intentionally allowed to read Food Orders and manage Food Rider profiles; Food Wallet ledgers remain Food Admin-only.
- Parcel order reads and assignment updates are limited to Super Admin / Parcel Admin, the owning customer, and the assigned approved Parcel Rider as appropriate.
- Customer Support collection-group reads are restricted to Super Admin / Support Admin and customer-authored messages.
- No direct cross-division Admin read permission was identified in the inspected explicit collection matches. This is a static review, not proof from execution.

### Launch-blocking findings

1. **Country / Service / Area scope is not enforced.** Dashboard order listeners still query entire collections without country/service/area equality constraints. `buildAdminOrderQueryScopes` and `getOrderAdminScopeDecision` exist but are not wired into the Admin UI, trusted order creation, or Firestore Rules. The scope editor itself warns that saved scope is storage-only. Do not treat assigned scope as an access-control boundary.
2. **Legacy order metadata is absent.** Existing Parcel and Business Delivery client writes, and the current Food order schema, do not carry trusted server-stamped market metadata. Existing records must not be assigned country/service/area values by guessing from address text or user preferences.
3. **System Admin has no dedicated dashboard loader/panel in the current role visibility map.** The role can pass the generic Admin login gate, but no System-specific section is shown or loaded. Define its exact responsibilities before treating that role as operational.
4. **Support Inbox availability depends on the collection-group index being enabled in the live Firebase project.** The repository index declaration alone does not prove live readiness.
5. **Rules and Functions deployment state remains unverified.** The inspected source is in GitHub. Do not infer that it is published to Firebase.

### Safe next implementation sequence

- Keep existing production query paths unchanged until a trusted market-metadata migration and server-side order creation path are ready.
- Add role-by-role Firebase Emulator tests for read/write denial across Ride, Food, Food Rider, Parcel, Support, System, and Super Admin.
- Define System Admin scope explicitly; until then, do not grant it operational data access.
- Implement server-stamped market metadata and constrained query paths as one coordinated migration; reject legacy/unverified records from scoped Service Admin access without disrupting the Super Admin's controlled legacy-review path.
- Only after emulator/staging tests and explicit owner approval, publish Firestore Rules or deploy Functions.

**Audit conclusion:** The current source has meaningful division-level role separation, but country/service/area restrictions are not live enforcement, System Admin's dashboard role is incomplete, and no emulator/staging proof or live Firebase deployment confirmation is available. The platform is not cleared for final launch.


## System Admin boundary and Firestore Emulator test harness (2026-12-04)

- Added a dedicated System Admin information panel to `admin.html`. It defines a restricted read-only future remit: technical health/diagnostics only, with no access to customer, driver, order, support, wallet, payment, commission, country/service activation, Admin management, or security-rule changes. The panel explicitly says live monitoring is not connected yet. It does not grant any new Firestore access.
- Added root `package.json` with test-only dependencies and a `test:firestore-rules` command using Firebase Emulator Suite.
- Configured Firestore Emulator port 8080 in `firebase.json`.
- Added `tests/firestore-rules.test.mjs` with seeded role fixtures and allow/deny tests for Ride, Food, Food Rider, Parcel, Support, System, and Super Admin boundaries; also tests Admin account management, private commission settings, offer publishing, and audit log access.
- Added `.github/workflows/validate-firestore-rules.yml` to run the suite on relevant pull requests and pushes to main.

### Verification status
- Test harness and workflow are committed to GitHub.
- The emulator suite has **not yet been run in this environment**; no pass/fail result is claimed until GitHub Actions reports one.
- The tests cover selected representative document reads and writes, not every collection, query shape, callable Function, or market-scope scenario. Additional coverage is still needed before launch.
- No Firebase production Rules publication, Cloud Functions deployment, live data migration, or billing-plan change was performed.

## Firestore Emulator security verification and Pages deployment (2026-12-04)

- GitHub Actions Firestore Rules workflow run #4 completed successfully after the six additional negative-path tests were added.
- **26/26 Firestore Emulator tests passed** in run [47372049705](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47372049705). Coverage includes active/inactive Ride Admin access, self-grant prevention, Customer own-versus-other Inbox privacy, unassigned Parcel Rider denial, and Parcel Admin denial for Food wallet data, in addition to the earlier role-boundary tests.
- GitHub Pages deployment run [47372049664](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47372049664) completed successfully. This confirms the repository's Pages workflow deployed the current `main` artifact; it does not prove Firebase Rules or Cloud Functions were deployed.
- This remains a representative emulator suite, not exhaustive coverage of every collection/query/callable or country/service/area scope. The Admin market-scope enforcement blockers above remain open.
- No Firebase production Rules publication, Cloud Functions deployment, data migration, or billing-plan change was performed.

## Firestore Emulator expanded regression verification and Pages deployment (2026-12-04)

- Expanded `tests/firestore-rules.test.mjs` with 10 additional negative/positive authorization cases covering customer wallet and wallet-transaction writes, Food wallet-ledger immutability, Food Rider Admin order-write denial, Parcel Rider self-assignment and invalid state skipping, active/inactive offers, own-user preferences, and driver-specific ride-offer reads.
- GitHub Actions Firestore Security workflow run #5 completed successfully for commit `d123d3d421ddfcbfdd99b9ab2ebc6fc9ee5b3e00`: **36 tests passed, 0 failed** (Firestore Emulator; Node test runner).
- GitHub Pages deployment workflow run #371 also completed successfully for that same commit.
- Workflow links:
  - Firestore Emulator tests: https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47373304619
  - Pages deployment: https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47373304675
- These checks validate the committed repository rules in the emulator and the Pages deployment workflow only. They do not prove that Firestore Rules or Cloud Functions are deployed to the live Firebase project, nor do they replace real-account/device tests.
- No Firebase Rules publication, Functions deployment, billing-plan change, or production data mutation was performed.


## Country / Service / Area validator regression fix (2026-12-04)

- Corrected the Country Registry validation regression: every enabled service must be explicitly covered by at least one active Service Area; the affected fixture now uses a correctly configured service.
- Implementation commit: `6a86c6506808133b91516faa5edf44dba94dd22e`.
- Test fixture commit: `777dc6935a2780b79b814fb386279c71ae6ba497`.
- Cloud Functions validation run #63 completed successfully: **50 tests passed, 0 failed, 0 skipped**. The run includes the formerly failing service-area validation cases and the Admin order-scope tests.
- Pages deployment run #377 completed successfully for the test-fixture commit.
- Links:
  - Cloud Functions tests: https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47375148945
  - Pages deployment: https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47375148931
- This validates the repository's Node.js unit tests and static Pages artifact only. It does **not** connect scope helpers to live Admin dashboard queries, migrate order creation to trusted market metadata, test live Firestore Rules, or prove Firebase deployment.
- The next launch blocker remains Admin market-scope enforcement. Existing Service Admin scope assignment is storage-only, and whole-collection Admin listeners must not be represented as safely scoped. A coordinated order-metadata + constrained-query + emulator/rules migration is still required.
- No Firebase Rules publication, Cloud Functions deployment, live registry write, production data migration, or billing-plan change was performed.

## Free-plan completion pass — 2026-12-07

- Owner decision: keep Firebase on the Spark Free plan ($0). No Blaze upgrade, billing-account attachment, paid provider activation, Firebase production deployment, PR merge, or production data mutation is authorized by this decision.
- Free-compatible repository work remains CI, Firebase Emulator tests, source/security review, dashboard code, and Android debug-build preparation. Emulator/CI success must not be described as live Firebase service availability.
- The latest full validation set confirmed in this audit is commit `25db3cbe01486e9c553d0426b78f2368bd36d185`: Admin Dashboard, Firestore Rules Emulator, Cloud Functions Emulator, Dependency Audit, and Browser E2E all completed successfully; Browser E2E reported 16/16 tests. Links: [Dashboard](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47677953926), [Firestore Rules](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47677954125), [Cloud Functions](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47677953924), [Dependency Audit](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47677953952), [Browser E2E](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47677954000).
- A preceding Browser E2E run on commit `7cd095e8157e082807c5d861cf0a5c6eb84592bb` failed because the dashboard remained hidden in the browser tests. The later `25db3cbe` dashboard visibility fix was followed by a successful Browser E2E run (16/16); the earlier failure is retained as history, not represented as the latest result.
- APK workflows can build unsigned/debug test APKs without Firebase billing. Signed release APKs still require the owner's original keystore and the four GitHub Actions signing secrets; those secrets must never be pasted into chat. No signed release is confirmed by this audit.
- Firebase Rules and Firestore indexes are repository-prepared and Emulator-tested, but their live Firebase publication/index readiness is not verified here. Publishing them requires authenticated Firebase project access and explicit release approval; it does not justify upgrading the billing plan.
- Cloud Functions/Scheduler-dependent automatic payout and scheduled escalation are not represented as active on Spark. GPS/SOS/OTP, payment rails, SMS provider, and identity verification still require their respective real-device/provider tests. Emergency delivery UI remains prototype-only until trusted dispatch and payment flows are connected.
- Production readiness remains **blocked** by trusted market-metadata migration and scoped queries for all sensitive datasets, live Rules/index verification, signed release builds, two-device tests, and provider integrations. PR #4 remains Draft and unmerged.

## Final Security Test pass — 2026-12-07 (PR head 536d315beed8ccdd14cd31122339976f8f000c59)

The latest GitHub Actions run set for this exact Draft PR head completed successfully:
- Admin Dashboard JavaScript syntax: PASS.
- Firestore Security Rules Emulator: **72 tests passed, 0 failed**.
- Cloud Functions validation: Node.js syntax and ride-settlement unit-test step passed; Callable Admin Scope Emulator completed successfully.
- Admin Browser E2E: **19 tests passed**. Coverage includes exact Support country/service/area ticket visibility and reply, disabled Support denial, Ride/Food/Food Rider/Parcel/System role panel boundaries, out-of-area order visibility, unscoped driver application/presence and wallet/ledger listener restrictions, in-scope Bike booking update, and Super Admin Emergency Stop save/reload.
- Dependency audits: root and Functions each reported **0 vulnerabilities**.

Workflow runs: [Dashboard](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47846765811), [Dependency Audit](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47846765979), [Browser E2E](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47846765838), [Cloud Functions](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47846765887), [Firestore Rules](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47846765851).

**Scope of this result:** these are CI and isolated Firebase Emulator tests only. They do not establish that live Firebase Rules/Functions are deployed, do not cover every production collection/query/role action, and do not prove resistance to real external attackers or device/network attacks. Remaining security launch gates include trusted market metadata + scoped access for driver applications/presence, profiles, wallets, deposits/payouts and Food/Parcel records; broader adversarial tests and authoritative GIS verification; live Firebase version verification; and real-device/provider validation. PR #4 remains Draft and unmerged. No production deployment, data migration, paid-plan change, or live financial action was performed.


## GPS Provider Market Scoping — implementation and emulator validation (2026-12-07, code head 1de9236b80349a6aa4c61d19e8fd1e234d2dae50)

Implemented on the Draft security branch:
- Driver, Food Rider, Merchant, and Parcel Rider registration pages request GPS coordinates. The client submits coordinates and accuracy only; the callable derives provider service type, resolves the coordinates against the server-managed Country Registry, and stamps `countryCode`, `serviceKey`, `serviceAreaId`, `currencyCode`, metadata version/source, and server resolution time. Onboarding coordinates are not stored in the provider profile.
- Provider profile creation and review transitions are server-only. `reviewProviderApplication` validates the active Admin role and the provider's exact market tuple before approving, rejecting, or suspending.
- Driver GPS presence is written through `updateDriverPresence`; the first verified online update also refreshes an existing approved Driver profile's market metadata. Driver presence and the four provider profile collections now have fail-closed, market-scoped Firestore reads.
- Admin Dashboard provider listeners now issue exact Country/Service/Area equality queries. Food Admin sees in-scope Merchant profiles and Merchant fee-ledger entries; Food Rider Admin sees in-scope Food Rider profiles and Food Rider fee-ledger entries; Parcel Admin sees in-scope Parcel Rider profiles; Ride Admin sees in-scope Driver applications and GPS presence.
- Market-specific Ride settlement and Food acceptance-fee ledger entries receive server-derived market metadata. Aggregate wallet balances, Passenger deposits, payout requests/preferences, and global payment summaries remain owner/Super Admin-only: these records can span multiple markets and must not be assigned one area or exposed by UI-only filtering.
- Country Registry polygon normalization now stores vertex maps (`{longitude, latitude}`) rather than nested arrays, because Firestore does not allow arrays nested inside arrays. The resolver accepts both JSON coordinate pairs and stored vertex maps; invalid inactive draft payloads remain subject to shard-size preflight.
- The legacy Driver login's Online action now uses the GPS-scoped callable instead of direct client writes.

Validation for code head `079e6391ad731229e080d66382c504944a882352`:
- Firestore Rules Emulator: **76/76 tests passed, 0 failed**, including server-only provider profile create/review checks — [run 47852861122](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47852524450).
- Cloud Functions syntax, unit tests, and real Auth + Firestore + Functions Emulator integration: **PASS**, including all four GPS application types, out-of-area rejection, scoped Merchant review, wrong-role denial, Super Admin review, and legacy Driver GPS market refresh — [run 47851846088](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47851846088).
- Admin Dashboard JavaScript validation: **PASS** — [run 47852860861](https://github.com/lazimhosen718-commits/blazing-way-admin/actions/runs/47852524746).
- Root and Functions dependency audits: **0 vulnerabilities** — [run 47851846084](https://github.com/lazimhosen-commits/blazing-way-admin/actions/runs/47851846084).
- Admin Browser E2E is still running; do not count it as passed until its workflow completes — [run 47851846074](https://github.com/lazimhosen-commits/blazing-way-admin/actions/runs/47851846074).

Remaining limits:
- Current Dhaka Country Registry entries noted in this audit are inactive and/or have no verified polygons. GPS onboarding therefore correctly fails closed until Super Admin supplies and activates accurate service-area boundaries; no boundary has been invented.
- Existing legacy Food Rider, Merchant, and Parcel Rider profiles without server-stamped metadata remain hidden from Service Admins until their market is revalidated. Driver profiles are refreshed on the first successful GPS-online update.
- Aggregate wallets, deposits, and payouts are not yet segmented into per-market ledgers and remain Super Admin/owner-only. They are not represented as fully scoped.
- These are CI and isolated emulator results only. No live Firestore Rules/Functions deployment, production data migration, PR merge, paid-plan upgrade, or production financial action was performed. PR #4 remains Draft and unmerged; Firebase remains on Spark Free.


## Provider GPS revalidation and market-ledger hardening — 2026-12-07

- Added `revalidateProviderMarket`: provider type and vehicle type are derived from the authenticated user's stored profile; fresh GPS is resolved against the active server Country Registry; only trusted market metadata is persisted; GPS coordinates are not stored; an audit event is written.
- Added explicit GPS revalidation actions to Food Rider, Merchant, and Parcel Rider dashboards. The action is user-triggered and does not block login if GPS permission is denied.
- Added `market-ledger.js` and tests. Ride settlement and Food acceptance-fee ledger entries now copy market dimensions only from complete server-registry-stamped source events. Partial, client-stamped, or legacy metadata stays unscoped.
- Important financial boundary: user-level wallet balances and aggregate deposits/withdrawals can span several markets. They are not attributed to the provider's current GPS area and remain Super Admin-only until a source-ledger allocation model is implemented. No Service Admin financial visibility was widened.
- Added emulator integration coverage for legacy Food Rider, Merchant, and Parcel Rider GPS revalidation, including fail-closed coordinates outside active areas.
- These changes are in Draft PR #4 only. Automated CI is pending; no merge, Firebase deployment, production migration, live financial action, or payout occurred. Dhaka's inactive draft polygons and device GPS spoofing limitations remain launch blockers.
