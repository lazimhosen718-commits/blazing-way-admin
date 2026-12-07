# Release blockers — must pass before launch

| Area | Required evidence | Current status |
|---|---|---|
| Customer app | New V3 screens, auth, booking, cancellation, activity and permissions tested on Android | Not integrated |
| Driver app | Application, identity review, online presence, dispatch, navigation, payout screens | Not integrated |
| Food | Merchant menu/order accept, preparation, food rider assignment and fee settlement | Domain rules only |
| Parcel | Provider acceptance, pickup, tracking, OTP completion | Domain rules only |
| Wallet | Firebase transactional adapter, immutable journal, balance projection, concurrency/idempotency tests | Domain rules only |
| Deposit | Selected provider, merchant credentials, webhook signature verification and sandbox/live test | Blocked on provider account |
| Withdrawal | bKash/Nagad/Rocket/bank payout integration and reconciliation | Blocked on provider agreement |
| Admin | V3 Auth-backed console, exact scope enforcement and audit trail | Integration contract only |
| Firestore | Rules wired to isolated Firebase project and emulator adversarial tests | Candidate rules only |
| GPS | Verified legal boundary polygons, Android permission lifecycle, real device and spoof-risk test | Pure polygon logic only |
| OTP/SMS | SMS vendor credentials, rate limits, expiry, replay prevention and delivery test | Not connected |
| Release APK | Release keystore/signing configured securely, signed artifacts, install and smoke tests | Not verified |
| Production | Backup/restore drill, security review, data reconciliation and explicit approval | Not performed |

Never put service account keys, keystore passwords, OTP vendor secrets or payment API secrets in Git or chat. Use GitHub Actions secrets/Firebase secret management when the owner configures them.
