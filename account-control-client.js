// Shared BLAZING-WAY login-history client.
// Set this once the Cloudflare Worker has been deployed. Keep empty until then:
// https://<your-worker-subdomain>.workers.dev
function getWorkerUrl() {
  try {
    return String(
      window.BLAZING_WAY_ACCOUNT_CONTROL_WORKER_URL
      || localStorage.getItem("blazingWayGlobalAccountControlApi") || ""
    ).trim().replace(/\/$/, "");
      || ""
    ).trim().replace(/\\/$/, "");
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
