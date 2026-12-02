# BLAZING-WAY Global Platform Architecture & Rollout Plan

Last reviewed: 2026-12-02
Status: Architecture and implementation plan; NOT a declaration of worldwide availability.

## Product goal

Build one BLAZING-WAY platform that can be configured and operated country by country. A user may use a supported service only where that service has been explicitly enabled and its legal, operational, payment, safety, and support requirements have passed review.

Selecting a country, language, or currency in the current Global Settings prototype does not mean BLAZING-WAY operates there.

## Non-negotiable architecture

1. **Country-scoped launch controls:** Maintain a server-controlled country registry. Each country has an explicit status (planned, testing, active, paused) and independent service flags for passenger rides, food, parcel, business delivery, and emergency delivery. Default new countries and services to disabled. Client-side settings must never enable a service.
2. **Stable international identifiers:** Use ISO 3166-1 alpha-2 country codes, BCP 47 language tags, ISO 4217 currency codes, IANA time-zone identifiers, and E.164 normalized phone numbers. Keep display names and formatting separate from stored identifiers.
3. **Money safety:** Store amounts as integer minor units with an ISO currency code; never use floating-point arithmetic for balances, fares, fees, or settlements. Never add amounts in different currencies. FX conversion must be an explicit, timestamped quote with a recorded rate/source, not an implicit change to a booked fare.
4. **Local pricing:** Each active country/service needs its own reviewed fare, fee, tax, cancellation, refund, rider payout, and settlement configuration. Preserve Bangladesh's current approved business rules; do not copy BDT rates or fee policies into other countries.
5. **Address and geography:** Store structured country/region/city/postal/address fields where available plus validated map coordinates. Do not assume every country uses postal codes, districts, or the Bangladesh address format. Keep dispatch geographically partitioned by service area.
6. **Time correctness:** Store event timestamps in UTC and retain the applicable IANA time zone for local display and business-day reporting. Handle daylight-saving changes.
7. **Phone and identity:** Normalize numbers to E.164 and verify control of the number using an approved SMS/voice provider for that market. Country-specific identity, driving-license, vehicle, age, and background checks must be configured only after local legal review.
8. **Payment readiness:** Integrate payment providers only after merchant onboarding, supported-country checks, settlement currency, refunds, chargebacks, fraud controls, and local financial rules are reviewed. Never imply that a currency selector provides payment conversion or payment acceptance.
9. **Privacy and safety:** Apply data minimization, role-based access, participant-only order contact/location visibility, retention rules, incident handling, and local privacy requirements. No in-app call recording. Keep OTP secrets server-side and rate-limited.
10. **Localization:** Translate complete customer, rider, merchant, support, and admin flows—not only labels. Test right-to-left layouts, pluralization, number/date formatting, accessibility, and fallback language. Human-review legal, emergency, payment, and safety translations.

## Current repository observations

- `language-settings.html` and `assets/bw-global-settings.js` provide a first prototype with a limited country list and language strings. The settings page itself says localization and country packs are incomplete.
- `userPreferences/{uid}/apps/{customer|rider}` stores language, country, and currency preferences. These preferences are user choices, not authoritative country/service eligibility.
- Customer registration and several forms still contain Bangladesh-specific phone-number assumptions. Phone verification/SMS integration and country-specific validation are not established as globally ready.
- The customer-facing app and service workflows still contain Bangladesh-specific wording, BDT examples, and country-dependent assumptions.
- Firebase Cloud Functions, payment rails, SMS/OTP providers, live dispatch, and country-by-country compliance/operations have not been verified as globally deployed.
- The app's Firebase project is currently maintained on the Spark plan. Do not introduce paid infrastructure or claim a production backend is deployed without explicit owner approval and a confirmed plan.

## Rollout phases and acceptance gates

### Phase 0 — Protect Bangladesh baseline
- Preserve existing Ride and Food policy, role boundaries, Rider eligibility, and customer contact privacy.
- Add regression tests before changing shared fare, settlement, order, or permission logic.
- Keep all new country configurations disabled by default.

### Phase 1 — International data foundation
- Define and validate country, service-area, language, currency, time-zone, phone, and address schemas.
- Add server-side country/service availability checks to order creation, dispatch, pricing, and payment paths.
- Migrate money fields carefully with explicit currency codes and integer minor units; do not silently reinterpret existing BDT records.
- Add emulator/staging tests for country mismatch, unsupported service, cross-country order access, and currency mismatch.

### Phase 2 — Country packs
For each launch country, document and review:
- enabled services and exact operating cities/areas;
- languages and human-reviewed translations;
- local currency and price/fee/tax rules;
- phone verification provider and E.164 rules;
- address, map, geocoding, and emergency-contact conventions;
- provider onboarding and identity checks;
- payment, payout, refund, and dispute rails;
- consumer, worker, privacy, transport, food, medicine, and tax obligations;
- local customer support, incident escalation, and emergency procedures.

### Phase 3 — Controlled pilot
- Launch one country and a small service area at a time, with explicit owner approval.
- Test separate customer, rider, merchant, and admin accounts on real devices.
- Verify pricing, payment, refund, dispatch, GPS, SOS, OTP completion, contact privacy, support, and audit logs.
- Monitor crash rate, failed payments, fraud, late deliveries, safety incidents, and support response before expanding.

### Phase 4 — Multi-country scale
- Add regions only after the prior pilot passes its acceptance gates.
- Use country/region-level feature flags and operational dashboards.
- Add capacity planning, abuse prevention, observability, backup/restore, incident response, and disaster recovery.
- Re-review local law and provider availability periodically.

## Launch rule

BLAZING-WAY must not display a country/service as available merely because it appears in a dropdown. The server must confirm that the country, service, service area, provider capacity, payment method, and required verification are active. If any required dependency is missing, show that service as unavailable in that location.

## Immediate engineering priorities

1. Add a server-authoritative country/service registry and enforce it in every order-creation and dispatch callable.
2. Replace Bangladesh-only phone validation with E.164 normalization while preserving legacy Bangladesh local-number input safely.
3. Add currency codes to all money-bearing records and audit existing BDT data before any migration.
4. Add country/service isolation tests to Firestore rules and Cloud Functions.
5. Keep the Global Settings UI explicit that settings are preferences, not proof of service availability.
6. Do not deploy paid services, change Firebase billing, or enable a new country without the owner's explicit approval.

## Release status

**Not globally production-ready.** This document is a controlled implementation plan. Worldwide readiness requires working country-scoped backend enforcement, local integrations, legal review, operational support, and successful pilots in each launch market.
