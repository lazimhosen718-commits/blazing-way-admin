"use strict";

const WITHDRAWAL_FEES = Object.freeze({ driver: 0, passenger: 5 });

function normalizeWithdrawalReviewRecord(withdrawal) {
  if (!withdrawal || typeof withdrawal !== "object") return null;
  const userId = String(withdrawal.userId || "");
  const walletType = String(withdrawal.walletType || "");
  const amount = Number(withdrawal.amount);
  const fee = Number(withdrawal.fee);
  const totalDebited = Number(withdrawal.totalDebited);
  const method = String(withdrawal.method || "");
  const accountNumber = String(withdrawal.accountNumber || "");
  const expectedFee = WITHDRAWAL_FEES[walletType];

  if (!userId || userId.includes("/") ||
      !Object.hasOwn(WITHDRAWAL_FEES, walletType) ||
      !Number.isFinite(amount) || amount <= 0 || amount > 10000000 ||
      Math.round(amount * 100) !== amount * 100 ||
      !Number.isFinite(fee) || fee !== expectedFee ||
      !Number.isFinite(totalDebited) ||
      totalDebited !== Number((amount + expectedFee).toFixed(2)) ||
      !["bkash", "nagad", "rocket", "bank"].includes(method) ||
      accountNumber.length < 5 || accountNumber.length > 80) {
    return null;
  }

  return { userId, walletType, amount, fee, totalDebited, method, accountNumber };
}

module.exports = { WITHDRAWAL_FEES, normalizeWithdrawalReviewRecord };
