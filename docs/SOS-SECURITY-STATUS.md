# BLAZING-WAY SOS Security Status

Audit date: 2026-12-22
Branch: `security/ride-sos-response`
Pull request: #12 (Draft; not merged)

## Code present in this branch

- Public SOS and private Ride SOS creation are Callable Function paths; direct client Firestore creates are denied by Rules.
- Public SOS validates the signed-in Customer profile, profile phone, GPS coordinates and trusted Country/Service/Area registry before server-stamping market metadata.
- Ride SOS validates the Customer's own Ride, accepted/in-progress lifecycle, assigned approved Bike/Car driver, profile phone and GPS values.
- Ride SOS re-reads the Ride, Customer, existing SOS record and assigned Driver in one Firestore transaction before creating the alert. This prevents stale pre-transaction reads from creating an alert after a Ride state/assignment change and prevents duplicate per-Ride alerts.
- SOS GPS accuracy accepts any finite non-negative numeric value; no arbitrary accuracy cutoff is applied.
- Customer may cancel their own open/acknowledged alert. Only the assigned approved driver may acknowledge and resolve. Customer identity, phone, GPS, driver assignment and creation time remain immutable.
- Super Admin has read-only oversight of private Ride SOS. Support Admin Public SOS scope does not grant access to private Ride SOS.
- Policy unit tests cover Customer ownership, active Ride states, approved Bike/Car driver eligibility, and rejection of unapproved/Food/Parcel drivers.

## CI status

The five required workflows on the latest recorded pre-policy-test commit passed:
- Admin Scope validation
- Cloud Functions validation
- Customer/Admin Dashboard JavaScript validation
- Firestore Rules Security Tests
- Firestore Rules validation

A new CI run is required for the latest policy extraction and added tests. Do not mark those tests as passed until the run for the current PR head completes successfully.

## Not deployed / not live-verified

- Firebase Callable Functions are not deployed. The current Spark-only / $0 constraint prevents assuming a deployable Cloud Functions runtime.
- Firestore Rules and indexes in this branch are not published to the live Firebase project.
- The active Country/Service/Area registry is not configured and verified against a real service area.
- No real Customer → Support Team → assigned Driver SOS end-to-end device test has been completed.
- Staffed Support coverage, escalation/response time and operational readiness have not been verified.
- No production SOS service may be advertised or activated based only on this repository code or CI.

## Release gates

1. Select and security-review a Spark-compatible trusted backend before enabling SOS. Never expose a service-account private key to browser/APK clients or open direct Firestore writes to bypass the callable boundary.
2. Configure a least-privilege server credential only in the chosen backend's secret store; verify token validation, App Check, origin, rate limiting, audit logging and Firestore transaction behavior.
3. Configure and verify real Country/Service/Area registry records and keep unapproved markets inactive.
4. Publish Rules/indexes only after review and owner approval.
5. Run emulator tests and real-device end-to-end tests with Customer, assigned approved Driver and Support/Super Admin accounts.
6. Confirm staffed support operations, escalation and incident response before any public launch.

No PR merge, Firebase Rules/index publication, billing-plan change or production deployment is authorized by this status document.
