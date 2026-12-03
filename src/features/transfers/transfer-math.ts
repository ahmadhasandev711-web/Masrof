import { fromMinorUnits, toMinorUnits } from "@/lib/money";
import type { SupportedCurrency } from "@/lib/currency/constants";

/**
 * Computes the default rate from `fromCurrency` to `toCurrency` using
 * `workspaceRates` where each entry expresses `1 foreign = rate baseCurrency`.
 * Returns `rate` such that `1 fromCurrency = rate toCurrency`, or `null` if missing.
 */
export function resolveDefaultTransferRate(
  fromCurrency: SupportedCurrency,
  toCurrency: SupportedCurrency,
  baseCurrency: SupportedCurrency,
  workspaceRates: Partial<Record<SupportedCurrency, number>>,
): number | null {
  if (fromCurrency === toCurrency) return 1;

  const fromToBase = fromCurrency === baseCurrency ? 1 : workspaceRates[fromCurrency];
  const toToBase = toCurrency === baseCurrency ? 1 : workspaceRates[toCurrency];

  if (!fromToBase || fromToBase <= 0 || !toToBase || toToBase <= 0) {
    return null;
  }

  return fromToBase / toToBase;
}

export type ComputedTransferAmounts = {
  fromAmountMinor: number;
  toAmountMinor: number;
  effectiveRate: number;
  isCrossCurrency: boolean;
};

/**
 * Pure domain calculation for same-currency and cross-currency transfers.
 * `targetAmountMajor` takes precedence if provided, letting users enter exact
 * bank/received amounts without inverse-rate math errors.
 */
export function computeTransferAmounts(input: {
  amountMajor: number;
  fromCurrency: SupportedCurrency;
  toCurrency: SupportedCurrency;
  exchangeRate?: number | null;
  targetAmountMajor?: number | null;
  workspaceDefaultRate?: number | null;
}): ComputedTransferAmounts {
  const fromAmountMinor = toMinorUnits(input.amountMajor);
  if (fromAmountMinor <= 0) {
    throw new Error("INVALID_FROM_AMOUNT");
  }

  if (input.fromCurrency === input.toCurrency) {
    return {
      fromAmountMinor,
      toAmountMinor: fromAmountMinor,
      effectiveRate: 1,
      isCrossCurrency: false,
    };
  }

  let toAmountMinor: number | null = null;
  let effectiveRate: number | null = null;

  if (input.targetAmountMajor != null && Number.isFinite(input.targetAmountMajor) && input.targetAmountMajor > 0) {
    toAmountMinor = toMinorUnits(input.targetAmountMajor);
    effectiveRate = fromMinorUnits(toAmountMinor) / fromMinorUnits(fromAmountMinor);
  } else {
    const rate =
      input.exchangeRate != null && Number.isFinite(input.exchangeRate) && input.exchangeRate > 0
        ? input.exchangeRate
        : input.workspaceDefaultRate != null &&
            Number.isFinite(input.workspaceDefaultRate) &&
            input.workspaceDefaultRate > 0
          ? input.workspaceDefaultRate
          : null;

    if (rate != null) {
      effectiveRate = rate;
      toAmountMinor = toMinorUnits(fromMinorUnits(fromAmountMinor) * rate);
    }
  }

  if (effectiveRate == null || !Number.isFinite(effectiveRate) || effectiveRate <= 0) {
    throw new Error("EXCHANGE_RATE_REQUIRED");
  }

  if (toAmountMinor == null || !Number.isFinite(toAmountMinor) || toAmountMinor <= 0) {
    throw new Error("INVALID_TO_AMOUNT");
  }

  return {
    fromAmountMinor,
    toAmountMinor,
    effectiveRate,
    isCrossCurrency: true,
  };
}
