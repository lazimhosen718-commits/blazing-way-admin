# Super Admin Device Monitoring — Privacy-Safe Implementation

Status: design specification only. This document does not enable device tracking, gallery access, or background collection.

## Product rules

- Gmail access, Gmail scanning, contacts, SMS, microphone, camera, and general file-system access are out of scope.
- Device monitoring is visible and opt-in on personal phones. A Super Admin role may view only data the device owner has deliberately shared for a stated BLAZING-WAY purpose.
- No hidden tracking, forced permission grants, permission bypass, silent gallery enumeration, or bulk gallery upload.
- A user can pause or revoke location sharing and selected-photo access at any time. The app must explain the effect before permission is requested.
- Super Admin access must be server-authorized, least-privilege, scoped, and audit logged. Other customers/riders must never see another person's device location or selected media.

## Live location sharing

1. Provide an explicit in-app setting: "Share live location with BLAZING-WAY Support/Super Admin".
2. Default is OFF. Explain purpose, recipients, update cadence, retention, and stop controls before opt-in.
3. Request Android runtime location permission. Request background location separately only after the user chooses continuous sharing and Android's permission flow requires it.
4. Use a foreground location service with a persistent Android notification while active. The notification must identify BLAZING-WAY location sharing and provide a stop action.
5. Stop collection on opt-out, permission revocation, account sign-out, or service termination. Do not claim GPS remains on when device GPS is disabled, the phone is powered off, or Android restricts execution.
6. Upload only minimum required fields: UID, timestamp, coordinates, accuracy (informational only), sharing state, and purpose/scope. Never treat GPS accuracy as proof of identity.
7. Apply server-side authorization, TLS, encryption at rest, bounded retention, rate limits, and access audit records. Do not expose raw location to unrelated roles.
8. The dashboard must show sharing state, last update timestamp, stale/offline state, and who accessed the location. It must not imply live tracking when data is stale.

## Gallery evidence

1. Use Android Photo Picker or Storage Access Framework.
2. The user chooses each image explicitly and sees a confirmation of the recipient and purpose before upload.
3. Do not request broad media permissions for this feature. Do not enumerate, sync, or upload the entire gallery or albums in the background.
4. Support revocation/deletion requests and record the evidence access audit. Store only selected items with an explicit retention policy.

## Company-owned managed devices

If BLAZING-WAY later issues company-owned devices, Android Enterprise device-owner management may be evaluated separately with written employee notice and applicable law review. It must not be used to covertly manage personal phones.

## Required tests before enabling

- Default-off state and consent capture.
- Denial, revocation, pause, sign-out, GPS-off, airplane mode, reboot, battery restriction, and network-loss behavior.
- Foreground notification visibility and stop action.
- Cross-user and non-Super-Admin read denial; Support Admin scope enforcement.
- Audit events for consent changes, location reads, and media access.
- Photo Picker returns only selected media; no broad gallery enumeration.
- Retention/deletion and export tests.
- Firebase Emulator/Rules tests plus Android instrumentation tests on supported API levels.

## Release gate

Do not enable this feature or merge/deploy it until Android runtime implementation, backend authorization/rules, privacy copy, audit/retention behavior, and all tests pass. Keep the existing PR in Draft.


## Binding privacy decision (2026-12-19)

The product owner has explicitly required that no Customer, Rider, Support Admin, or Super Admin browser can view another person's private identity data, including Gmail/email addresses, personal photos, or personal-device GPS. This requirement overrides earlier broad Super Admin monitoring concepts.

- Email/Gmail is owner-only. Super Admin browser clients cannot directly read profile email documents or Admin account documents. Do not return email addresses in dashboard lists, exports, logs, notifications, or analytics. Account control must use UID plus role/status and an email-reset action that sends the reset link without disclosing the address.
- Personal-device GPS sharing is disabled. The three location-sharing callables reject requests. Normal foreground GPS permission remains only for a user's active service request/ride workflow; it does not grant Super Admin monitoring access.
- Personal Gallery access is disabled except for an explicit user-selected evidence flow if separately approved and built. No Gallery browsing, scanning, backup, or bulk upload.
- Profile collections (Customer, Driver, Merchant, Food Rider, Parcel Rider and Admin account profiles) are owner-readable only in browser rules. No universal Super Admin read bypass exists; future/unlisted collections default to deny.
- Private conversations, security appeals, and emergency intake are not directly readable by Super Admin browser clients. Any future operational dashboard must use purpose-limited, privacy-filtered server summaries and must not expose contact details or message contents.
- Order and support schemas may still contain personal fields required for fulfilment. This privacy work is not complete until those fields are separated from operational records or redacted through server-side projections, and cross-role tests prove that only the assigned service participants receive the minimum necessary details.
- Existing Admin account-control features that expose Gmail/email must be revised before release. No release/merge until the complete privacy audit and tests pass.

This decision is stricter than the earlier device-monitoring concept. Do not interpret Super Admin status as consent to inspect personal data.
