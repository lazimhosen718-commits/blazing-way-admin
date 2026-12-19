# Android Device Monitoring Implementation Readiness

This repository currently has two native Android projects on this branch:
- `android-apk`: Customer WebView wrapper.
- `super-admin-android`: Super Admin WebView wrapper.

No native Ride Rider, Food Rider, or Parcel Rider Android project was found in the branch tree at the time of this review. Their packaging source must be located before claiming that device monitoring is installed in those APKs.

## Current verified native behavior

### Customer wrapper
- Requests foreground fine/coarse location when the trusted WebView origin asks for geolocation.
- Does not implement a background location foreground service.
- Does not implement a persistent location-sharing notification.
- Does not implement a consent ledger or a backend location-sharing upload.
- Does not implement a native photo picker bridge.

### Super Admin wrapper
- Hosts the admin WebView.
- Does not implement a device-location viewer or selected-gallery evidence viewer.

## Implementation boundary

Do not add `ACCESS_BACKGROUND_LOCATION`, a foreground service, or continuous upload until the product has:
1. An explicit opt-in and revocation UX in the customer app.
2. A documented backend endpoint and data contract for location-sharing events.
3. Firebase Rules / callable authorization allowing only the device owner to publish and only authorized Super Admin scope to read.
4. Retention, deletion, audit, and rate-limit behavior.
5. A persistent notification with a stop action and tested Android lifecycle behavior.

Do not add broad `READ_MEDIA_IMAGES` permissions. Gallery evidence should use Android Photo Picker / Storage Access Framework, returning only user-selected content. The upload flow must show recipient and purpose and must not silently sync albums.

## Required next engineering steps

1. Define the Firebase collection/callable contract and emulator security tests for opt-in location shares, reads, audit records, and revocation.
2. Add customer-app consent settings and a native Android foreground location service only after the backend contract is reviewed.
3. Add a Photo Picker bridge with a strict trusted-origin check and selected-item-only upload.
4. Add the Super Admin dashboard view, server authorization, stale-state display, and audit history.
5. Add Android instrumentation tests and CI for supported API levels.
6. Locate or create the separate Rider app native projects before including them in this feature.

## Release status

Not implemented end-to-end. No continuous GPS or Gallery access is active. Keep the PR Draft and do not merge/deploy until the full test matrix passes. This work must remain free-tier compatible; do not introduce a paid Firebase dependency.
