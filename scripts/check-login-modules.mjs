import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const pages = [
  "passenger-login.html",
  "customer-app.html",
  "food-customer.html",
  "driver-login.html",
  "driver-dashboard.html",
  "food-rider-login.html",
  "parcel-rider.html",
  "admin.html"
];

for (const page of pages) {
  const html = await readFile(new URL("../" + page, import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script\\s+type=["']module["'][^>]*>([\\s\\S]*?)<\\/script>/gi)];
  if (!scripts.length) throw new Error("No module script found in " + page);
  for (let i = 0; i < scripts.length; i++) {
    const temp = join(tmpdir(), "bw-" + page.replace(/[^a-z0-9]/gi, "-") + "-" + i + ".mjs");
    await writeFile(temp, scripts[i][1], "utf8");
    execFileSync(process.execPath, ["--check", temp], { stdio: "inherit" });
  }
  process.stdout.write("PASS " + page + "\\n");
}
