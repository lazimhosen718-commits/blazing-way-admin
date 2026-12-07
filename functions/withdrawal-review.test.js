"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeWithdrawalReviewRecord } = require("./withdrawal-review");

const base = {
  userId: "user-123",
  amount: 100.50,
  method: "bkash",
  accountNumber: "01700000000"
};

test("accepts a driver withdrawal with zero platform fee", () => {
  assert.deepEqual(normalizeWithdrawalReviewRecord({
    ...base, walletType: "driver", fee: 0, totalDebited: 100.50
  }), {
    userId: "user-123", walletType: "driver", amount: 100.50,
    fee: 0, totalDebited: 100.50, method: "bkash", accountNumber: "01700000000"
  });
});

test("accepts a passenger withdrawal with the disclosed BDT 5 fee", () => {
  assert.equal(normalizeWithdrawalReviewRecord({
    ...base, walletType: "passenger", fee: 5, totalDebited: 105.50
  }).totalDebited, 105.50);
});

test("rejects unsupported wallet types and mismatched fees", () => {
  assert.equal(normalizeWithdrawalReviewRecord({
    ...base, walletType: "merchant", fee: 0, totalDebited: 100.50
  }), null);
  assert.equal(normalizeWithdrawalReviewRecord({
    ...base, walletType: "passenger", fee: 0, totalDebited: 100.50
  }), null);
  assert.equal(normalizeWithdrawalReviewRecord({
    ...base, walletType: "driver", fee: 5, totalDebited: 105.50
  }), null);
});

test("rejects malformed totals, fractional precision and account details", () => {
  assert.equal(normalizeWithdrawalReviewRecord({
    ...base, walletType: "driver", fee: 0, totalDebited: 99
  }), null);
  assert.equal(normalizeWithdrawalReviewRecord({
    ...base, amount: 1.001, walletType: "driver", fee: 0, totalDebited: 1.001
  }), null);
  assert.equal(normalizeWithdrawalReviewRecord({
    ...base, accountNumber: "123", walletType: "driver", fee: 0, totalDebited: 100.50
  }), null);
});
