# Dhaka Area Registry — Research Status

Updated: 2026-12-04

## Scope

The draft market plan covers both Dhaka North City Corporation (DNCC) and Dhaka South City Corporation (DSCC). These are administrative references only; they are not yet active BLAZING-WAY service areas.

## Verified administrative references

### DNCC

- A Bangladesh Gazette notice dated 21 July 2026 records the division of DNCC Ward 15 into Ward 15 and Ward 55 (reference: 46.00.0000.070.22.265.12(অংশ-1)-672).
- DNCC's official notice dated 4 November 2026 describes a *preliminary proposal* to split Ward 2 and create proposed Ward 56. It invited objections or suggestions through 15 November 2026. This notice alone does not establish that Ward 56 is finally approved or operational.
- DNCC's follow-up public notice dated 8 November 2026 (memo 46.10.0000.020.55.001.26-133) publishes a *preliminary boundary schedule* for the proposed Ward 2 and proposed Ward 56, including mouza/block lists and descriptive north/south/east/west limits. It states that objections/suggestions were due by 15 November 2026. The published schedule and attached 1:8500 base map are useful for administrative review, but the notice is still explicitly preliminary; a final Government/DNCC order and authoritative GIS polygon package have not been verified.
- Therefore, use Ward 55 as a gazetted administrative change, but keep Ward 56 in proposed/draft status until the final order and boundary schedule are verified.
- DNCC's older administrative map lists 54 wards and 10 zones. It predates the 2026 changes and must not be treated as a complete current ward register.

Sources:
- DNCC notice, 4 Nov 2026: https://objectstorage.ap-dcc-gazipur-1.oraclecloud15.com/n/axvjbnqprylg/b/V2Ministry/o/office-dncc/2026/10/942f2b00-1625-4bc2-8667-473c3c3a2a82.pdf
- DNCC notice and preliminary Ward 2 / Ward 56 boundary schedule, 8 Nov 2026, same official PDF, page 2: https://objectstorage.ap-dcc-gazipur-1.oraclecloud15.com/n/axvjbnqprylg/b/V2Ministry/o/office-dncc/2026/10/942f2b00-1625-4bc2-8667-473c3c3a2a82.pdf#page=2
- DNCC older administrative map: https://objectstorage.ap-dcc-gazipur-1.oraclecloud15.com/n/axvjbnqprylg/b/V2Ministry/o/office-dncc/2024/12/bbb660576ab842a3a47475713bedfe69.pdf
- Gazette reference for Ward 55 is indexed by the Local Government Division record: https://www.bdpolicylab.com/twin/o/Body/51

### DSCC

- A DSCC/JICA planning document depicts 75 numbered wards and ward boundaries.
- The document is useful as an administrative reference, but its map source is based on a 2018 ward-office survey. Obtain and verify the current official digital boundary layer before enabling GPS-based resolution.

Source:
- DSCC, *Future Vision of the Solid Waste Management in Dhaka South City Corporation*, ward map: https://objectstorage.ap-dcc-gazipur-1.oraclecloud15.com/n/axvjbnqprylg/b/V2Ministry/o/office-dscc/2024/12/cfda1edb78ef4c8e8bff78764f2aea4c.pdf

## Geometry and data-quality findings

- The BBS/OCHA COD-AB v03 dataset provides Bangladesh administrative boundaries through Admin 3 (including City Corporations), but it is not a verified current DNCC/DSCC ward-polygon dataset.
- A DNCC ward shapefile is publicly referenced in the DNCC Innovation Lab dengue-dashboard repository. Its sidecar metadata identifies WGS 84 / EPSG:4326, but the feature lineage includes edits through 2022-10-13 and the metadata contains legacy Ward 55/56 values with a `ward no. not okay` remark. The metadata file itself was regenerated in 2024. This is not a current authoritative boundary set for the 2026 Ward 55 gazette; do not activate it without DNCC confirmation and full topology/attribute validation.
- The Bangladesh NSDI report records ward-polygon layers held by both DNCC and DSCC. A directly downloadable, current, authoritative ward-polygon package has not yet been verified for both corporations.
- No ward polygon may be reconstructed from a screenshot, PDF map, centroid, postal address, or hand-drawn approximation and then treated as an authoritative GPS boundary.

Sources:
- BBS/OCHA COD-AB dataset: https://data.humdata.org/dataset/cod-ab-bgd
- Candidate DNCC shapefile repository and metadata: https://github.com/dnccinnovationlab/dengue-dashboard (SHP metadata: https://raw.githubusercontent.com/dnccinnovationlab/dengue-dashboard/main/DNCC_Ward_Boundary_poly_urp_f.shp.xml; PRJ: https://raw.githubusercontent.com/dnccinnovationlab/dengue-dashboard/main/DNCC_Ward_Boundary_poly_urp_f.prj)
- Survey of Bangladesh / NSDI report (ward polygon layers listed for DNCC and DSCC): https://sob.gov.bd/sites/default/files/files/sob.portal.gov.bd/page/b30298b4_cc50_461a_bf42_c11f76e5a4a1/2021-11-02-09-38-3026b5bebbd19d8948acffdbddc55106.pdf

