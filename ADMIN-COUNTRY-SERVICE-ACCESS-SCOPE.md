# Global Service Admin Authorization Policy

## Approved decision

Service Admin accounts are **global by service role**. An Admin is not assigned to a country, city, division, or service area.

- Ride Admin: Bike and Car Ride operations in every country where those services are active.
- Food Admin: Food operations in every country where Food is active.
- Food Rider Admin: Food delivery operations in every country where Food delivery is active.
- Parcel Admin: Parcel, Business Delivery and approved Emergency Delivery operations in every country where those services are active.
- Support Admin: Customer Support operations globally, limited to support permissions.
- System Admin: system diagnostics globally, read-only and limited to technical health.
- Super Admin: all countries and all services.

A role never grants access to a different service. The fixed trusted Super Admin identity is the only full-access bypass.

## Country Registry is separate

Country Registry controls market configuration only: country activation, currency, timezone, language, OTP provider reference, payment methods, service activation and operational service areas. It may deny an order because a country/service/area is not active, but it must never restrict an Admin's role to one country or area.

## Authorization requirements

1. Every privileged backend operation checks the authenticated UID, active Admin record and canonical service role.
2. Firestore Rules use the active role helpers for each service collection; client-side dashboard visibility is not a security boundary.
3. Queries must be constrained to the Admin's canonical service collections/keys and paginated. Country and area filters may be used for market operations, not as Admin permission boundaries.
4. Super Admin-only actions (Admin creation/role changes, country registry configuration, financial platform settings and security administration) remain Super Admin-only.
5. Disabled Admins are denied immediately.
6. Audit role creation, role changes, global access confirmation and disabling.
7. Legacy `accessScope.countryCodes` and `accessScope.serviceAreas` values are obsolete. They must not restrict or expand permissions and should be cleared by the Super Admin global-access confirmation callable.

## Implementation status

- `functions/admin-scope.js`: global service-role decision helper.
- `functions/order-market-scope.js`: validates server-stamped order market against Country Registry, then authorizes Admin globally by service role.
- `functions/index.js`: `setServiceAdminAccessScope` is retained as a compatibility callable but clears legacy country/area scope and confirms global service-role access.
- `admin.html`: Super Admin dashboard displays global service permissions and offers a confirmation action.
- Unit tests cover cross-country same-service access and cross-service denial.

These code changes do not by themselves deploy Firebase Functions or Firestore Rules. Existing dashboard query paths and every privileged callable must still be audited before claiming end-to-end enforcement. Country Registry launch gates remain mandatory.
