# Service Admin Country, Service and Area Access Scope

## Decision

Super Admin may grant a Service Admin access only to explicitly selected countries, division services and service areas. A Service Admin must not gain global access merely because they have a division role.

The primary `role` remains the division authority. The access scope narrows that role; it cannot grant a different division's service.

## Role-to-service boundary in the authorization helper

- `ride`: `bike_ride`, `car_ride`
- `food`: `food`
- `food_rider`: `food_delivery`
- `parcel`: `parcel`, `business_delivery`, `emergency_medicine`, `emergency_grocery`, `emergency_products`
- `support`: `customer_support`
- `system`: `system`

These identifiers are defined in `functions/service-catalog.js` and are shared by Admin scope and Country Registry validation. Unknown roles and services are denied.

## Proposed Admin account shape

```json
{
  "status": "active",
  "role": "food",
  "accessScope": {
    "countryCodes": ["BD"],
    "serviceKeys": ["food"],
    "serviceAreas": {
      "BD": ["dhaka-north", "dhaka-south"]
    }
  }
}
```

- `countryCodes`: ISO 3166-1 alpha-2 codes explicitly assigned by Super Admin.
- `serviceKeys`: canonical service identifiers, explicitly assigned by Super Admin and limited by the Admin's division role.
- `serviceAreas`: per-country stable area IDs from the trusted country/service registry.
- Missing, empty, malformed or wildcard scopes grant no access.
- Super Admin bypass is based only on the fixed trusted Super Admin identity, never a client-supplied field.

## Enforcement requirements before rollout

1. Firestore rules must check active role and explicit scope for each country/service/area-specific record.
2. Trusted callable Functions must perform the same check before reads or writes that bypass Firestore rules.
3. Admin dashboard visibility is presentation only, not an authorization boundary.
4. List queries must be constrained to assigned scopes. Rules do not filter unauthorized documents out of broad queries.
5. Audit every scope grant, change and removal, including actor, target Admin, old scope, new scope and timestamp.
6. Disabled Admin accounts remain denied; scope changes must take effect immediately.
7. New Admin accounts must receive explicit scopes. Existing accounts require reviewed migration; missing scope must not silently become worldwide access.
8. The registry must independently confirm that the country, service and area are active. An Admin scope cannot enable an unavailable service or country.
9. A division role must never be widened by adding another division's service key to the scope.

## Compatibility and rollout

- Preserve Bangladesh customer and ride behavior while a migration plan is prepared.
- Do not silently assign every existing Admin all countries or services.
- Before enforcing scopes on existing Admins, Super Admin must review and approve each account's country/service/area.
- The helper and tests are authorization building blocks only. They do not activate or change live permissions until all Firestore rules, Functions, dashboard queries and emulator tests are updated together.

## Example

A Food Admin assigned `BD` + `food` + `dhaka-north` can manage only Food records in that area. They cannot access Dhaka South, Parcel, Ride, or another country. A separate Parcel Admin may be assigned Saudi Arabia + Parcel + Riyadh.


## Order-level scope helper added (not yet enforced)

- `functions/order-market-scope.js` rejects legacy orders or client-only metadata. A record must carry server-stamped market metadata before a Service Admin can pass the combined registry + Admin scope check.
- The helper also builds explicit equality-filter tuples for the Admin's allowed country, service and area. Dashboards must execute one constrained query per tuple (or an equivalent provably constrained query); broad collection reads followed by browser-side filtering are not acceptable.
- Existing orders are not auto-migrated or assigned guessed market identifiers.
- This helper is not yet wired to Admin UI, Firestore Rules, or callable order creation. Treat it as a tested authorization building block only, not live enforcement.