## Additional NSDI boundary-layer discovery (candidate only)

A direct NSDI SuperMap data service exposes administrative level-4 ward datasets for both corporations:

- DNCC dataset identifier: `bgd_bnda_adm4_DNCC`.
- DSCC dataset identifier: `bgd_bnda_adm4_DSCC`.
- Service datasource: `https://server.nsdi.gov.bd/iserver/services/data-arcgis-3/rest/data/datasources/ArcGISFeatureServer`.
- Example DNCC feature metadata: `https://server.nsdi.gov.bd/iserver/services/data-arcgis-3/rest/data/feature/0-6-12?hasGeometry=false` identifies Ward No-02 / Pallabi, with `ADM4_PCODE=BD30266402`, `validOn=1605225600000` (2020-11-13), and an empty `validTo`.
- Example DSCC feature metadata: `https://server.nsdi.gov.bd/iserver/services/data-arcgis-3/rest/data/feature/0-5-7?hasGeometry=false` identifies Matuail (part) / Jatrabari with `ADM4_PCODE=BD30262980` and the same 2020 validity timestamp.
- The NSDI feature service uses WGS 84 geographic coordinates in its datasource metadata; the service itself reports a Web Mercator projected coordinate system for map operations. Geometry must be requested and transformed/validated explicitly before any use.

This is a useful official national geospatial discovery path, but it is **not yet an approval to activate any BLAZING-WAY area**. The exposed ward records carry a 2020 validity date and may predate later administrative changes, including the 2026 DNCC Ward 55 change and proposed Ward 56. The complete feature counts, geometry coordinate reference, DSCC coverage, current legal status, licence/terms, topology, overlaps, and boundary edge behavior still need verification against DNCC/DSCC and the relevant gazette. Treat these layers as candidate source data only; keep all BLAZING-WAY areas planned.

Reference:
- NSDI dataset catalogue: https://new.nsdi.gov.bd/datacatalog/
- NSDI administrative boundary feature service: https://server.nsdi.gov.bd/iserver/services/data-arcgis-3/rest/data/datasources/ArcGISFeatureServer
- DNCC sample feature: https://server.nsdi.gov.bd/iserver/services/data-arcgis-3/rest/data/feature/0-6-12?hasGeometry=false
- DSCC sample feature: https://server.nsdi.gov.bd/iserver/services/data-arcgis-3/rest/data/feature/0-5-7?hasGeometry=false
- NSDI FAQ states public catalog data can be accessed without sign-in and dataset-specific terms may vary: https://new.nsdi.gov.bd/faqs/

## BLAZING-WAY implementation gate

Keep all Dhaka ward entries in planned/draft state until the matching polygon source has been validated. An area may become active only after:

1. Its final administrative name/number and parent corporation/zone are confirmed.
2. The source dataset version, publisher, licence, coordinate reference system, and update date are recorded.
3. Polygon validity, self-intersections, overlaps, gaps, and boundary-edge behavior are tested.
4. GPS test points near each boundary resolve to exactly one intended area; ambiguous or outside points fail closed.
5. The trusted server resolves country, service, and area from coordinates and the server-managed registry. Client-supplied area IDs are never trusted.
6. The order creation path writes server-verified market metadata before a Service Admin can read that order.

Order-path migration status:
- Food ordering now requires delivery GPS coordinates, resolves them against the server-managed Country Registry inside the Firestore transaction, and stamps country/service/area/currency plus server-only metadata. The customer page obtains coordinates through the browser geolocation permission flow. This path remains unusable for an area until its registry polygon and launch gates are valid and active.
- Ride booking now uses the trusted `createRideBooking` callable. It requires Pickup GPS, resolves the market through the server-managed registry, and stamps server-verified Country/Service/Area/Currency metadata.
- Parcel and Business Delivery now use `placeParcelOrder` and `placeBusinessDeliveryOrder` callables. Their direct client-side Firestore create paths are denied by Rules; the callable resolves Pickup GPS and stamps the market metadata.
- Food ordering uses the trusted `placeFoodOrder` callable and server-side market resolution. The four order-creation paths remain unavailable in any market whose Country/Service/Area is not active and whose required launch gates are incomplete.
- GitHub Actions have passed for earlier callable commits. The latest global-control changes are still under CI validation; do not deploy until the latest Rules Emulator and Functions checks pass and end-to-end customer/admin tests are complete.
- Super Admin global controls are implemented in the draft: global platform enable/disable, emergency stop for new booking/dispatch intake, and per-service switches. Existing active trips/deliveries are not forcibly terminated by the emergency stop; they remain manageable for safe completion and emergency handling.

Do not merge this draft into production or deploy Firestore rules/Functions until those paths and their emulator tests are complete.
