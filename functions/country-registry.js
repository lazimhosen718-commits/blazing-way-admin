"use strict";

/**
 * Pure, fail-closed country/service eligibility checks.
 *
 * This module is used by trusted Cloud Functions when creating Ride, Food,
 * Parcel, and Business Delivery orders. Client-supplied market identifiers
 * are never trusted; GPS resolution fails closed until an exact active area
 * polygon and all country launch gates have been validated.
 */

const COUNTRY_CODE = /^[A-Z]{2}$/;
const CURRENCY_CODE = /^[A-Z]{3}$/;
const { COUNTRY_SERVICE_KEYS } = require("./service-catalog");

const COUNTRY_STATUS = new Set(["planned", "testing", "active", "paused"]);
const SERVICE_STATUS = new Set(["planned", "testing", "active", "paused"]);
const AREA_STATUS = new Set(["planned", "testing", "active", "paused"]);
const LANGUAGE_TAG = /^[a-z]{2,3}(?:-[A-Z]{2})?$/;
const AREA_ID = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const REQUIRED_LAUNCH_GATES = ["phoneVerification", "payments", "providerOnboarding", "compliance", "support", "localization"];

function polygonCoordinatePairs(polygon) {
  if (!Array.isArray(polygon)) return null;
  const pairs = [];
  for (const point of polygon) {
    if (Array.isArray(point) && point.length === 2 &&
        Number.isFinite(point[0]) && Number.isFinite(point[1])) {
      pairs.push([point[0], point[1]]);
    } else if (point && typeof point === "object" && !Array.isArray(point) &&
        Number.isFinite(point.longitude) && Number.isFinite(point.latitude)) {
      pairs.push([point.longitude, point.latitude]);
    } else {
      return null;
    }
  }
  return pairs;
}

/**
 * Firestore cannot persist nested arrays. Accept [longitude, latitude] pairs
 * from JSON editors, but store normalized polygon vertices as maps so the
 * Country Registry can be saved to Firestore without INVALID_ARGUMENT.
 */
function firestoreSafePolygon(polygon) {
  const pairs = polygonCoordinatePairs(polygon);
  // Preserve malformed draft payload size for the registry preflight without
  // writing nested arrays to Firestore. Active areas are rejected earlier by
  // validPolygon, so this representation can exist only on non-active drafts.
  if (!pairs) return [{ invalidPolygonJson: JSON.stringify(polygon) }];
  return pairs.map(([longitude, latitude]) => ({ longitude, latitude }));
}

function validPolygon(polygon) {
  const inputPoints = polygonCoordinatePairs(polygon);
  if (!inputPoints || inputPoints.length < 3 || inputPoints.length > 500) return false;
  if (!inputPoints.every(([longitude, latitude]) =>
    longitude >= -180 && longitude <= 180 && latitude >= -90 && latitude <= 90
  )) return false;

  const points = inputPoints.map(point => [...point]);
  // Accept either an open ring or a GeoJSON-style ring whose last point
  // repeats the first. Remove that closing duplicate for topology checks.
  const first = points[0], last = points[points.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) points.pop();
  if (points.length < 3) return false;

  const same = (a, b) => a[0] === b[0] && a[1] === b[1];
  if (new Set(points.map((p) => p[0] + "," + p[1])).size < 3) return false;
  for (let i = 0; i < points.length; i++) {
    if (same(points[i], points[(i + 1) % points.length])) return false;
  }

  const cross = (a, b, c) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const onSegment = (p, a, b) =>
    Math.abs(cross(a, b, p)) <= 1e-10 &&
    p[0] >= Math.min(a[0], b[0]) - 1e-10 && p[0] <= Math.max(a[0], b[0]) + 1e-10 &&
    p[1] >= Math.min(a[1], b[1]) - 1e-10 && p[1] <= Math.max(a[1], b[1]) + 1e-10;
  const intersects = (a, b, c, d) => {
    const abC = cross(a, b, c), abD = cross(a, b, d);
    const cdA = cross(c, d, a), cdB = cross(c, d, b);
    if (((abC > 1e-10 && abD < -1e-10) || (abC < -1e-10 && abD > 1e-10)) &&
        ((cdA > 1e-10 && cdB < -1e-10) || (cdA < -1e-10 && cdB > 1e-10))) return true;
    return onSegment(c, a, b) || onSegment(d, a, b) ||
      onSegment(a, c, d) || onSegment(b, c, d);
  };

  let twiceArea = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    twiceArea += a[0] * b[1] - b[0] * a[1];
  }
  if (Math.abs(twiceArea) <= 1e-12) return false;

  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    for (let j = i + 1; j < points.length; j++) {
      if (j === i || j === (i + 1) % points.length || (j + 1) % points.length === i) continue;
      const c = points[j], d = points[(j + 1) % points.length];
      if (intersects(a, b, c, d)) return false;
    }
  }
  return true;
}

