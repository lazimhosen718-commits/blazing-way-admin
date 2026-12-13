# BLAZING-WAY Rider Android Apps

This project builds three separate debug/testing APKs from the existing hosted Rider portals.

| Flavor | Android package | Start page |
|---|---|---|
| Ride | com.blazingway.rider.ride.debug | driver-dashboard.html |
| Food | com.blazingway.rider.food.debug | food-rider-login.html |
| Parcel | com.blazingway.rider.parcel.debug | parcel-rider.html |

Build locally with Gradle 8.9 and Android SDK 35:

    gradle --no-daemon clean assembleRideDebug assembleFoodDebug assembleParcelDebug

The GitHub Actions workflow build-rider-apks.yml creates one artifact per app. Artifacts are debug-signed, intended for testing only, and expire after 14 days.

The WebView accepts only HTTPS content from the BLAZING-WAY GitHub Pages host, blocks mixed content, requests device location permission when needed, and opens tel: links in the device dialer.

Packaging the existing web portals does not deploy Firebase backend services, publish Firestore Rules, complete rider verification, or prove that order dispatch and payment flows work in production. Food and Parcel features must be tested with approved rider accounts. Production release requires the owner's original release keystore; no signing secrets are stored here.
