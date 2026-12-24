"use strict";

import fs from "node:fs";
import vm from "node:vm";

const html = fs.readFileSync("driver-dashboard.html", "utf8");
const opening = '<script type="module">';
const start = html.indexOf(opening);
if (start < 0) throw new Error("driver-dashboard.html module script was not found");
const bodyStart = start + opening.length;
const end = html.indexOf("</script>", bodyStart);
if (end < 0) throw new Error("driver-dashboard.html module script closing tag was not found");

const lines = html.slice(bodyStart, end).split("\n");
const retained = [];
let skippingImport = false;
for (const line of lines) {
  const trimmed = line.trim();
  if (!skippingImport && trimmed.startsWith("import ")) {
    if (!trimmed.includes(" from ") || !trimmed.endsWith(";")) skippingImport = true;
    continue;
  }
  if (skippingImport) {
    if (trimmed.includes(" from ") && trimmed.endsWith(";")) skippingImport = false;
    continue;
  }
  retained.push(line);
}
new vm.Script(retained.join("\n"), { filename: "driver-dashboard.html inline module" });
process.stdout.write("driver-dashboard.html inline module syntax: OK\n");
