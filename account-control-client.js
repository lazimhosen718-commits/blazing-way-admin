import {doc,getDoc} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

// Shared BLAZING-WAY login-history client.
// The Super Admin dashboard saves the Worker URL in same-origin local storage.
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
    const idToken = await user.getIdToken();
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer " + idToken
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
    console.warn("BLAZING-WAY login history was not recorded:", error);
    return false;
  }
}

export async function assertAccountActive(db, user) {
  if (!db || !user?.uid) throw new Error("ACCOUNT_STATUS_UNAVAILABLE");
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
    const error = new Error("ACCOUNT_ON_HOLD");
    error.code = "account/hold";
    throw error;
  }
  if (state.status === "suspended" || state.disabled === true || state.status !== "active") {
    const error = new Error("ACCOUNT_SUSPENDED");
    error.code = "account/suspended";
    throw error;
  }
  return true;
}
