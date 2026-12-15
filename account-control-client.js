// Shared BLAZING-WAY login-history client.
// Set this once the Cloudflare Worker has been deployed. Keep empty until then:
// https://<your-worker-subdomain>.workers.dev
export const ACCOUNT_CONTROL_WORKER_URL = "";

export async function recordLoginEvent(user, appKey) {
  if (!user || !ACCOUNT_CONTROL_WORKER_URL) return false;
  try {
    const idToken = await user.getIdToken();
    const response = await fetch(ACCOUNT_CONTROL_WORKER_URL, {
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
