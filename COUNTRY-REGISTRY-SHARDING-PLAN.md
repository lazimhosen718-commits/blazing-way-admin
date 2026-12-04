# Country Registry Sharding Plan

Status: design approved for implementation planning; **not implemented** in this PR head.
Production continues to use the existing single-document registry until a tested migration is delivered.

## Why this is required

The current trusted registry is stored at `platformConfig/countryServiceRegistry`. Its validator caps the document at 100 countries, 500 total service areas, 200 service areas per country, and 20,000 polygon points. All country records are serialized into one Firestore document and loaded by order-creation callables. This is a launch blocker for broad country/city/ward expansion and creates a single-document size and read-amplification risk.

Current consumers in `functions/index.js` include:
- `resolveOrderMarketForPoint` call sites for Ride, Food, Parcel, and Business Delivery.
- Country Registry Super Admin read/save callables.
- Any Admin Dashboard Registry editor using the callable response.

Do not change the storage layout until all of these consumers and emulator tests are migrated together.

## Target Firestore layout (schemaVersion 2)

- `platformConfig/countryServiceRegistryMeta`: small metadata document containing `schemaVersion: 2`, monotonically increasing `registryVersion`, `publishedAt`, `updatedBy`, and migration state. It must not contain all country records.
- `platformConfig/countryServiceRegistryCountries/{ISO2}`: one normalized country document per ISO-3166-1 alpha-2 code. Each document contains exactly one country's currency, timezone, languages, phone/payment launch gates, service switches, and service-area records. Keep document-size and polygon-point limits per country; do not restore a global 500-area ceiling.
- `platformConfig/countryGeoIndex/{cellId}`: compact, server-generated coarse spatial candidate index. Each cell contains only candidate country codes and the registry version. It is an optimization, not an authority: the server must load the candidate country documents and run exact polygon checks. If the cell is missing, stale, malformed, or produces ambiguous matches, fail closed.
- `platformConfig/countryServiceRegistryVersions/{version}`: immutable publication/audit metadata for rollback and traceability. No secrets or OTP credentials belong in public/admin-readable index documents.

The index must be generated only from normalized, server-validated country boundary data. Do not accept client-supplied index entries or client-supplied country/area IDs as authority. A coarse grid (for example, a documented geohash precision) is only a candidate lookup; exact country and service-area polygon checks remain mandatory.

## Safe migration sequence

1. Add pure helpers to normalize and validate one country record, validate the whole import manifest, and build deterministic spatial-index entries. Preserve the existing v1 validator during migration.
2. Add tests for one-country size limits, large total country counts, index cell edge cases, points on borders, no match, multiple-country overlap, stale index version, and malformed/missing shard documents.
3. Add a Super Admin-only dry-run callable that reads v1, validates every country, reports per-country byte size/area count/polygon count, and writes nothing.
4. Add a Super Admin-only migration callable with explicit expected `registryVersion`. It writes country shards and index entries in bounded batches, verifies every write, then atomically publishes the v2 metadata pointer. Never delete v1 during this stage.
5. Update order creation to read v2 only when the published metadata and index versions agree. If v2 is incomplete or stale, deny order creation; do not silently fall back to a stale v1 registry after v2 has been published.
6. Update `getCountryServiceRegistry` to assemble a complete read-only export from shards for the Super Admin editor, with pagination/size safeguards. Update `saveCountryServiceRegistry` to validate and publish shards with optimistic concurrency and append-only audit metadata.
7. Add dual-read comparison telemetry in non-production tests only; verify v1 and v2 decisions match for all existing draft fixtures before cutover.
8. Run Cloud Functions unit tests, Firestore Rules Emulator tests, callable integration tests, and browser tests for load/save/order creation. Only then consider a separate reviewed PR and controlled production migration.

## Required safeguards

- Super Admin-only writes and reads remain enforced by callable identity checks and Firestore Rules.
- Every publish operation records actor UID, old/new registry versions, changed country codes, and timestamp in append-only audit data.
- Never put OTP provider secrets in the registry; store only secret-manager/config references.
- Country/area activation remains fail-closed and requires verified legal boundaries and all launch gates.
- A shard write failure must leave the currently published version untouched.
- Concurrent updates must be rejected using an expected version / transaction precondition.
- No Firestore Rules, Functions, or production data are deployed by this design document.

## Acceptance criteria

- Registry size is no longer constrained by one Firestore document.
- A country can be read and validated independently without loading every other country.
- GPS resolution returns exactly one active country and one active service area, or denies.
- The index is never treated as proof of location.
- Migration is repeatable, auditable, bounded, and rollback-capable.
- Emulator and callable tests prove Service Admins cannot read or write registry shards or indexes.
