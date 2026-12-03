import {
  convertMinorToBase,
  resolveAccountCurrency,
  type SupportedCurrency,
} from "@/lib/currency";

export type LiquidityAccountInput = {
  _id?: unknown;
  type: string;
  cachedBalance: number;
  currency?: string | null;
};

export type AccountLiquidityBucket =
  | "mobile_wallet"
  | "cash"
  | "bank"
  | "savings"
  | "credit_and_other";

export type AccountLiquiditySummary = {
  /** Signed converted total of liquid accounts (`cash` + `bank` + `mobile_wallet`). */
  liquidMinor: number;
  /** Signed converted total of `savings` accounts. */
  savingsMinor: number;
  /** Signed converted total of `credit_card` and `other` accounts. */
  creditAndOtherMinor: number;
  /** Always equals `liquidMinor + savingsMinor + creditAndOtherMinor`. */
  netTotalMinor: number;
  /** Individual bucket totals in `baseCurrency` minor units. */
  walletsMinor: number;
  cashMinor: number;
  banksMinor: number;
  /** Integer percentages (summing to 100 across non-zero positive buckets, or 0 if none). */
  percentages: {
    mobile_wallet: number;
    cash: number;
    bank: number;
    savings: number;
    credit_and_other: number;
  };
  hasSavingsAccounts: boolean;
  hasCreditOrOtherAccounts: boolean;
  missingRateCurrencies: SupportedCurrency[];
  convertedByAccountId: Record<string, number | null>;
  shareByAccountId: Record<string, number>;
};

/**
 * Distributes integer percentages over non-negative buckets using the
 * Largest Remainder (Hamilton) method so positive asset shares always sum to 100.
 */
export function allocateLargestRemainderPercentages(values: number[]): number[] {
  const sanitized = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = sanitized.reduce((sum, v) => sum + v, 0);
  if (total <= 0) {
    return sanitized.map(() => 0);
  }

  const exactShares = sanitized.map((v) => (v / total) * 100);
  const floors = exactShares.map((s) => Math.floor(s));
  let remaining = 100 - floors.reduce((sum, f) => sum + f, 0);

  const ranked = exactShares
    .map((s, index) => ({ index, remainder: s - floors[index]!, value: sanitized[index]! }))
    .filter((entry) => entry.value > 0)
    .sort((a, b) => b.remainder - a.remainder || b.value - a.value);

  for (const item of ranked) {
    if (remaining <= 0) break;
    floors[item.index] = floors[item.index]! + 1;
    remaining -= 1;
  }

  return floors;
}

/**
 * Computes workspace account liquidity, bucket breakdown, and percentage shares
 * in `baseCurrency`. Foreign accounts without an exchange rate are excluded cleanly
 * into `missingRateCurrencies` instead of zeroing local balances or mixing currencies.
 */
export function summarizeAccountLiquidity(
  accounts: LiquidityAccountInput[],
  baseCurrency: SupportedCurrency,
  exchangeRates: Partial<Record<SupportedCurrency, number>>,
): AccountLiquiditySummary {
  let walletsMinor = 0;
  let cashMinor = 0;
  let banksMinor = 0;
  let savingsMinor = 0;
  let creditAndOtherMinor = 0;

  let hasSavingsAccounts = false;
  let hasCreditOrOtherAccounts = false;

  const missingSet = new Set<SupportedCurrency>();
  const convertedByAccountId: Record<string, number | null> = {};
  const accountIdsInOrder: string[] = [];
  const accountPositiveConverted: number[] = [];

  for (const account of accounts) {
    const id = account._id != null ? String(account._id) : "";
    if (account.type === "savings") hasSavingsAccounts = true;
    if (account.type === "credit_card" || account.type === "other") {
      hasCreditOrOtherAccounts = true;
    }

    const currency = resolveAccountCurrency(account.currency, baseCurrency);
    const converted = convertMinorToBase(
      account.cachedBalance,
      currency,
      baseCurrency,
      exchangeRates,
    );

    if (id) {
      convertedByAccountId[id] = converted;
      accountIdsInOrder.push(id);
      accountPositiveConverted.push(converted != null && converted > 0 ? converted : 0);
    }

    if (converted == null) {
      if (currency !== baseCurrency) {
        missingSet.add(currency);
      }
      continue;
    }

    switch (account.type) {
      case "mobile_wallet":
        walletsMinor += converted;
        break;
      case "cash":
        cashMinor += converted;
        break;
      case "bank":
        banksMinor += converted;
        break;
      case "savings":
        savingsMinor += converted;
        break;
      default:
        creditAndOtherMinor += converted;
        break;
    }
  }

  const liquidMinor = walletsMinor + cashMinor + banksMinor;
  const netTotalMinor = liquidMinor + savingsMinor + creditAndOtherMinor;

  const [walletPct, cashPct, bankPct, savingsPct, otherPct] =
    allocateLargestRemainderPercentages([
      walletsMinor,
      cashMinor,
      banksMinor,
      savingsMinor,
      creditAndOtherMinor,
    ]);

  const accountShares = allocateLargestRemainderPercentages(accountPositiveConverted);
  const shareByAccountId: Record<string, number> = {};
  accountIdsInOrder.forEach((id, index) => {
    shareByAccountId[id] = accountShares[index] ?? 0;
  });

  return {
    liquidMinor,
    savingsMinor,
    creditAndOtherMinor,
    netTotalMinor,
    walletsMinor,
    cashMinor,
    banksMinor,
    percentages: {
      mobile_wallet: walletPct ?? 0,
      cash: cashPct ?? 0,
      bank: bankPct ?? 0,
      savings: savingsPct ?? 0,
      credit_and_other: otherPct ?? 0,
    },
    hasSavingsAccounts,
    hasCreditOrOtherAccounts,
    missingRateCurrencies: [...missingSet].sort((a, b) => a.localeCompare(b)),
    convertedByAccountId,
    shareByAccountId,
  };
}
