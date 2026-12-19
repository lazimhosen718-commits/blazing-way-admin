# Android Device Monitoring Implementation Readiness

This repository currently has two native Android projects on this branch:
- `android-apk`: Customer WebView wrapper.
- `super-admin-android`: Super Admin WebView wrapper.

No native Ride Rider, Food Rider, or Parcel Rider Android project was found in the branch tree at the time of this review. Their packaging source must be located before claiming that device monitoring is installed in those APKs.

## Current verified native behavior

### Customer wrapper
- On app launch, requests Android foreground fine/coarse location permission so the customer can explicitly Allow or deny before selecting a service.
- After permission is granted, checks whether GPS or network location is enabled; if both are off, opens Android Location Settings for the customer to switch Location on. Android does not permit the app to silently enable the device GPS toggle.
- The trusted WebView origin is separately checked before WebView geolocation is granted.
- Does not implement a background location foreground service.
- Does not implement a persistent location-sharing notification.
- Does not yet connect launch permission to the separate consent-based Super Admin location-sharing callable; normal app geolocation permission is not consent to share location with Super Admin.
- Does not implement a background location foreground service or continuous monitoring upload.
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

1. Run the new Customer Android debug-build workflow and verify the permission/settings flow on physical Android devices and supported API levels.
2. Add a separate, clearly worded opt-in/revocation control for Super Admin location sharing; ordinary Android Location permission must never silently enable sharing.
3. Connect that opt-in to the Firebase callable contract and complete Firebase Emulator / test-project authorization tests.
4. Add a native Android foreground location service only for an explicitly active, disclosed sharing purpose, with a persistent notification and Stop action.
5. Add a Photo Picker bridge with a strict trusted-origin check and selected-item-only upload.
6. Add the Super Admin dashboard view, server authorization, stale-state display, and audit history.
7. Locate or create the separate Rider app native projects before including them in this feature.

## Release status

Not implemented end-to-end. No continuous GPS or Gallery access is active. Keep the PR Draft and do not merge/deploy until the full test matrix passes. This work must remain free-tier compatible; do not introduce a paid Firebase dependency.


## Privacy decision override (2026-12-19)

Personal-device GPS sharing to Super Admin is disabled by policy. Android foreground location permission remains only for the user's active service flow. It must not publish coordinates to a Super Admin dashboard. Gmail/email, private profile fields, personal Gallery contents, private messages, and personal GPS must not be exposed to Super Admin or other users. The server callable exports for personal-device location consent, publishing, and Super Admin viewing now reject requests. No background location service or gallery bridge may be added under this policy.

