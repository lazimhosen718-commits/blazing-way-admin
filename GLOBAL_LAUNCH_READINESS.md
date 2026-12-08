# BLAZING-WAY — Global Launch Readiness

Last audited: 2026-12-08
Repository: `lazimhosen718-commits/blazing-way-admin`

## Release decision

**GLOBAL PUBLIC LAUNCH: BLOCKED.** Do not mark every country active or advertise worldwide availability until each country passes its own launch gates and live-device checks. The current repository contains useful foundations, but the audit found launch-critical integrations that are not yet wired or verified.

## Verified repository facts

- Firebase configuration declares Firestore rules/indexes and a Node.js 20 Functions codebase.
- Country/service registry validation exists in `functions/country-registry.js`; its module comments explicitly say it is not wired into existing order flows.
- Admin authorization policy is global by service role, not country/area. The role helper, order-market helper, Super Admin compatibility callable, and Admin dashboard were updated to remove country/area restrictions. This does not yet prove every existing dashboard query and privileged callable is wired to those helpers; end-to-end authorization audit remains required.
- The Cloud Functions source includes ride dispatch, food order operations, and parcel/business-delivery OTP callables.
- The repository's existing CI validates code/tests; CI success is not proof that Firebase Rules or Functions are deployed to the live Firebase project.
- The current Functions source inspected in this audit does not expose a complete SOS/emergency dispatch callable flow.
- Country activation requires configured launch gates, an OTP provider reference, and an active payment method in the country currency. Placeholder references are not live integrations.

## Admin authorization policy

- Service Admin permissions are global across countries and limited by service role.
- Ride, Food, Food Rider, Parcel, Support and System Admins may operate their assigned service globally, subject to the Country Registry showing that market/service as active.
- Country Registry country/service/area rules configure service availability; they do not bind Admin IDs to a country or area.
- Super Admin retains all-country/all-service control. No other Admin may cross into another service role.

## Mandatory launch gates — every country separately

1. **Identity and legal:** country-specific company/merchant obligations, privacy notice, terms, consumer protection, worker/driver rules, tax and insurance review.
2. **Country configuration:** ISO country code, currency, calling code, timezone, supported languages, service areas, service-specific enablement and operational contacts.
3. **Phone verification:** real SMS/voice OTP provider configured, delivery and abuse limits tested, country-specific sender registration completed.
4. **Payments and payouts:** licensed/approved provider(s), local payment methods, settlement currency, refunds, chargebacks, reconciliation and payout tests.
5. **Service operations:** approved provider onboarding, document/face checks as legally permitted, customer support and emergency escalation.
6. **Location and dispatch:** fresh GPS permission + device location required, accurate country/service-area resolution, nearest eligible provider, timeout escalation, 200 km hard limit, spoofing/stale-coordinate tests.
7. **Security:** deployed Firestore Rules and indexes, server-side authorization for all writes and admin reads, least-privilege service-role permissions, audit logs, rate limits and secrets management.
8. **Emergency/SOS:** real backend dispatch, alert delivery, escalation and staffed response; a UI preview is not an emergency service.
9. **Quality:** emulator tests, security tests, real Android devices in each launch market, low-network/offline handling, accessibility and language checks.
10. **Release:** signed production APK/AAB, app-store compliance, privacy/data-safety declarations, monitoring, incident response and rollback plan.

## Safe rollout sequence

- Stage 0: internal test only; keep all public country/service records inactive.
- Stage 1: one country + one city/area + one service, after all gates pass.
- Stage 2: limited pilot with monitored support and provider coverage.
- Stage 3: add countries one at a time after local payment, OTP, legal and operations validation.
- Never activate a country solely because its ISO code or service-area polygon exists.

## Current blockers requiring owner/provider access

- Firebase live Rules/index deployment and verification.
- Firebase Functions deployment and runtime verification; confirm Spark-plan compatibility for each required function/trigger.
- Real OTP and payment provider credentials/contracts for each market.
- Complete SOS backend and staffed emergency response.
- End-to-end verification that every privileged callable and dashboard query enforces global service-role boundaries (without country/area Admin restrictions).
- Signed production Android release and real-device tests.
- Country-specific legal, support, payout and operations readiness.

## Status vocabulary

- **Code present:** source exists in the repository.
- **CI passed:** automated repository checks passed.
- **Deployed:** verified on the live Firebase/hosting project.
- **Live-tested:** verified end-to-end on real devices/accounts in the target country.

Never use these statuses interchangeably.
