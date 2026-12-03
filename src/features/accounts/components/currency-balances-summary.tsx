import { getTranslations } from "next-intl/server";
import { formatMoney } from "@/lib/money";
import type { SupportedCurrency } from "@/lib/currency/constants";

export async function CurrencyBalancesSummary({
  byCurrency,
  baseCurrency,
  convertedTotalMinor,
  partialConvertedTotalMinor,
  missingRates,
  moneyLocale,
}: {
  byCurrency: Array<{ currency: SupportedCurrency; totalMinor: number }>;
  baseCurrency: SupportedCurrency;
  convertedTotalMinor: number | null;
  partialConvertedTotalMinor?: number;
  missingRates: SupportedCurrency[];
  moneyLocale: string;
}) {
  const t = await getTranslations("dashboard");

  if (byCurrency.length <= 1 && convertedTotalMinor != null) {
    const row = byCurrency[0];
    if (!row) return null;
    return (
      <p className="text-lg font-bold text-emerald-700 dark:text-[#34D399]">
        {formatMoney(row.totalMinor, { currency: row.currency, locale: moneyLocale })}
      </p>
    );
  }

  const missingSeparator = moneyLocale.startsWith("ar") ? "، " : ", ";
  const displayTotalMinor = convertedTotalMinor ?? partialConvertedTotalMinor;

  return (
    <div className="text-start">
      {displayTotalMinor != null ? (
        <p className="text-lg font-bold text-emerald-700 dark:text-[#34D399]">
          ≈ {formatMoney(displayTotalMinor, { currency: baseCurrency, locale: moneyLocale })}
        </p>
      ) : (
        <p className="text-sm font-medium text-amber-700 dark:text-amber-300">{t("addExchangeRates")}</p>
      )}
      <ul className="mt-2 space-y-1 text-xs text-neutral-500 dark:text-[#9AA39F]">
        {byCurrency.map((row) => (
          <li key={row.currency}>
            {formatMoney(row.totalMinor, { currency: row.currency, locale: moneyLocale })}
          </li>
        ))}
      </ul>
      {missingRates.length > 0 && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
          {t("missingRate", { currencies: missingRates.join(missingSeparator) })}
        </p>
      )}
    </div>
  );
}