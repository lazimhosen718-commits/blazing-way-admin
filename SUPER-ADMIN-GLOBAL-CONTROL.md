# BLAZING-WAY — Super Admin Global Authority

## Authority model

The immutable Super Admin identity is defined by the trusted UID in:
- `firestore.rules` (`isSuperAdmin()`)
- `functions/admin-auth.js` (`SUPER_ADMIN_UID`)

Super Admin is not an ordinary Service Admin. The Super Admin is global across every country, service, area, and division:
- Firestore reads bypass Service Admin country/service/area tuple filters for this identity. A recursive read-only Super Admin rule also grants visibility into new/future collections, so a new feature cannot silently hide its data from the platform owner.
- Admin dashboard listeners use the full-view path for this identity.
- Only this identity can create/change Service Admin accounts, save the Country/Service Registry, change global Ride settings, change commission rates, publish platform offers, and change Global Operations controls.
- The Super Admin does not need an `accessScope` document and cannot be narrowed by a Service Admin scope.

## Emergency and service controls

The Super Admin dashboard has a Global Control Center backed by the server-only callable:
`updateGlobalPlatformControl`.

Stored document: `platformSettings/globalOperations`.

Fields:
- `platformEnabled`: false blocks new service intake.
- `emergencyStop`: true blocks all new Booking/Order creation and Ride dispatch.
- `serviceEnabled`: per-service true/false switches for Bike Ride, Car Ride, Food, Food Delivery, Parcel, Business Delivery, 
- `updatedBy`, `updatedAt`: audit attribution.

The callable:
- Requires the immutable Super Admin UID.
- Validates the control fields and accepted service identifiers.
- Writes the settings with the Admin SDK; direct client writes are denied by Firestore Rules.
- Writes an append-only `adminAuditLogs` entry with previous and new values.

The server checks these switches in:
- `createRideBooking` (Bike and Car separately)
- `dispatchRideRequest`
- `placeFoodOrder`
- `createScopedDeliveryOrder` (Parcel and Business Delivery)
- `assignFoodRider` and `acceptFoodDeliveryAssignment` (Food Delivery intake/assignment)

If the control document does not yet exist, the pre-existing operating state is preserved. Once configured, an explicit false or Emergency Stop blocks the matching new intake/dispatch.

## Safe-stop behavior

Emergency Stop blocks new bookings/orders and Ride dispatch. It does not automatically terminate an active passenger ride, an accepted food delivery, or a parcel already in transit. Existing work must remain visible to authorized operators so they can complete it safely, resolve payment/refund issues, or handle emergencies. A global stop is not permission to discard customer funds or strand riders.

## Boundary between global authority and platform safeguards

Super Admin has no internal BLAZING-WAY country/area Admin scope restriction. Super Admin may configure, pause, or activate supported markets through the Country/Service Registry after review.

This global role does not disable authentication, immutable identity checks, server-side validation, audit logging, customer data protections, payment safeguards, or applicable law. It also does not make a country/service operational merely by bypassing a polygon: GPS order creation still requires an exact, validated active service area and complete launch gates.

## Deployment state

These changes are in draft PR #4 only. They have not been deployed to production Firebase. Do not merge or deploy until the latest Cloud Functions and Firestore Rules Emulator workflows pass, followed by end-to-end tests of global stop, per-service stop, restart, customer booking, dispatch, and safe handling of already-active work.

## Current worldwide registry capacity limitation

The current registry is still stored as one Firestore document at `platformConfig/countryServiceRegistry`. Its validator currently caps the registry at 100 countries, 500 total service areas, and 200 areas per country. This is a validation/storage ceiling, not a Super Admin access-scope restriction. It is not yet sufficient evidence of production readiness for all countries and all city wards worldwide. Before global rollout, migrate to a sharded country registry with a compact, trusted geographic country index, and test Firestore document-size limits and per-booking lookup cost. Do not bypass these limits by putting an oversized registry document into Firestore.


Emergency Medicine/Grocery/Product service switches are intentionally not exposed yet: there are no corresponding complete server-side order creation flows in the current repository. Add those switches only together with their trusted callable, market validation, dispatch/acceptance guards, and tests.
