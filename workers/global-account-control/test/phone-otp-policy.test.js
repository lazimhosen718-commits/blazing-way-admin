import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizeE164Phone,
  isPhoneSafelyLinkedToAdmin,
  canStartPhoneOtp,
  evaluateOtpAttempt
} from "../../../admin-phone-otp-policy.js";

const linked = {
  uid: "admin-123",
  phoneNumber: "+8801712345678",
  phoneVerified: true,
  phoneVerifiedByUid: "admin-123",
  phoneVerifiedAt: "2026-12-20T10:00:00.000Z"
};

test("normalizes only valid E.164 phone numbers", () => {
  assert.equal(normalizeE164Phone("+880 1712-345678"), "+8801712345678");
  assert.equal(normalizeE164Phone("01712345678"), null);
  assert.equal(normalizeE164Phone("+0123"), null);
});

test("requires phone verification to be linked to the same Admin UID", () => {
  assert.equal(isPhoneSafelyLinkedToAdmin(linked, linked.phoneNumber), true);
  assert.equal(isPhoneSafelyLinkedToAdmin({ ...linked, phoneVerifiedByUid: "other" }, linked.phoneNumber), false);
  assert.equal(isPhoneSafelyLinkedToAdmin({ ...linked, phoneVerified: false }, linked.phoneNumber), false);
  assert.equal(isPhoneSafelyLinkedToAdmin({ ...linked, phoneVerifiedAt: "" }, linked.phoneNumber), false);
  assert.equal(isPhoneSafelyLinkedToAdmin(linked, "+8801812345678"), false);
});

test("keeps real Phone OTP disabled unless the SMS provider is explicitly enabled", () => {
  assert.equal(canStartPhoneOtp({ account: linked, candidatePhone: linked.phoneNumber }), false);
  assert.equal(canStartPhoneOtp({ account: linked, candidatePhone: linked.phoneNumber, smsProviderEnabled: false }), false);
  assert.equal(canStartPhoneOtp({ account: linked, candidatePhone: linked.phoneNumber, smsProviderEnabled: true }), true);
  assert.equal(canStartPhoneOtp({ account: { ...linked, phoneVerified: false }, candidatePhone: linked.phoneNumber, smsProviderEnabled: true }), false);
});

test("rejects expired, consumed and over-limit OTP attempts", () => {
  assert.equal(evaluateOtpAttempt({ attempts: 0, expiresAt: 2000, now: 1000 }), "eligible_for_verification");
  assert.equal(evaluateOtpAttempt({ attempts: 0, expiresAt: 1000, now: 1000 }), "expired");
  assert.equal(evaluateOtpAttempt({ attempts: 0, expiresAt: 2000, now: 1000, consumed: true }), "already_used");
  assert.equal(evaluateOtpAttempt({ attempts: 5, expiresAt: 2000, now: 1000 }), "locked");
});
