# V3 security and operational threat model

| Threat | Required control |
|---|---|
| Client forges role or market | Derive identity/role from verified server-side principal; check exact country/service/area per request |
| Admin accesses adjacent market | Exact tuple matching and deny-by-default; audit every privileged mutation |
| GPS spoofing | Treat GPS as a signal, reject poor accuracy, compare only to verified active server polygons; device attestation is a separate future control and cannot be guaranteed by GPS alone |
| Duplicate payment/withdrawal retry | Transactional unique idempotency key and immutable journal |
| Wallet balance tampering | No client writes; derive balances from balanced journal |
| Cross-currency mixing | Separate currency accounts and reject currency mismatch |
| Legacy data loss | Immutable source snapshot, checksums, restore drill, shadow import, no destructive migration |
| Insider/admin abuse | Immutable audit trail, least privilege, dual-control for sensitive financial actions as a future requirement |
| Unverified geography | Inactive until authoritative boundary source and legal/service approval are verified |

This document is a design baseline, not a claim that the listed production controls are already deployed.
