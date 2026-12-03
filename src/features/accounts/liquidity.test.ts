import { describe, expect, it } from "vitest";
import {
  allocateLargestRemainderPercentages,
  summarizeAccountLiquidity,
} from "./liquidity";

describe("allocateLargestRemainderPercentages", () => {
  it("distributes percentages summing exactly to 100 across uneven splits", () => {
    const shares = allocateLargestRemainderPercentages([1000, 1000, 1000]);
    expect(shares).toEqual([34, 33, 33]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(100);
  });

  it("returns zeros when all values are zero or negative", () => {
    expect(allocateLargestRemainderPercentages([0, -500, 0])).toEqual([0, 0, 0]);
  });
});

describe("summarizeAccountLiquidity", () => {
  it("never zeroes local EGP cash when a USD account has no exchange rate", () => {
    const summary = summarizeAccountLiquidity(
      [
        { _id: "1", type: "cash", cachedBalance: 100_000, currency: "EGP" },
        { _id: "2", type: "bank", cachedBalance: 50_000, currency: "USD" },
      ],
      "EGP",
      {},
    );

    expect(summary.liquidMinor).toBe(100_000);
    expect(summary.netTotalMinor).toBe(100_000);
    expect(summary.missingRateCurrencies).toEqual(["USD"]);
    expect(summary.convertedByAccountId["2"]).toBeNull();
    expect(summary.shareByAccountId["1"]).toBe(100);
    expect(summary.shareByAccountId["2"]).toBe(0);
  });

  it("separates savings from liquid cash and preserves netTotalMinor identity", () => {
    const summary = summarizeAccountLiquidity(
      [
        { _id: "1", type: "cash", cachedBalance: 100_000, currency: "EGP" },
        { _id: "2", type: "mobile_wallet", cachedBalance: 50_000, currency: "EGP" },
        { _id: "3", type: "savings", cachedBalance: 10_000, currency: "USD" },
      ],
      "EGP",
      { USD: 50 },
    );

    expect(summary.liquidMinor).toBe(150_000);
    expect(summary.savingsMinor).toBe(500_000);
    expect(summary.netTotalMinor).toBe(650_000);
    expect(summary.hasSavingsAccounts).toBe(true);

    const pctSum =
      summary.percentages.mobile_wallet +
      summary.percentages.cash +
      summary.percentages.bank +
      summary.percentages.savings +
      summary.percentages.credit_and_other;
    expect(pctSum).toBe(100);
  });

  it("includes negative credit_card balances in netTotalMinor without distorting positive percentage shares", () => {
    const summary = summarizeAccountLiquidity(
      [
        { _id: "1", type: "bank", cachedBalance: 300_000, currency: "EGP" },
        { _id: "2", type: "credit_card", cachedBalance: -100_000, currency: "EGP" },
      ],
      "EGP",
      {},
    );

    expect(summary.liquidMinor).toBe(300_000);
    expect(summary.creditAndOtherMinor).toBe(-100_000);
    expect(summary.netTotalMinor).toBe(200_000);
    expect(summary.hasCreditOrOtherAccounts).toBe(true);
    expect(summary.percentages.bank).toBe(100);
    expect(summary.percentages.credit_and_other).toBe(0);
  });
});
