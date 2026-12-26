# BLAZING-WAY Global Account Control Worker

This Worker is an external privileged API for Firebase Spark projects. It does not use Firebase Cloud Functions and does not change the Firebase billing plan.

## Current API

All requests are POST JSON from the exact configured dashboard origin. Except for the non-sensitive `health` check, requests require `Authorization: Bearer <Firebase ID token>`.

- `{"action":"verifyConfig"}`: Super Admin-only, read-only live check. Verifies that the Worker can obtain a Google service-account token, read Firebase Auth users, and run a Firestore read query. Returns status flags only; it does not return account or document data and does not write anything. Use this after configuring secrets and bindings.\n- `{"action":"health"}`: unauthenticated deployment smoke check; reports only whether the project ID, dashboard origin, Firebase Web API key, and service-account secret are present (boolean flags only). It never returns secret values and does not validate secret correctness, IAM permissions, or Firebase connectivity. Security rejections (401/403/429/503) also emit structured Cloudflare Worker logs containing status, action, Cloudflare Ray ID and timestamp only; IPs, UIDs, email addresses, phone numbers and tokens are excluded.\n- `{"action":"recordLogin","appKey":"customer"}`: any authenticated account may append a successful sign-in event for its own verified UID. Allowed app keys: `customer`, `ride_rider`, `food_rider`, `parcel_rider`, `food_customer`, `merchant`, and `admin`. The endpoint ignores any client-supplied UID and writes a server-timestamped event under `loginEvents/{verifiedUid}/loginHistory`.
- `{"action":"loginHistory","limit":250}`: Super Admin-only collection-group query returning the newest login events with a stable timestamp/document cursor and a `nextPageToken`. Firestore client rules deny direct access; reads go through the Worker.
- `{"action":"list","limit":100,"pageToken":""}`: paginated Firebase Auth users (maximum 100 per request so role projection stays within Firestore batchGet limits). Returns UID, roles projected from the allowlisted Firestore profile collections (falling back to custom claims), disabled state, creation time and last login time. Email addresses and phone numbers are never returned to the browser.
- `{"action":"sendPasswordReset","uid":"..."}`: Super Admin-only reset request. The Worker resolves the registered destination server-side; the browser neither supplies nor receives an email address. The audit log stores only the target UID and action.
- Self-service email password recovery is available on the Admin, Ride Driver, Food Rider, Parcel Rider, and Merchant login pages using Firebase Auth `sendPasswordResetEmail`. Each page uses a generic success response to reduce account enumeration and handles Firebase throttling. This is separate from the Super Admin-only Worker reset action; actual delivery depends on Firebase Auth email/password and email-template configuration.
- `{"action":"setStatus","uid":"...","status":"hold"}`: disables sign-in for `hold` and `suspended`; `active` re-enables sign-in. The fixed Super Admin UID cannot be changed.
- `{"action":"remove","uid":"..."}`: writes an archive and audit entry, then deletes only the Firebase Auth identity. It does not cascade-delete Firestore order, payment, SOS, wallet or support records.

The endpoint accepts requests only from `ADMIN_ORIGIN` when configured and independently verifies the Firebase ID token against Firebase Auth. When Firebase returns `validSince`, the Worker compares the token `auth_time` with that server-returned revocation boundary and rejects revoked sessions; disabled accounts are also rejected. This complements, but does not replace, the Firestore Rules account-state gate. The caller must match the fixed Super Admin UID in source. The Worker service account key is never stored in Git.

## Cloudflare Worker configuration

1. Create a Cloudflare Worker named `blazing-way-global-account-control`.
2. Set `FIREBASE_PROJECT_ID=blazing-way` and `ADMIN_ORIGIN` to the exact HTTPS origin hosting the Super Admin dashboard.
3. Set `FIREBASE_WEB_API_KEY` as a Worker secret/variable from the existing Firebase web app configuration.
4. Add the Firebase service account JSON as secret `FIREBASE_SERVICE_ACCOUNT_JSON`. The service account must have only the minimum required Firebase Authentication user-management and Firestore document permissions. Never commit or paste the private key into chat.
5. Deploy with Wrangler from this directory after installing Wrangler and authenticating the Cloudflare account.
6. Run `npm install` and `npm test` in this directory; the test command runs the Worker security suite locally.
7. Deploy with `npx wrangler deploy --config wrangler.toml` after authenticating Wrangler to the Cloudflare account.
8. Verify the Worker URL, CORS origin, Super Admin-only denial, user listing, hold/restore, archive-before-delete, and audit log in a test Firebase project before connecting production UI.

## Important limitations / follow-up