/** Polygon points are [longitude, latitude]. Boundary points count as inside. */
function isPointInPolygon(longitude, latitude, polygon) {
  const points = polygonCoordinatePairs(polygon);
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
      !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !validPolygon(polygon)) return false;

  let inside = false;
  const onSegment = (x, y, x1, y1, x2, y2) => {
    const cross = (x - x1) * (y2 - y1) - (y - y1) * (x2 - x1);
    if (Math.abs(cross) > 1e-10) return false;
    return x >= Math.min(x1, x2) - 1e-10 && x <= Math.max(x1, x2) + 1e-10 &&
      y >= Math.min(y1, y2) - 1e-10 && y <= Math.max(y1, y2) + 1e-10;
  };

  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (onSegment(longitude, latitude, xi, yi, xj, yj)) return true;
    const crosses = ((yi > latitude) !== (yj > latitude)) &&
      (longitude < ((xj - xi) * (latitude - yi)) / (yj - yi) + xi);
    if (crosses) inside = !inside;
  }
  return inside;
}

/**
 * Resolve a GPS point to exactly one active service area. Ambiguous overlaps
 * fail closed so the caller never guesses which Admin/service market applies.
 */
function resolveServiceAreaForPoint(registry, countryCode, serviceKey, latitude, longitude) {
  const deny = (reason) => ({ allowed: false, reason });
  const country = registry?.countries?.[countryCode];
  if (!country || country.countryCode !== countryCode || country.status !== "active") {
    return deny("country_not_active");
  }
  if (!COUNTRY_SERVICE_KEYS.includes(serviceKey)) return deny("invalid_service_key");
  const service = country.services?.[serviceKey];
  if (!service || service.enabled !== true || service.status !== "active") return deny("service_not_active");
  if (!REQUIRED_LAUNCH_GATES.every((gate) => country.launchGates?.[gate] === true) ||
      !country.phone?.otpProviderConfigRef || !Array.isArray(country.paymentMethods) ||
      !country.paymentMethods.some((method) => method.status === "active" && method.currencyCode === country.currencyCode)) {
    return deny("country_launch_gates_incomplete");
  }
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return deny("coordinates_invalid");

  const matches = (country.serviceAreas || []).filter((area) =>
    area && area.status === "active" && Array.isArray(area.serviceKeys) &&
    area.serviceKeys.includes(serviceKey) &&
    isPointInPolygon(longitude, latitude, area.boundaryPolygon)
  );
  if (matches.length === 0) return deny("outside_active_service_area");
  if (matches.length > 1) return deny("service_area_ambiguous");
  return { allowed: true, countryCode, serviceKey, serviceAreaId: matches[0].areaId };
}

/**
 * Validate and normalize a proposed server-managed registry document.
 * It does not write to Firestore or activate any country.
 */
