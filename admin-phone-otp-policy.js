/**
 * BLAZING-WAY Admin Phone OTP policy scaffold.
 * This is a UI/test preflight only, NOT an authentication or authorization boundary.
 * Never trust phoneVerified fields supplied by a browser or Firestore client write.
 * A future backend must verify the Firebase ID token and its verified phone_number
 * claim (or a provider-signed verification result) against the Admin UID itself.
 * No OTP generation, SMS provider, Firebase Phone Auth, or billing calls exist here.
 */
export function normalizeE164Phone(value) {
  const phone = String(value ?? "").trim().replace(/[\s()-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return null;
  return phone;
}

export function isPhoneSafelyLinkedToAdmin(account, candidatePhone) {
  if (!account || typeof account.uid !== "string" || !account.uid) return false;
  const candidate = normalizeE164Phone(candidatePhone);
  const linked = normalizeE164Phone(account.phoneNumber);
  if (!candidate || !linked || candidate !== linked) return false;
  if (account.phoneVerified !== true) return false;
  if (account.phoneVerifiedByUid !== account.uid) return false;
  const verifiedAt = Date.parse(account.phoneVerifiedAt ?? "");
  return Number.isFinite(verifiedAt) && verifiedAt > 0 && verifiedAt <= Date.now();
}

export function canStartPhoneOtp({ account, candidatePhone, smsProviderEnabled = false } = {}) {
  return smsProviderEnabled === true
    && isPhoneSafelyLinkedToAdmin(account, candidatePhone);
}

export function evaluateOtpAttempt({ attempts = 0, maxAttempts = 5, expiresAt, now = Date.now(), consumed = false } = {}) {
  if (consumed) return "already_used";
  if (!Number.isFinite(Number(expiresAt)) || Number(expiresAt) <= now) return "expired";
  if (!Number.isInteger(attempts) || attempts < 0 || attempts >= maxAttempts) return "locked";
  return "eligible_for_verification";
}
