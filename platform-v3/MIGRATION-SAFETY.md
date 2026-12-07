# V3 migration safety and legacy-data preservation

This plan is intentionally not executable against production. It defines gates for a future separately approved migration.

## Never overwrite or delete
Preserve all existing account IDs and auth identities, customer/provider profiles, bookings/orders, wallet balances, deposit requests, payout requests, payment references, immutable transaction history, support records, and audit logs. Do not “recalculate” historical balances and replace them. Do not infer market ownership from a user's current GPS.

## Required sequence
1. Freeze a documented source inventory (collection, document count, date range, currency, ownership).
2. Produce a read-only export/snapshot and verify restore in an isolated project.
3. Compute per-collection counts and canonical checksums.
4. Reconcile financial totals by user, currency, source event, and market. Any unexplained difference blocks migration.
5. Map each record to a V3 identity while retaining the original document ID and source path.
6. Import only into V3 shadow collections with batch IDs, source IDs, checksums, and idempotency keys.
7. Run read-only shadow comparisons and verify no duplicate posting, missing records, or changed historical values.
8. Test rollback by disabling V3 reads and returning to the untouched legacy read path.
9. Obtain explicit Super Admin approval for cutover; keep the legacy dataset retained and read-only through the agreed retention period.

## Financial controls
- Preserve existing balances as opening-balance evidence, not as a mutable client-set field.
- Opening entries require source snapshot ID, reconciliation report, currency, and an auditable approval event.
- Do not create money from GPS, current location, app install, or user-entered market scope.
- A payout request is not proof of payment. Mark paid only after a real external/provider transfer is confirmed.
- No automated payout/scheduler promise is made for Firebase Spark Free.

## Blocking conditions
Unknown currency, missing source event, duplicate identity, mismatched totals, missing backup, failed restore, unresolved ledger imbalance, unverified area boundaries, or missing explicit cutover approval blocks migration.
