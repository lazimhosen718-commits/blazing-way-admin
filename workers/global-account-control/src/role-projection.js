const ADMIN_ROLES = new Set(["ride", "food", "food_rider", "parcel", "support", "system"]);

export function resolveAccountRoles(profileDocuments) {
  const roles = new Set();
  for (const document of profileDocuments || []) {
    const { collection, fields = {} } = document;
    const role = fields.role || "";
    if (collection === "adminAccounts" && ADMIN_ROLES.has(role)) roles.add(role + "_admin");
    if (collection === "passengerProfiles" && role === "passenger") roles.add("customer");
    if (collection === "driverApplications" && fields.status === "approved") roles.add("ride_rider");
    if (collection === "foodRiderProfiles" && role === "food_rider") roles.add("food_rider");
    if (collection === "parcelRiderProfiles" && role === "parcel_rider") roles.add("parcel_rider");
    if (collection === "merchantProfiles" && role === "merchant") roles.add("merchant");
    if (collection === "foodCustomerProfiles" && role === "food_customer") roles.add("food_customer");
  }
  return [...roles].sort();
}

const LEGACY_ROLE_ALLOWLIST = new Set([
  "super_admin", "admin",
  "ride", "food", "food_rider", "parcel", "support", "system",
  "ride_admin", "food_admin", "food_rider_admin", "parcel_admin", "support_admin", "system_admin",
  "customer", "passenger", "ride_rider", "food_customer", "parcel_rider", "merchant"
]);

export function normalizeLegacyRole(value) {
  return typeof value === "string" && LEGACY_ROLE_ALLOWLIST.has(value)
    ? value
    : "unassigned";
}
