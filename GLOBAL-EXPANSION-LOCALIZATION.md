# BLAZING-WAY Global Expansion & Localization Architecture

## Product direction
BLAZING-WAY is designed for a multi-country launch, with a unified Customer App and a unified eligible Delivery Provider network. Emergency Service includes Medicine, Grocery/Shopping, and Emergency Products.

## Non-negotiable separation
- Existing passenger Ride Engine remains separate and unchanged.
- Only approved Bike Drivers may accept Bike passenger rides.
- Only approved Car Drivers may accept Car passenger rides.
- General, Food, and Parcel Riders cannot accept Bike/Car passenger rides.
- Delivery orders may be offered to all appropriately verified and eligible provider types according to local service permissions and order requirements.

## Internationalization (i18n)
- App language is selected in Settings, with device-language detection as an optional first-run default.
- Use locale keys (BCP-47) and translation catalogues; do not hard-code interface text into screens.
- Keep Customer and Provider language preferences independent.
- Provide a translation review workflow; safety, payment, medicine, consent, and identity-verification text require human review.
- Support right-to-left layouts for Arabic, Urdu, Persian, and Hebrew.
- Use locale-aware number, date, time, and currency formatting.

## Country configuration
Each supported country needs a reviewed country pack: country code, calling code, currency, locale/time zone, address/postal format, service availability, payment rails, emergency/support contacts, identity checks, provider eligibility, tax/fee rules, and legal requirements.
Do not assume one country's service charge or provider verification rules apply globally. Bangladesh's current prototype fee concept (৳100 total, ৳80 provider / ৳20 platform) is a Bangladesh-only proposal until country-specific approval.

## Dispatch
One Delivery dispatch network may draw from approved Bike Drivers, Car Drivers, General Riders, Food Riders, and Parcel Riders where each provider is eligible for that delivery. Keep first-accept assignment and escalation, with server-side eligibility and atomic assignment checks.

## Current prototype scope
- Customer Emergency Service UI and Unified Rider UI are prototypes.
- Global Settings page demonstrates language/country/currency selection for a limited starter list.
- Selection is stored only in this browser/device for the prototype.
- The current starter catalogue is not a complete list of all world languages or countries; full launch requires maintained ISO language/country datasets, complete reviewed translation catalogues, and backend account preferences.
- No production order dispatch, payment, phone-number authorization, or translation backend is claimed by these prototype pages.

## Firebase account preference storage
- Customer and Rider locale preferences are stored separately at `userPreferences/{uid}/apps/customer` and `userPreferences/{uid}/apps/rider`.
- A signed-in user can read/write only their own preference documents; the Firestore rules validate the app scope and locale/country/currency field shapes.
- The web prototype loads the signed-in user's app-specific preference and falls back to device-local storage when signed out.
- The updated `firestore.rules` file must still be published in Firebase Console before cloud reads/writes will work in production. A GitHub commit alone does not publish Firestore rules.
- This stores preferences only; it does not mean every page is fully translated or every country is enabled.
