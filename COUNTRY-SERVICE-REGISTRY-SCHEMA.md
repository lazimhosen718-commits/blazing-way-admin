# BLAZING-WAY Country & Service Registry — Implementation Contract

Last reviewed: 2026-12-02  
Status: **Implementation contract + code-only validator/callable**. No live Firestore registry has been written and no country/service is enabled.

## Security boundary

The registry is authoritative only when read by trusted server code. A country dropdown, local storage value, user preference, document created by a customer, or client-side feature flag must never enable a country or service. Customers, riders, merchants, and service admins must not be able to create, edit, or activate registry entries.

Chosen Firestore location: `platformConfig/countryServiceRegistry` (one server-managed document). The Super Admin-only `saveCountryServiceRegistry` callable validates and writes this document with an audit log. Firestore clients remain denied by the default-deny rule. Do not create a second competing registry.

## Country record contract

Each country record should contain:

| Field | Type | Rule |
|---|---|---|
| `countryCode` | string | ISO 3166-1 alpha-2 uppercase; document ID must match |
| `status` | enum | `planned`, `testing`, `active`, `paused` |
| `defaultLanguage` | BCP 47 tag | Must be in the reviewed language pack list |
| `supportedLanguages` | string[] | BCP 47 tags; no claim of full translation without review |
| `currencyCode` | string | ISO 4217 uppercase |
| `timeZone` | string | IANA time-zone identifier |\n| `launchGates` | object | Phone verification, payments, provider onboarding, compliance, support, and localization must all be explicitly true before activation |
| `serviceAreas` | object[] | Explicit approved region/city/area IDs, validated geographic polygon stored as `[longitude, latitude]` pairs, and per-area `serviceKeys` allowlist |
| `services` | object | Independent service gates listed below |
| `paymentMethods` | object[] | Explicit method key, status, and matching currency; active country requires at least one active method |
| `phone` | object | Country calling code and server-side OTP provider configuration reference; active country requires the provider reference |
| `policyVersion` | string | Reviewed local policy version |
| `updatedAt` | timestamp | Server timestamp |
| `updatedBy` | string | Authorized Super Admin UID or controlled deployment identity |

Each service gate must have `enabled: false` by default and an optional `status` of `planned`, `testing`, `active`, or `paused`. Supported keys:

- `bike_ride`
- `car_ride`
- `food`
- `food_delivery`
- `parcel`
- `business_delivery`
- `emergency_medicine`
- `emergency_grocery`
- `emergency_products`
- `customer_support`
- `system`

A service may be treated as available only when the country is `active`, all six launch gates are true, OTP and payment configuration is present, that service is explicitly `enabled: true` and `status: active`, and the requested active service area has a valid polygon and explicitly lists that service in `serviceKeys`. GPS points are resolved against polygons server-side; zero matches or overlapping matches are denied.

## Bangladesh compatibility rule

Do not bulk-edit existing Bangladesh user, ride, food, parcel, wallet, or payment documents as part of introducing this registry. Existing records may not contain a country code and may use BDT amounts or local phone formats.

Before enforcing the registry on existing Bangladesh traffic:
1. Inventory every order-creation and dispatch entry point.
2. Identify the authoritative source for a user's operating country and service area.
3. Add a backwards-compatible, server-side Bangladesh legacy resolver for existing records and supported BD flows.
4. Test all current Ride, Food, Parcel, Business Delivery, and emergency prototype paths against the existing policies.
5. Only then enable enforcement for a specific callable/flow behind a controlled rollout.

Never infer a country from a currency preference or a user-editable profile field alone. A location signal can help determine service area, but must be validated server-side against the order's pickup/delivery coordinates and configured boundaries.

## Required server enforcement points

Before a new order is created, the trusted backend must validate:
- authenticated customer and permitted account status;
- country and active service area;
- requested service gate;
- pickup/drop-off both belong to the permitted service area where applicable;
- service-specific eligibility and verification;
- currency equals the country's configured settlement currency;
- pricing/fees come from that country's approved server-side policy.

