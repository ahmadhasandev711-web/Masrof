"use client";

import Link from "next/link";
import { formatMoney } from "@/lib/money";
import type { SupportedCurrency } from "@/lib/currency/constants";
import type { AccountLiquiditySummary } from "@/features/accounts/liquidity";
import { useTranslations } from "next-intl";
import { AccountTypeIcon, NavIcon } from "@/components/ui/app-icons";

export function LiquidityHeroCard({
  liquidity,
  baseCurrency,
  moneyLocale,
}: {
  liquidity: AccountLiquiditySummary;
  baseCurrency: SupportedCurrency;
  moneyLocale: string;
}) {
  const t = useTranslations("pages.accounts");
  const separator = moneyLocale.startsWith("ar") ? "، " : ", ";

  const tiles: Array<{
    key: string;
    iconType: string;
    label: string;
    amount: number;
    percent: number;
  }> = [
    {
      key: "mobile_wallet",
      iconType: "mobile_wallet",
      label: t("walletsShare"),
      amount: liquidity.walletsMinor,
      percent: liquidity.percentages.mobile_wallet,
    },
    {
      key: "cash",
      iconType: "cash",
      label: t("cashShare"),
      amount: liquidity.cashMinor,
      percent: liquidity.percentages.cash,
    },
    {
      key: "bank",
      iconType: "bank",
      label: t("banksShare"),
      amount: liquidity.banksMinor,
      percent: liquidity.percentages.bank,
    },
  ];

  if (liquidity.hasSavingsAccounts || liquidity.savingsMinor !== 0) {
    tiles.push({
      key: "savings",
      iconType: "savings",
      label: t("savingsShare"),
      amount: liquidity.savingsMinor,
      percent: liquidity.percentages.savings,
    });
  }

  if (liquidity.hasCreditOrOtherAccounts || liquidity.creditAndOtherMinor !== 0) {
    tiles.push({
      key: "credit_and_other",
      iconType: "credit_card",
      label: t("creditOtherShare"),
      amount: liquidity.creditAndOtherMinor,
      percent: liquidity.percentages.credit_and_other,
    });
  }

  const showLiquidSubline =
    liquidity.hasSavingsAccounts ||
    liquidity.hasCreditOrOtherAccounts ||
    liquidity.savingsMinor !== 0 ||
    liquidity.creditAndOtherMinor !== 0;

  return (
    <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#065F46] via-[#044E3A] to-[#022C22] p-5 sm:p-7 text-white shadow-lg">
      {/* Decorative background glow (radial gradients — no GPU-heavy blur filter) */}
      <div className="pointer-events-none absolute -end-12 -top-12 h-48 w-48 rounded-full bg-[radial-gradient(circle,rgba(52,211,153,0.16),transparent_70%)]" />
      <div className="pointer-events-none absolute -start-12 -bottom-12 h-48 w-48 rounded-full bg-[radial-gradient(circle,rgba(45,212,191,0.16),transparent_70%)]" />

      <div className="relative z-10 flex flex-col gap-5">
        {/* Top Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-white/10 text-white">
              <NavIcon name="wallet" className="h-4 w-4" />
            </span>
            <span className="text-xs sm:text-sm font-semibold tracking-wide text-emerald-100">
              {t("netLiquidity")}
            </span>
          </div>

          <Link
            href="/dashboard/transactions?action=transfer"
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white shadow-2xs transition hover:bg-white/20 active:scale-95"
          >
            <span>{t("transferFunds")}</span>
            <span>←</span>
          </Link>
        </div>

        {/* Main Balance Display */}
        <div>
          <p className="font-mono text-3xl sm:text-4xl font-extrabold tracking-tight tabular-nums text-white">
            {formatMoney(liquidity.netTotalMinor, { currency: baseCurrency, locale: moneyLocale })}
          </p>
          {showLiquidSubline && (
            <p className="mt-1 text-xs font-medium text-emerald-200/90">
              {t("liquidCashTotal", {
                amount: formatMoney(liquidity.liquidMinor, {
                  currency: baseCurrency,
                  locale: moneyLocale,
                }),
              })}
            </p>
          )}
        </div>

        {/* Missing Exchange Rate Warning */}
        {liquidity.missingRateCurrencies.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/30 bg-amber-500/15 px-3 py-2 text-xs text-amber-100">
            <span>
              ⚠️{" "}
              {t("missingRatesWarning", {
                currencies: liquidity.missingRateCurrencies.join(separator),
              })}
            </span>
            <a href="#exchange-rates" className="font-bold underline hover:text-white">
              {t("addExchangeRateHint")}
            </a>
          </div>
        )}

        {/* Liquidity & Savings Breakdown Pills */}
        <div
          className={`grid grid-cols-1 gap-2.5 pt-2 border-t border-white/10 ${
            tiles.length >= 4 ? "sm:grid-cols-2 lg:grid-cols-4" : "sm:grid-cols-3"
          }`}
        >
          {tiles.map((tile) => (
            <div
              key={tile.key}
              className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 border border-white/10"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <AccountTypeIcon type={tile.iconType} className="h-4 w-4 shrink-0 text-emerald-100" />
                <span className="truncate text-xs text-emerald-100">{tile.label}</span>
              </div>
              <div className="text-end font-mono text-xs font-bold tabular-nums text-white shrink-0">
                {formatMoney(tile.amount, { currency: baseCurrency, locale: moneyLocale })}
                {tile.amount > 0 && (
                  <span className="ms-1 text-[10px] text-emerald-200/80 font-normal">
                    ({tile.percent}%)
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
