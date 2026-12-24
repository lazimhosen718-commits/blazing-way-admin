import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const helper = await readFile(new URL("../account-control-client.js", import.meta.url), "utf8");
const helperPath = join(tmpdir(), "bw-account-control-client.mjs");
await writeFile(helperPath, helper, "utf8");
execFileSync(process.execPath, ["--check", helperPath], { stdio: "inherit" });
process.stdout.write("PASS account-control-client.js\\n");

const pages = [
  "passenger-login.html",
  "customer-app.html",
  "food-customer.html",
  "driver-login.html",
  "driver-dashboard.html",
  "food-rider-login.html",
  "parcel-rider.html",
  "merchant-login.html",
  "food-rider-dashboard.html",
  "merchant-dashboard.html",
  "passenger-dashboard.html",
  "admin.html"
];

const rideDashboard = await readFile(new URL("../driver-dashboard.html", import.meta.url), "utf8");
const checkDriverStart = rideDashboard.indexOf("async function checkDriver(user)");
const checkDriverEnd = rideDashboard.indexOf("function startPresenceGps()", checkDriverStart);
const checkDriverBody = checkDriverStart >= 0 && checkDriverEnd > checkDriverStart
  ? rideDashboard.slice(checkDriverStart, checkDriverEnd)
  : "";
if (!rideDashboard.includes("assertAccountActive") || !checkDriverBody.includes("await assertAccountActive(db,user)")) {
  throw new Error("Ride Rider dashboard must verify account status on every authenticated session");
}
process.stdout.write("PASS Ride Rider dashboard account-status guard\\n");

const merchantLogin = await readFile(new URL("../merchant-login.html", import.meta.url), "utf8");
const merchantSignIn = merchantLogin.indexOf('signInWithEmailAndPassword(auth,$("email").value.trim(),$("pass").value)');
const merchantProfileRead = merchantLogin.indexOf('getDoc(doc(db,"merchantProfiles",u.uid))', merchantSignIn);
const merchantStatusGuard = merchantLogin.indexOf("await assertAccountActive(db,u)", merchantSignIn);
if (merchantSignIn < 0 || merchantStatusGuard < merchantSignIn || merchantProfileRead < merchantStatusGuard) {
  throw new Error("Merchant login must verify account status before reading the merchant profile");
}
process.stdout.write("PASS Merchant account-status guard precedes profile access\\n");

const dashboardGuards = [
  ["food-rider-dashboard.html", 'await assertAccountActive(db,u)', 'getDoc(doc(db,"foodRiderProfiles",uid))'],
  ["merchant-dashboard.html", 'await assertAccountActive(db,u)', 'getDoc(doc(db,"merchantProfiles",uid))'],
  ["passenger-dashboard.html", 'await assertAccountActive(db,user)', 'doc(db,"passengerProfiles",user.uid)']
];
for (const [page, guard, profileRead] of dashboardGuards) {
  const html = await readFile(new URL("../" + page, import.meta.url), "utf8");
  const authHandler = html.indexOf("onAuthStateChanged(auth");
  const guardAt = html.indexOf(guard, authHandler);
  const profileAt = html.indexOf(profileRead, authHandler);
  if (authHandler < 0 || guardAt < authHandler || profileAt < guardAt) {
    throw new Error(page + " must enforce account status before loading its authenticated profile");
  }
  if (!html.includes('code?.startsWith("account/")')) {
    throw new Error(page + " must sign out and block the session when account status is unavailable or inactive");
  }
  process.stdout.write("PASS " + page + " active-session account guard\\n");
}



const customerLoginGuards = [
  ["passenger-login.html", "const user=result.user;", "await assertAccountActive(db,user);", 'doc(db,"passengerProfiles",user.uid)'],
  ["food-customer.html", 'signInWithEmailAndPassword(auth,$("email").value.trim(),$("password").value)', "await assertAccountActive(db,user);", 'getDoc(doc(db,"foodCustomerProfiles",user.uid))']
];
for (const [page, signInAnchor, guard, profileRead] of customerLoginGuards) {
  const html = await readFile(new URL("../" + page, import.meta.url), "utf8");
  const signInAt = html.indexOf(signInAnchor);
  const guardAt = html.indexOf(guard, signInAt);
  const profileAt = html.indexOf(profileRead, signInAt);
  if (signInAt < 0 || guardAt < signInAt || profileAt < guardAt) {
    throw new Error(page + " must check account-control status before reading customer profile data");
  }
  if (!html.includes('code?.startsWith("account/")')) {
    throw new Error(page + " must sign out when account status is blocked or unavailable");
  }
  process.stdout.write("PASS " + page + " checks account status before profile read\\n");
}

const passwordResetPages = [
  ["admin.html", "Admin account"],
  ["driver-login.html", "BLAZING-WAY account"],
  ["food-rider-login.html", "BLAZING-WAY account"],
  ["parcel-rider.html", "BLAZING-WAY account"],
  ["merchant-login.html", "BLAZING-WAY account"]
];
for (const [page, accountLabel] of passwordResetPages) {
  const html = await readFile(new URL("../" + page, import.meta.url), "utf8");
  if (!html.includes("sendPasswordResetEmail") || !html.includes('id="resetPasswordBtn"')) {
    throw new Error(page + " must expose Firebase email password recovery");
  }
  if (!html.includes("auth/too-many-requests") || !html.includes("Inbox ও Spam folder")) {
    throw new Error(page + " must handle Firebase throttling and explain email delivery");
  }
  if (!html.includes("যদি এই Email-এ " + accountLabel + " থাকে, Reset Email পাঠানো হয়েছে।")) {
    throw new Error(page + " must use a generic password-reset success message");
  }
  process.stdout.write("PASS " + page + " password-reset safety checks\\n");
}

for (const page of pages) {
  const html = await readFile(new URL("../" + page, import.meta.url), "utf8");
  const scripts = [...html.matchAll(/<script\s+type=["']module["'][^>]*>([\s\S]*?)<\/script>/gi)];
  if (!scripts.length) throw new Error("No module script found in " + page);
  for (let i = 0; i < scripts.length; i++) {
    const temp = join(tmpdir(), "bw-" + page.replace(/[^a-z0-9]/gi, "-") + "-" + i + ".mjs");
    await writeFile(temp, scripts[i][1], "utf8");
    execFileSync(process.execPath, ["--check", temp], { stdio: "inherit" });
  }
  process.stdout.write("PASS " + page + "\n");
}
