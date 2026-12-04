# Country Registry Sharding Plan

Status: **partially implemented in Draft PR #4; not deployed and no migration has been executed.**

The code adds a schema-v2 storage path and a Super Admin-only migration callable. Existing production data remains in its current v1 document until a separately approved deployment and migration.

## Current v1 storage

The legacy registry is stored at `platformConfig/countryServiceRegistry` with all country records in one document. Order creation previously read that document directly.

## Draft PR #4 implementation

The current draft implementation uses:

- Root pointer: `platformConfig/countryServiceRegistry` with `schemaVersion: 2`, a sorted `countryCodes` list, and update metadata.
- Country shards: `platformConfig/countryServiceRegistryCountries/items/{ISO2}`, one normalized country record per document.
- Legacy backups: `platformConfig/countryServiceRegistryBackups/items/{backupId}`, created before a v1-to-v2 cutover.
- A Super Admin-only `dryRunCountryServiceRegistryMigration` callable that validates the complete registry and reports per-country sizes without writing.
- A Super Admin-only `migrateCountryServiceRegistryToV2` callable. It is idempotent after v2 publication, validates before writing, preserves a v1 backup, writes the shards and root pointer in one Firestore transaction, and records an audit entry.
- `getCountryServiceRegistry` assembles v1 or v2 data for the Super Admin editor. `saveCountryServiceRegistry` writes the v2 layout.
- Ride, Food, Parcel, and Business Delivery order creation use a shared transactional reader. It reads the root pointer and all referenced shards in one transaction so GPS decisions use a consistent snapshot. Missing or malformed v2 shards fail closed.
- A country shard is limited to 700 KiB to leave headroom below Firestore's 1 MiB document limit. The existing whole-registry validation caps remain in place.

## Tests added

- Shard size and country-count bounds.
- Legacy v1 read compatibility.
- v2 shard assembly and fail-closed behavior for missing shards.
- Atomic v1-to-v2 write shape and preservation of a legacy backup.
- Existing market/GPS and order-scope unit tests continue to run in the Cloud Functions workflow.

## Remaining before this is production-ready

1. Confirm the latest Cloud Functions test and syntax workflows pass on the final PR head.
2. Add Firebase Emulator integration tests for the actual callable transaction, Super Admin authorization, concurrent saves, missing shards, and rollback/backup recovery.
3. Add optimistic concurrency using an explicit registry version; current Firestore transactions prevent torn snapshots, but the callable API does not yet require a client-supplied expected version.
4. Add per-country reads and a spatial candidate index. Current v2 readers still assemble all country shards for each GPS resolution; this is a correctness-first initial migration, not yet the final global-scale read optimization.
5. Add an Admin Dashboard migration/preflight control and browser end-to-end coverage.
6. Review backup retention, restore procedure, and transaction-size limits with representative production-sized fixtures.
7. Obtain authoritative boundaries and complete the DNCC/DSCC geography verification independently of storage migration.

## Safety rules

- No country or service is activated by migration.
- The migration callable is Super Admin-only.
- A v1 backup and audit entry are written before the root pointer is changed, in the same transaction.
- If validation, shard sizing, or a shard read fails, the transaction does not publish v2.
- No production Firestore data, Rules, or Functions have been deployed or migrated by this draft work.
