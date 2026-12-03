import { describe, expect, it } from "vitest";
import {
  computeTransferAmounts,
  resolveDefaultTransferRate,
} from "./transfer-math";

describe("resolveDefaultTransferRate", () => {
  it("returns 1 when source and destination currencies match", () => {
    expect(resolveDefaultTransferRate("EGP", "EGP", "EGP", {})).toBe(1);
  });

  it("derives EGP -> USD and USD -> EGP from workspace FX rates", () => {
    const rates = { USD: 50 };
    expect(resolveDefaultTransferRate("USD", "EGP", "EGP", rates)).toBe(50);
    expect(resolveDefaultTransferRate("EGP", "USD", "EGP", rates)).toBeCloseTo(0.02, 6);
  });

  it("derives cross-foreign rates (USD -> EUR) through base currency", () => {
    const rates = { USD: 50, EUR: 55 };
    expect(resolveDefaultTransferRate("USD", "EUR", "EGP", rates)).toBeCloseTo(50 / 55, 6);
  });

  it("returns null when any required currency rate is missing", () => {
    expect(resolveDefaultTransferRate("EGP", "USD", "EGP", {})).toBeNull();
  });
});

describe("computeTransferAmounts", () => {
  it("keeps equal minor units for same-currency transfers", () => {
    expect(
      computeTransferAmounts({
        amountMajor: 250.5,
        fromCurrency: "EGP",
        toCurrency: "EGP",
      }),
    ).toEqual({
      fromAmountMinor: 25050,
      toAmountMinor: 25050,
      effectiveRate: 1,
      isCrossCurrency: false,
    });
  });

  it("converts EGP to USD cleanly using workspace default rate", () => {
    const result = computeTransferAmounts({
      amountMajor: 5000,
      fromCurrency: "EGP",
      toCurrency: "USD",
      workspaceDefaultRate: 0.02,
    });
    expect(result.fromAmountMinor).toBe(500_000);
    expect(result.toAmountMinor).toBe(10_000);
    expect(result.isCrossCurrency).toBe(true);
  });

  it("uses explicit targetAmountMajor cleanly and computes effectiveRate", () => {
    const result = computeTransferAmounts({
      amountMajor: 5000,
      fromCurrency: "EGP",
      toCurrency: "USD",
      targetAmountMajor: 100,
    });
    expect(result.fromAmountMinor).toBe(500_000);
    expect(result.toAmountMinor).toBe(10_000);
    expect(result.effectiveRate).toBeCloseTo(0.02, 6);
  });

  it("throws EXCHANGE_RATE_REQUIRED when differing currencies lack rate and target", () => {
    expect(() =>
      computeTransferAmounts({
        amountMajor: 100,
        fromCurrency: "EGP",
        toCurrency: "USD",
      }),
    ).toThrow("EXCHANGE_RATE_REQUIRED");
  });
});
