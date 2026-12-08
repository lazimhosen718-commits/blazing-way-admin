# BLAZING-WAY APK build matrix

The Android project builds five separate debug-installable APKs:

1. Customer
2. Super Admin
3. Driver
4. Rider (one shared app for Food Rider and Parcel Rider)
5. Merchant

Food Rider and Parcel Rider are combined into one Rider app. Its service availability must follow the active service settings and the authenticated rider's approved eligibility. The APK build itself does not replace or prove the live Firestore service-setting/authorization implementation.

Emergency is not a separate APK. Debug APKs are for testing and are not signed production releases.
