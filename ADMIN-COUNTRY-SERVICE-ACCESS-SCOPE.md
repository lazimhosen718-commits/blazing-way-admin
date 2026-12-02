# Service Admin Country, Service and Area Access Scope

## Decision

Super Admin may grant a Service Admin access only to explicitly selected countries, services and service areas. A Service Admin must not gain global access merely because they have a division role.

The primary `role` remains the division authority (for example `ride`, `food`, `food_rider`, `parcel`, `support`, or `system`). The scope is an additional restriction, not a replacement for role checks.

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

- `countryCodes`: ISO 3166-1 alpha-2 codes, explicitly assigned by Super Admin.
- `serviceKeys`: canonical platform service identifiers, explicitly assigned by Super Admin.
- `serviceAreas`: per-country stable area IDs; area IDs must come from the trusted country/service registry.
- Empty, missing, malformed or wildcard scopes grant no access.
- A role and scope must both permit the requested operation.
- Super Admin bypass is based only on the fixed trusted Super Admin identity, never a client-supplied field.

## Enforcement requirements before rollout

1. Firestore rules must check both the Admin's active role and explicit scope for each country/service/area-specific record.
2. Trusted callable Functions must perform the same check before reads or writes that bypass Firestore rules.
3. Admin dashboard visibility is presentation only; it is not an authorization boundary.
4. List queries must be constrained to assigned scopes. Rules must not be expected to filter out unauthorized documents.
5. Audit log every scope grant, change and removal, including actor, target Admin, old scope, new scope and timestamp.
6. Scope changes must take effect immediately; disabled Admin accounts remain denied.
7. New Admin accounts must be created with explicit scope. Existing accounts must be migrated deliberately; missing scope must not silently become worldwide access.
8. The registry must independently confirm that the country, service and area are active. An Admin scope cannot enable an unavailable service or country.

## Compatibility and rollout

- Preserve Bangladesh's existing customer and ride behavior while a migration plan is prepared.
- Do not silently assign all existing Admins every country or every service.
- Before enforcing this on existing Admins, Super Admin must review and approve each account's country/service/area scope.
- Until Firestore rules, Functions, dashboard queries and emulator tests are updated together, this document and the helper tests are design/readiness work only. They do not activate or change live permissions.

## Example

A Food Admin assigned `BD` + `food` + `dhaka-north` can manage only Food records in that area. The same Admin cannot read Dhaka South, Parcel, Ride, or another country. A separate Admin may be assigned Saudi Arabia + Parcel + Riyadh.