- `lastLoginAt` is Firebase's latest sign-in timestamp, not a full historical login-event feed. The trusted collector and Super Admin viewer are implemented. Customer, Passenger, Ride Rider, Food Rider, Food Customer, Parcel Rider, Merchant and Admin login pages call the collector after profile/approval checks. The helper reads the Worker URL saved by Super Admin in the same browser origin; until that URL is saved and the Worker is deployed, events are not transmitted.
- Role display is projected from the known `adminAccounts`, `passengerProfiles`, `driverApplications`, `foodRiderProfiles`, `parcelRiderProfiles`, `merchantProfiles`, and `foodCustomerProfiles` documents. Unknown profile role values are ignored, and legacy custom-claim role labels are allowlisted before display (unknown values become `unassigned`). Verify these profile collections and the service account's Firestore read permissions in a test project before production use.
- Hold and suspended both disable Firebase Auth sign-in and write `accountControlStates` first so Firestore Rules revoke already-issued sessions. Restore enables Auth before setting the Firestore state to active, so a failed state write remains fail-closed.
- Phone OTP password recovery is intentionally not enabled: Firebase Phone Auth SMS requires a linked Cloud Billing account and is not available on Spark. Keep email password reset for the $0 requirement.
- Admin Phone OTP has a policy/UI scaffold only. It does not generate, send, or verify OTPs and does not invoke Firebase Phone Auth or any SMS provider. The helper is for local readiness checks and tests only; its boolean fields are not proof of phone ownership and must never authorize account recovery.
- Before any future real OTP rollout, the backend must independently authenticate the Admin, bind the verified phone number to that exact Admin UID using a provider-verified phone claim/result, prevent arbitrary client-side phone edits, enforce short expiry, one-time use, attempt/rate limits and audit events, and test account recovery end-to-end. Do not send OTP to a phone number merely typed into an Admin form. Keep this disabled until the owner explicitly approves billing/provider costs.
- No production deployment is performed by this repository change. Do not use until secrets, IAM permissions, tests and the Admin UI integration are completed.
- Do not delete Firestore business records when deleting an Auth identity. Retention, legal deletion requests and backup policy must be handled separately.


## Web App Check client preparation

- `account-control-client.js` now supports opt-in Firebase App Check token acquisition for the shared account-control login-history request. It uses the Firebase Web SDK v12.0.0 `ReCaptchaV3Provider` and sends the token as `X-Firebase-AppCheck`.
- The client remains inert when `window.BLAZING_WAY_RECAPTCHA_V3_SITE_KEY` is absent. The owner must configure the actual reCAPTCHA v3 site key for the registered Firebase Web app; never invent a key or commit a secret/private key. A reCAPTCHA site key is a public client configuration value, but it must be registered for the correct domain.
- When a site key is present but token acquisition fails, the optional login-history request is skipped; Firebase sign-in itself is not blocked. This preserves the current optional telemetry behavior while avoiding an ID-token-only downgrade for that request.
- This is not yet full Web App Check rollout: only the shared login-history client is wired. Other privileged dashboard Worker calls and all other Web clients must also obtain and attach App Check tokens before enforcement is considered.
- Worker enforcement remains disabled in `wrangler.toml`. Do not enable it until every supported Web and Android client has been integrated and staging-tested. Android Firebase App IDs still require confirmation from Firebase Console.

## Remaining authentication hardening gates

- The Worker currently verifies Firebase ID tokens, rejects disabled accounts, and checks the Firebase `validSince` revocation boundary when returned by Identity Toolkit. CI tests cover both earlier-than and exactly-at-boundary `auth_time` values. A real Firebase test-project run is still required before claiming end-to-end revocation behavior.
- Firebase App Check token verification is implemented in `src/app-check.js` and is invoked by the Worker for every non-health action when `APP_CHECK_ENFORCEMENT = "true"`. It verifies the RS256 signature against Firebase App Check JWKS, issuer, project audience, expiry, issue time, and an allowlisted Firebase App ID. Enforcement remains `false` in `wrangler.toml`: the shared browser client and native Android clients do not yet attach App Check tokens. The current allowlist contains only the known Web App ID; do not add Android IDs until each Firebase Android App ID is confirmed from the Firebase project. Before enabling enforcement, integrate token acquisition into every client, test all login and account-control flows in staging, and verify no supported client is omitted. Never commit or ship App Check debug tokens.
- Do not enable Firebase Authentication with Identity Platform or SMS MFA under the Spark Free / $0 constraint without the owner's separate billing approval. Firebase documents MFA as an Identity Platform upgrade feature; keep the current email-reset recovery path until an approved no-cost alternative is validated.
- Worker rejection telemetry is emitted to Cloudflare logs, but no alert delivery, anomaly correlation, retention policy, or on-call response workflow is configured yet.


## Read-only live configuration verification

After the owner configures the Worker variables, service-account secret, and all three Rate Limiting bindings, call the Worker from the exact Super Admin dashboard origin with a freshly signed-in Super Admin Firebase ID token:

```json
{ "action": "verifyConfig" }
```

A successful response confirms that the Worker can obtain a Google access token, read Firebase Authentication users, and execute a Firestore read query. It intentionally returns no user or Firestore record data. A failure means the corresponding secret, project selection, API enablement, or IAM permission must be corrected before connecting account controls. This check is read-only; it does not deploy the Worker, change accounts, or enable App Check.

Do not paste the service-account JSON, private key, Firebase ID token, or any secret into GitHub issues, source files, or chat. Configure them only through Cloudflare's encrypted Worker Secrets interface. Keep the Worker un-deployed until the owner completes the account-side setup and staging checks.
