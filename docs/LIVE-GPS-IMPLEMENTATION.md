# BLAZING-WAY Live GPS — implementation notes

## Implemented on the security branch

- Customer home (customer-app.html) now shows a live map after successful sign-in.
- Passenger dashboard (passenger-dashboard.html) shows a live map and current coordinates/accuracy after the passenger profile is verified.
- Both pages use browser/Android WebView geolocation with high-accuracy foreground updates.
- The map centers on the device's current location and shows an accuracy radius.
- Location watching stops when the page is hidden or unloaded and resumes when the page becomes visible again.
- The passenger dashboard can use the current GPS coordinates as the initial Pickup value when the field is empty.
- Existing active-ride participant sharing remains limited to the booking's rideLocations/{bookingId}/participants/{uid} records and is only started from the active booking tracking control.
- The home-map GPS preview is local to the signed-in device; it does not write location coordinates to Firestore.
- Customer GPS startup no longer statically imports Leaflet. If the map CDN fails, sign-in and GPS coordinate updates continue in text-only mode; the map is optional and its failure does not block the customer app module.
- Passenger dashboard also lazy-loads Leaflet. A map CDN failure no longer prevents the dashboard module from initializing or the device GPS coordinates from updating; route-map rendering still requires the map library.

## Not yet implemented or certified

- Background tracking after the app is closed or suspended. This requires native Android foreground-service design, a persistent notification, explicit user consent, battery policy handling, and additional security review.
- Automatic place-name/reverse-geocoding display; the preview currently shows coordinates and accuracy.
- End-to-end verification on physical Android devices across permission grant, denial, approximate location, disabled system Location, weak GPS, and network loss.
- Driver-side continuous tracking must be verified on the exact release branch/build; existing driver tracking code is not proof of real-device behavior.
- Firebase Rules must be checked against the exact rideLocations participant access model before production rollout.

## Privacy and safety behavior

- No background collection is enabled by these changes.
- GPS permission denial does not prevent manual address entry.
- VPN, foreign IP, or mobile network type is not used as a GPS permission or access decision.
- OpenStreetMap tiles are used for map display; availability depends on network access and the tile provider's usage policy.
- Do not deploy or merge until CI completes and physical-device tests pass.
