"use strict";

const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync("admin.html", "utf8");
const match = html.match(/<script\\s+type=["']module["']\\s*>([\\s\\S]*?)<\\/script>/i);
if (!match) throw new Error("admin.html module script was not found");

const source = match[1].replace(
  /^\\s*import\\s+(?:[\\s\\S]*?\\s+from\\s+)?["'][^"']+["'];\\s*/gm,
  ""
);
new vm.Script(source, { filename: "admin.html inline module" });
process.stdout.write("admin.html inline module syntax: OK\\n");
