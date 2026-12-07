# BLAZING-WAY — Market-scoped financial ledger boundaries

## Trusted market-event ledger

Market dimensions are copied only from the original server-registry-stamped business event. The shared helper `functions/market-ledger.js` requires all of:

- `countryCode`, `serviceKey`, `serviceAreaId`, and `currencyCode`
- `marketMetadataVersion: 1`
- `marketMetadataSource: "server_registry"`
- a server-resolved `marketMetadataResolvedAt` value

The helper deliberately returns no market fields for partial, client-stamped, legacy, or unverified records.

The Ride settlement ledger copies market fields from its Ride Booking. Merchant and Food Rider acceptance-fee ledger entries copy market fields from their Food Order. The source order/booking, not a provider's latest GPS location, is the authority for that transaction's market.

## Global wallet balances are not a market ledger

Passenger and Driver wallet balances are user-level aggregate balances. A person may have earned or deposited money across more than one service area. Therefore:

- Do not assign a wallet balance, deposit request, or aggregate payout to the provider's latest GPS area.
- Passenger deposit approval and global wallet summaries remain Super Admin-only.
- Driver payment recording and withdrawal review remain Super Admin-only.
- Service Admins may read only financial ledger events whose original source carries complete trusted market metadata and whose country/service/area matches their exact scope.
- No automatic payout or payment-provider transfer is implied by a ledger entry.

A future market-scoped payout must allocate the payment to source ledger entries/market partitions transactionally. Until that allocation exists, the global aggregate remains hidden from Service Admins.

## Legacy provider GPS revalidation

The `revalidateProviderMarket` callable derives provider type and Driver vehicle type from the authenticated user's server-side profile. The client supplies only current GPS coordinates and accuracy. The server resolves the point against the active Country Registry, stamps trusted market metadata, and writes an audit event. GPS coordinates are not stored in the profile. The callable fails closed when no active service area matches.

Food Rider, Merchant, and Parcel Rider dashboards now expose an explicit “GPS দিয়ে Service Area পুনরায় যাচাই করুন” action. It runs only after the user taps it and grants GPS permission; it does not silently change a profile on login.

## Not yet production-ready

- Dhaka draft service areas still need authoritative, verified polygons and Super Admin activation.
- Browser GPS can be spoofed; app/device attestation is not yet established.
- Passenger deposit and cross-market wallet/payout allocation remain global and Super Admin-only.
- CI/emulator tests do not prove deployed Firebase Rules/Functions.
- No production deploy, data migration, live payment, or payout was performed.