function normalizeCountryServiceRegistry(input) {
  const deny = (reason) => ({ valid: false, reason });
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      !input.countries || typeof input.countries !== "object" || Array.isArray(input.countries)) {
    return deny("registry_invalid");
  }

  const countries = {};
  let totalServiceAreas = 0;
  let totalPolygonPoints = 0;
  const entries = Object.entries(input.countries);
  if (entries.length > 100) return deny("too_many_countries");

  for (const [code, raw] of entries) {
    if (!COUNTRY_CODE.test(code) || !raw || typeof raw !== "object" || Array.isArray(raw) ||
        raw.countryCode !== code || !COUNTRY_STATUS.has(raw.status)) {
      return deny("country_record_invalid");
    }
    if (typeof raw.currencyCode !== "string" || !CURRENCY_CODE.test(raw.currencyCode)) {
      return deny("currency_invalid");
    }
    if (typeof raw.timeZone !== "string" || raw.timeZone.length > 64 ||
        !/^[A-Za-z_+-]+\/[A-Za-z0-9_+\-/]+$/.test(raw.timeZone)) {
      return deny("timezone_invalid");
    }
    if (!Array.isArray(raw.supportedLanguages) || raw.supportedLanguages.length < 1 ||
        raw.supportedLanguages.length > 20 ||
        raw.supportedLanguages.some((tag) => typeof tag !== "string" || !LANGUAGE_TAG.test(tag)) ||
        new Set(raw.supportedLanguages).size !== raw.supportedLanguages.length ||
        !raw.supportedLanguages.includes(raw.defaultLanguage)) {
      return deny("languages_invalid");
    }
    const launchGates = raw.launchGates && typeof raw.launchGates === "object" && !Array.isArray(raw.launchGates)
      ? raw.launchGates : {};
    if (!raw.phone || typeof raw.phone !== "object" || Array.isArray(raw.phone) ||
        typeof raw.phone.countryCallingCode !== "string" ||
        !/^\+[1-9][0-9]{0,2}$/.test(raw.phone.countryCallingCode) ||
        (raw.phone.otpProviderConfigRef != null &&
          (typeof raw.phone.otpProviderConfigRef !== "string" || raw.phone.otpProviderConfigRef.length > 200))) {
      return deny("phone_configuration_invalid");
    }
    if (!Array.isArray(raw.paymentMethods) || raw.paymentMethods.length > 20 ||
        raw.paymentMethods.some((method) => !method || typeof method !== "object" ||
          typeof method.methodKey !== "string" || !/^[a-z][a-z0-9_]{1,39}$/.test(method.methodKey) ||
          !["planned", "testing", "active", "paused"].includes(method.status) ||
          method.currencyCode !== raw.currencyCode) ||
        new Set(raw.paymentMethods.map((method) => method.methodKey)).size !== raw.paymentMethods.length) {
      return deny("payment_methods_invalid");
    }
    if (typeof raw.policyVersion !== "string" || !raw.policyVersion.trim() || raw.policyVersion.length > 64) {
      return deny("policy_version_invalid");
    }
    if (raw.status === "active" && (!raw.phone.otpProviderConfigRef ||
        !raw.paymentMethods.some((method) => method.status === "active"))) {
      return deny("country_provider_gates_incomplete");
    }
    if (raw.status === "active" && REQUIRED_LAUNCH_GATES.some((gate) => launchGates[gate] !== true)) {
      return deny("country_launch_gates_incomplete");
    }
    if (!Array.isArray(raw.serviceAreas) || raw.serviceAreas.length > 200) {
      return deny("service_areas_invalid");
    }
    totalServiceAreas += raw.serviceAreas.length;
    if (totalServiceAreas > 500) return deny("too_many_service_areas");
    const seenAreas = new Set();
    const serviceAreas = [];
    for (const area of raw.serviceAreas) {
      if (!area || typeof area !== "object" || Array.isArray(area) ||
          typeof area.areaId !== "string" || !AREA_ID.test(area.areaId) ||
          !AREA_STATUS.has(area.status) || seenAreas.has(area.areaId)) {
        return deny("service_area_record_invalid");
      }
      if (area.status === "active" && !validPolygon(area.boundaryPolygon)) {
        return deny("active_area_boundary_invalid");
      }
      if (area.boundaryPolygon) {
        totalPolygonPoints += area.boundaryPolygon.length;
        if (totalPolygonPoints > 20000) return deny("too_many_polygon_points");
      }
      const areaServices = area.serviceKeys || [];
      if (!Array.isArray(areaServices) || new Set(areaServices).size !== areaServices.length ||
          areaServices.some((key) => !COUNTRY_SERVICE_KEYS.includes(key)) ||
          (area.status === "active" && areaServices.length === 0)) {
        return deny("service_area_services_invalid");
      }
      seenAreas.add(area.areaId);
      serviceAreas.push({
        areaId: area.areaId,
        status: area.status,
        serviceKeys: [...areaServices],
        ...(typeof area.label === "string" ? { label: area.label.slice(0, 100) } : {}),
        ...(area.boundaryPolygon ? { boundaryPolygon: firestoreSafePolygon(area.boundaryPolygon) } : {})
      });
    }

    if (!raw.services || typeof raw.services !== "object" || Array.isArray(raw.services) ||
        Object.keys(raw.services).some((key) => !COUNTRY_SERVICE_KEYS.includes(key))) {
      return deny("services_invalid");
    }
    const services = {};
    for (const key of COUNTRY_SERVICE_KEYS) {
      const gate = raw.services[key];
      if (!gate) {
        services[key] = { enabled: false, status: "planned" };
        continue;
      }
      if (typeof gate.enabled !== "boolean" || !SERVICE_STATUS.has(gate.status)) {
        return deny("service_gate_invalid");
      }
      if (gate.enabled && gate.status !== "active") return deny("enabled_service_not_active");
      if (gate.enabled && raw.status !== "active") return deny("enabled_service_country_not_active");
      if (gate.enabled && REQUIRED_LAUNCH_GATES.some((required) => launchGates[required] !== true)) {
        return deny("service_launch_gates_incomplete");
      }
      if (gate.enabled && !serviceAreas.some((area) =>
        area.status === "active" && Array.isArray(area.serviceKeys) && area.serviceKeys.includes(key)
      )) {
        return deny("enabled_service_without_active_area");
      }
      services[key] = { enabled: gate.enabled, status: gate.status };
    }

    // Final cross-record invariant: every enabled service must be covered by
    // at least one active area. Keep this check after all records are normalized.
    for (const [serviceKey, gate] of Object.entries(services)) {
      if (gate.enabled && !serviceAreas.some((area) =>
        area.status === "active" && area.serviceKeys.includes(serviceKey)
      )) {
        return deny("enabled_service_without_active_area");
      }
    }

    countries[code] = {
      countryCode: code,
      status: raw.status,
      currencyCode: raw.currencyCode,
      defaultLanguage: raw.defaultLanguage,
      supportedLanguages: [...raw.supportedLanguages],
      timeZone: raw.timeZone,
      launchGates: Object.fromEntries(REQUIRED_LAUNCH_GATES.map((gate) => [gate, launchGates[gate] === true])),
      phone: { countryCallingCode: raw.phone.countryCallingCode, otpProviderConfigRef: raw.phone.otpProviderConfigRef || null },
      paymentMethods: raw.paymentMethods.map((method) => ({ methodKey: method.methodKey, status: method.status, currencyCode: method.currencyCode })),
      policyVersion: raw.policyVersion,
      serviceAreas,
      services
    };
  }

  return { valid: true, registry: { countries } };
}

