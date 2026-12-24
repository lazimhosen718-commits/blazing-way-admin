"use strict";

const fs = require("node:fs");

const pages = [
  "customer-app.html",
  "food-customer.html",
  "passenger-dashboard.html",
  "emergency-service.html"
];

const forbidden = [
  "bwGpsTitle",
  "bwGpsStatus",
  "bwGpsRetry",
  "bwGpsOverlay",
  "bw-gps-card",
  "bw-gps-help",
  "ফোনের Location চালু আছে কি না এবং Permission পাওয়া যাচ্ছে কি না পরীক্ষা হচ্ছে"
];

for (const page of pages) {
  const html = fs.readFileSync(page, "utf8");
  const matches = forbidden.filter(marker => html.includes(marker));
  if (matches.length) {
    throw new Error(`${page} contains a blocking GPS interstitial marker: ${matches.join(", ")}`);
  }
}

process.stdout.write("GPS blocking interstitial regression check: PASS (service pages remain accessible)\n");