Before dispatch or acceptance, the backend must re-check:
- order country and service area;
- provider's approved role/type and country eligibility;
- provider is eligible for that exact service;
- provider is within the configured service area;
- order is still dispatchable and not already assigned.

The server must derive country/service eligibility from trusted configuration and validated order data, not accept `countryCode`, `currencyCode`, fare, fee, or role assertions from the client as authoritative.

## Fail-closed behavior

- Missing registry record: deny new-country service.
- Unknown country or service key: deny.
- Country paused: deny new orders and dispatch; preserve safe access to existing order history and support.
- Service paused: deny new orders/assignments for that service; preserve in-progress order completion and incident handling.
- Currency mismatch: reject; never silently convert or rewrite a booked amount.
- Registry read/configuration error: deny new orders rather than fall back to a client preference.
- Never expose registry write access to ordinary admins or end users.

Pausing a country/service must not strand an already accepted order. Existing assigned orders need an explicit, audited completion/cancellation policy.

## Test matrix required before activation

| Test | Expected result |
|---|---|
| Country missing | New order denied |
| Country planned/testing/paused | Production order denied |
| Country active, service disabled | Order denied |
| Service active, area outside boundary | Order denied |
| Pickup and drop-off in different unsupported areas | Order denied |
| Client submits a false country/currency | Server ignores/rejects it |
| Currency does not match configured country currency | Order denied |
| Rider role does not match service | Acceptance denied |
| Rider approved in another country only | Acceptance denied |
| Registry unavailable | New order denied safely |
| Country/service paused with accepted order | Existing order follows explicit safe completion policy |
| Existing Bangladesh record without countryCode | Legacy path preserves existing behavior and policy |

Tests must cover Cloud Functions and Firestore Rules using emulator/staging fixtures. A UI-only test is insufficient.

## Change control

Only the Super Admin-approved release process may activate a country or service. Every activation must record the policy version, service areas, payment and OTP provider readiness, compliance review, test evidence, approver, and timestamp.

No country is activated by this document or the code-only callable addition. The callable is not deployed. No Firebase billing change, Functions deployment, Firestore Rules publication, or live customer-data modification has occurred.


## Code implementation added (not deployed)

- `functions/country-registry.js` validates country codes, currency, language tags, time zone, phone provider reference, payment methods, policy version, launch gates, canonical service keys, unique area IDs, geographic polygons, and per-area service allowlists.
- Every service is disabled by default when omitted. Active countries/services are rejected unless all required launch gates are explicitly true, the OTP provider reference exists, a local payment method is active, and active areas have valid polygons and explicit service keys.
- `functions/index.js` exports `saveCountryServiceRegistry`, callable only by the fixed Super Admin UID. It writes `platformConfig/countryServiceRegistry` and an Admin audit log through the Admin SDK.
- The Firestore default-deny rule already denies client reads/writes to unspecified `platformConfig` documents. Admin SDK callable writes bypass client Rules by design.
- Do not call this callable until the real country/service-area boundaries, provider references, payment methods, and launch evidence have been reviewed. The code does not infer or invent Dhaka boundaries.


### GPS-to-area resolver

`resolveServiceAreaForPoint(registry, countryCode, serviceKey, latitude, longitude)` resolves a trusted GPS point against active polygons and the service allowlist. A point outside all active areas is denied. If two active areas overlap at the point, the result is denied as ambiguous instead of choosing one. Polygon coordinates are stored as `[longitude, latitude]`.


## Bangladesh draft fixture

`config/country-service-registry.draft.json` is a validation fixture only. It records Bangladesh as `planned`, leaves all launch gates false, has no service areas, no active payment methods, no OTP provider reference, and no enabled services. It intentionally does not invent Dhaka service-area IDs or geographic boundaries. Do not upload this draft as a production registry.


### Registry write safety

- The Super Admin callable writes the registry document and its audit record in one Firestore transaction; the configuration cannot be saved without its corresponding audit event.
- The validator preserves all six normalized launch-gate booleans in the saved registry, caps the total registry at 500 service areas and 20,000 polygon vertices, and requires each enabled service to appear in at least one active area's explicit `serviceKeys` list.
