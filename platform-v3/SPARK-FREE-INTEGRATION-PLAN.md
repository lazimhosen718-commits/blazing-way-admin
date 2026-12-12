# Spark Free integration boundary and release plan

## Non-negotiable constraint

The project owner requires Firebase Spark Free: no billing account, no card, and no automatic Blaze upgrade. Treat this as a hard release constraint. Do not link billing, deploy Cloud Functions, enable paid Google Cloud services, or recommend a billing upgrade as an assumed prerequisite.

## Verified platform limitation

Firebase documents Cloud Functions for Firebase as requiring the Blaze plan for deployment. Local Emulator Suite testing is available without deployment, but a Spark project cannot deploy new or existing Cloud Functions. Therefore, the existing `functions/` source tree and its emulator tests are not proof that those functions are deployed or callable in the live Spark project.

References:
- https://firebase.google.com/docs/projects/billing/firebase-pricing-plans
- https://firebase.google.com/docs/functions/faq-and-troubleshooting
- https://firebase.google.com/docs/functions/get-started

## Current repository evidence

- `firebase.json` declares a Cloud Functions codebase at `functions/`.
- `functions/index.js` contains server-authoritative callables for rides, provider onboarding, food, parcel/business delivery, admin scope, support and finance.
- `emergency-service.html` is explicitly a preview-only form. Its submit action only renders a local preview; it does not create an order in Firestore.
- `emergencyDeliveryOrders` has no callable intake/assignment implementation in the inspected `functions/index.js`, and the inspected Firestore Rules do not define a matching customer create rule. The page must not be described as live ordering.
- The V3 candidate rules are isolated under `platform-v3/firestore.rules` and are not wired into `firebase.json`.

## Safe Spark-compatible work

1. Keep building and testing pure domain logic, validation, and security rules locally with the Emulator Suite.
2. Keep GitHub Pages as a static customer/admin interface only; never put service-account credentials, payment secrets, OTP secrets, or privileged credentials in browser JavaScript or the repository.
3. Use Firestore client writes only for narrowly scoped, untrusted intake records when rules can independently validate every security-critical field. Such records must not trigger dispatch, wallet changes, provider approval, or payment settlement.
4. Use Firebase Authentication and Firestore within Spark quotas; monitor daily reads/writes and the monthly project limits.
5. Keep emergency ordering, global rider matching, trusted GPS-to-market resolution, OTP completion, and wallet settlement marked NOT LIVE until there is a genuinely trusted backend that can run under the owner's no-billing constraint.

## Why direct browser writes cannot replace the server

A static GitHub Pages page cannot securely hold privileged credentials. Firestore Security Rules can restrict identity, document shape, ownership, and access, but they cannot safely turn arbitrary client-supplied GPS coordinates into a trusted server-side polygon resolution and then perform an atomic, audited dispatch/financial workflow. A browser-created order must never be treated as a verified, assigned, payable job.

## Release gate

Do not merge or deploy a customer-facing "live" claim for Emergency Delivery until:
- the selected backend architecture is compatible with Spark Free and has no hidden billing dependency;
- customer order creation is protected by emulator-tested rules;
- trusted market validation and rider eligibility are enforced outside untrusted client code;
- assignment, customer/rider privacy, OTP completion, cancellation and audit tests pass;
- real-device tests pass.

If no backend meeting the Spark constraint is available, keep the feature visibly marked as unavailable/preview rather than weakening security or silently upgrading the Firebase plan.
