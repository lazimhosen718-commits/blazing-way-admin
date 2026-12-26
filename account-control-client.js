import {getApp} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js";
import {initializeAppCheck,ReCaptchaV3Provider,getToken} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-app-check.js";
import {doc,getDoc} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

// Shared BLAZING-WAY login-history client.
// App Check stays inactive until an owner-configured reCAPTCHA v3 site key is supplied.
const appCheckByApp = new WeakMap();
export async function getAppCheckRequestHeaders() {
  try {
    const siteKey = String(window.BLAZING_WAY_RECAPTCHA_V3_SITE_KEY || "").trim();
    if (!siteKey) return {};
    const app = getApp();
    let appCheck = appCheckByApp.get(app);
    if (!appCheck) {
      appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(siteKey),
        isTokenAutoRefreshEnabled: true
      });
      appCheckByApp.set(app, appCheck);
    }
    const result = await getToken(appCheck, false);
    if (!result?.token) throw new Error("Firebase App Check token is empty");
    return { "x-firebase-appcheck": result.token };
  } catch (error) {
    // Fail closed for this protected Worker request; never silently downgrade to ID-token-only.
    console.warn("BLAZING-WAY App Check token unavailable:", error);
    throw new Error("APP_CHECK_TOKEN_UNAVAILABLE");
  }
}

function getWorkerUrl() {
  try {
    return String(
      window.BLAZING_WAY_ACCOUNT_CONTROL_WORKER_URL
      || localStorage.getItem("blazingWayGlobalAccountControlApi")
      || ""
    ).trim().replace(/\/$/, "");
  } catch {
    return "";
  }
}

export async function recordLoginEvent(user, appKey) {
  const endpoint = getWorkerUrl();
  if (!user || !endpoint) return false;
  try {
    const [idToken, appCheckHeaders] = await Promise.all([
      user.getIdToken(),
      getAppCheckRequestHeaders()
    ]);
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + idToken,
        ...appCheckHeaders
      },
      body: JSON.stringify({ action: "recordLogin", appKey })
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      throw new Error(result.error || "Login history request failed");
    }
    return true;
  } catch (error) {
    // Login must remain available if the optional history service is offline.
    // A missing/broken App Check token prevents telemetry submission, not Firebase sign-in.
    console.warn("BLAZING-WAY login history was not recorded:", error);
    return false;
  }
}

export async function assertAccountActive(db, user) {
  if (!db || !user?.uid) throw new Error("অ্যাকাউন্টের নিরাপত্তা অবস্থা যাচাই করা যায়নি। পরে আবার চেষ্টা করুন।");
  let snapshot;
  try {
    snapshot = await getDoc(doc(db, "accountControlStates", user.uid));
  } catch {
    const error = new Error("ACCOUNT_STATUS_UNAVAILABLE");
    error.code = "account/status-unavailable";
    throw error;
  }
  if (!snapshot.exists()) return true;
  const state = snapshot.data() || {};
  if (state.status === "hold") {
    const error = new Error("আপনার অ্যাকাউন্ট Super Admin-এর Hold অবস্থায় আছে। Support-এর সঙ্গে যোগাযোগ করুন।");
    error.code = "account/hold";
    throw error;
  }
  if (state.status === "suspended" || state.disabled === true || state.status !== "active") {
    const error = new Error("আপনার অ্যাকাউন্ট Suspend করা হয়েছে। Support-এর সঙ্গে যোগাযোগ করুন।");
    error.code = "account/suspended";
    throw error;
  }
  return true;
}