function getCountryServiceDecision(registry, countryCode, serviceKey, serviceAreaId, currencyCode) {
  const deny = (reason) => ({ allowed: false, reason });

  if (!registry || typeof registry !== "object" || Array.isArray(registry)) {
    return deny("registry_unavailable");
  }
  if (typeof countryCode !== "string" || !COUNTRY_CODE.test(countryCode)) {
    return deny("invalid_country_code");
  }
  if (typeof serviceKey !== "string" || !COUNTRY_SERVICE_KEYS.includes(serviceKey)) {
    return deny("invalid_service_key");
  }
  if (typeof serviceAreaId !== "string" || !serviceAreaId.trim() || serviceAreaId.length > 128) {
    return deny("invalid_service_area");
  }
  if (typeof currencyCode !== "string" || !CURRENCY_CODE.test(currencyCode)) {
    return deny("invalid_currency_code");
  }

  const country = registry.countries && registry.countries[countryCode];
  if (!country || country.countryCode !== countryCode) return deny("country_not_configured");
  if (country.status !== "active") return deny("country_not_active");
  if (!REQUIRED_LAUNCH_GATES.every((gate) => country.launchGates?.[gate] === true)) {
    return deny("country_launch_gates_incomplete");
  }
  if (!country.phone?.otpProviderConfigRef || !Array.isArray(country.paymentMethods) ||
      !country.paymentMethods.some((method) => method.status === "active" && method.currencyCode === country.currencyCode)) {
    return deny("country_provider_gates_incomplete");
  }
  if (country.currencyCode !== currencyCode) return deny("currency_mismatch");

  const service = country.services && country.services[serviceKey];
  if (!service || service.enabled !== true || service.status !== "active") {
    return deny("service_not_active");
  }
  if (!REQUIRED_LAUNCH_GATES.every((gate) => country.launchGates?.[gate] === true)) {
    return deny("service_launch_gates_incomplete");
  }

  if (!Array.isArray(country.serviceAreas)) return deny("service_area_not_configured");
  const area = country.serviceAreas.find((entry) =>
    entry && entry.areaId === serviceAreaId && entry.status === "active"
  );
  if (!area) return deny("service_area_not_active");
  if (!validPolygon(area.boundaryPolygon)) return deny("service_area_boundary_invalid");
  if (!Array.isArray(area.serviceKeys) || !area.serviceKeys.includes(serviceKey)) return deny("service_not_enabled_in_area");

  return {
    allowed: true,
    countryCode,
    currencyCode,
    serviceKey,
    serviceAreaId
  };
}

module.exports = { getCountryServiceDecision, normalizeCountryServiceRegistry, validPolygon, isPointInPolygon, resolveServiceAreaForPoint };
