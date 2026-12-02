# BLAZING-WAY Country & Service Registry — Implementation Contract

Last reviewed: 2026-12-02  
Status: **Design contract only**. This file does not create a live Firestore registry or enable any country.

## Security boundary

The registry is authoritative only when read by trusted server code. A country dropdown, local storage value, user preference, document created by a customer, or client-side feature flag must never enable a country or service. Customers, riders, merchants, and service admins must not be able to create, edit, or activate registry entries.

Recommended Firestore location: `platformConfig/countryServiceRegistry` (single server-managed document for a small initial rollout) or a server-managed `countryServiceRegistry/{countryCode}` collection if it grows. Choose one representation before implementation; do not maintain two competing sources of truth.

## Country record contract

Each country record should contain:

| Field | Type | Rule |
|---|---|---|
| `countryCode` | string | ISO 3166-1 alpha-2 uppercase; document ID must match |
| `status` | enum | `planned`, `testing`, `active`, `paused` |
| `defaultLanguage` | BCP 47 tag | Must be in the reviewed language pack list |
| `supportedLanguages` | string[] | BCP 47 tags; no claim of full translation without review |
| `currencyCode` | string | ISO 4217 uppercase |
| `timeZone` | string | IANA time-zone identifier |
| `serviceAreas` | object[] | Explicit approved region/city/area IDs and geographic boundaries |
| `services` | object | Independent service gates listed below |
| `paymentMethods` | object[] | Only locally onboarded and tested providers |
| `phone` | object | E.164 country calling code and verified OTP provider configuration reference |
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

A service may be treated as available only when the country is `active`, that service is explicitly `enabled: true` and `status: active`, the requested service area is active, and all required provider, payment, verification, support, and compliance gates are satisfied.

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

No country other than Bangladesh is to be activated by this design document. This document does not change Firebase billing, deploy Cloud Functions, publish Firestore Rules, or modify live customer data.
