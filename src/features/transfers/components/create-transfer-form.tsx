"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import {
  createTransferAction,
  type CreateTransferState,
} from "@/features/transfers/actions/create-transfer";
import { resolveDefaultTransferRate } from "@/features/transfers/transfer-math";
import { formatMoney, fromMinorUnits, toMinorUnits } from "@/lib/money";
import type { SupportedCurrency } from "@/lib/currency/constants";

type AccountOption = {
  id: string;
  name: string;
  currency?: SupportedCurrency | string;
};

const initialState: CreateTransferState = { error: null };

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

export function CreateTransferForm({
  workspaceId,
  accounts,
  baseCurrency = "EGP",
  exchangeRates = {},
  canUseMultiCurrency = true,
  onSuccess,
  onCancel,
}: {
  workspaceId: string;
  accounts: AccountOption[];
  baseCurrency?: SupportedCurrency;
  exchangeRates?: Partial<Record<SupportedCurrency, number>>;
  canUseMultiCurrency?: boolean;
  onSuccess?: () => void;
  onCancel?: () => void;
}) {
  const tForm = useTranslations("forms.transfer");
  const tCommon = useTranslations("common");
  const tFeatureGate = useTranslations("dashboard.featureGate");
  const locale = useLocale();
  const [state, formAction, isPending] = useActionState(createTransferAction, initialState);
  const hasSubmittedRef = useRef(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    typeof crypto !== "undefined" ? crypto.randomUUID() : "",
  );
  const formRef = useRef<HTMLFormElement>(null);

  const [fromAccountId, setFromAccountId] = useState<string>(accounts[0]?.id ?? "");
  const [toAccountId, setToAccountId] = useState<string>(
    accounts[1]?.id ?? accounts[0]?.id ?? "",
  );
  const [amountInput, setAmountInput] = useState<string>("");
  const [rateDraft, setRateDraft] = useState<string | null>(null);
  const [targetDraft, setTargetDraft] = useState<string | null>(null);

  const fromAccount = accounts.find((a) => a.id === fromAccountId) ?? accounts[0];
  const toAccount = accounts.find((a) => a.id === toAccountId) ?? accounts[1] ?? accounts[0];
  const fromCurrency = ((fromAccount?.currency as SupportedCurrency) || baseCurrency);
  const toCurrency = ((toAccount?.currency as SupportedCurrency) || baseCurrency);
  const isCrossCurrency = fromCurrency !== toCurrency;

  const savedDefaultRate = useMemo(
    () => resolveDefaultTransferRate(fromCurrency, toCurrency, baseCurrency, exchangeRates),
    [fromCurrency, toCurrency, baseCurrency, exchangeRates],
  );

  const defaultRateText =
    savedDefaultRate != null ? Number(savedDefaultRate.toPrecision(6)).toString() : "";
  const activeRateText = isCrossCurrency ? (rateDraft ?? defaultRateText) : "";

  const derivedTargetText = useMemo(() => {
    if (!isCrossCurrency) return "";
    const numAmt = Number(amountInput);
    const numRate = Number(activeRateText);
    if (Number.isFinite(numAmt) && numAmt > 0 && Number.isFinite(numRate) && numRate > 0) {
      return (numAmt * numRate).toFixed(2);
    }
    return "";
  }, [isCrossCurrency, amountInput, activeRateText]);

  const activeTargetText = isCrossCurrency ? (targetDraft ?? derivedTargetText) : "";

  function handleFromAccountChange(nextId: string) {
    setFromAccountId(nextId);
    setRateDraft(null);
    setTargetDraft(null);
  }

  function handleToAccountChange(nextId: string) {
    setToAccountId(nextId);
    setRateDraft(null);
    setTargetDraft(null);
  }

  function handleAmountChange(nextAmount: string) {
    setAmountInput(nextAmount);
    setTargetDraft(null);
  }

  function handleRateChange(nextRate: string) {
    setRateDraft(nextRate);
    setTargetDraft(null);
  }

  function handleTargetChange(nextTarget: string) {
    setTargetDraft(nextTarget);
    const numAmt = Number(amountInput);
    const numTarget = Number(nextTarget);
    if (Number.isFinite(numAmt) && numAmt > 0 && Number.isFinite(numTarget) && numTarget > 0) {
      setRateDraft(Number((numTarget / numAmt).toPrecision(6)).toString());
    } else if (!nextTarget) {
      setRateDraft(null);
    }
  }

  useEffect(() => {
    if (!isPending && state.error === null && hasSubmittedRef.current) {
      hasSubmittedRef.current = false;
      formRef.current?.reset();
      if (onSuccess) {
        onSuccess();
      } else {
        queueMicrotask(() => {
          setAmountInput("");
          setRateDraft(null);
          setTargetDraft(null);
          setIdempotencyKey(crypto.randomUUID());
        });
      }
    }
  }, [isPending, state.error, onSuccess]);

  const canTransfer = accounts.length >= 2;
  const numericAmount = Number(amountInput);
  const numericTarget = Number(activeTargetText);
  const previewValid =
    isCrossCurrency &&
    Number.isFinite(numericAmount) &&
    numericAmount > 0 &&
    Number.isFinite(numericTarget) &&
    numericTarget > 0;

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={() => {
        hasSubmittedRef.current = true;
      }}
      className="flex flex-col gap-4 rounded-2xl border border-blue-100 dark:border-blue-500/25 bg-blue-50/30 dark:bg-[#161E1B] p-6 shadow-sm"
    >
      <input type="hidden" name="workspaceId" value={workspaceId} />
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />

      <div>
        <h2 className="font-semibold text-neutral-900 dark:text-[#ECEAE4]">{tForm("title")}</h2>
        <p className="mt-1 text-sm text-neutral-500 dark:text-[#9AA39F]">{tForm("hint")}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="from-account" className="text-sm font-medium text-neutral-700 dark:text-[#ECEAE4]">
            {tForm("fromAccount")}
          </label>
          <select
            id="from-account"
            name="fromAccountId"
            value={fromAccountId}
            onChange={(e) => handleFromAccountChange(e.target.value)}
            className="rounded-lg border border-neutral-300 dark:border-[#26302C] bg-white dark:bg-[#1E2824] dark:text-[#ECEAE4] px-3 py-2 text-start"
            required
            disabled={!canTransfer}
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} ({account.currency ?? baseCurrency})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="to-account" className="text-sm font-medium text-neutral-700 dark:text-[#ECEAE4]">
            {tForm("toAccount")}
          </label>
          <select
            id="to-account"
            name="toAccountId"
            value={toAccountId}
            onChange={(e) => handleToAccountChange(e.target.value)}
            className="rounded-lg border border-neutral-300 dark:border-[#26302C] bg-white dark:bg-[#1E2824] dark:text-[#ECEAE4] px-3 py-2 text-start"
            required
            disabled={!canTransfer}
          >
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name} ({account.currency ?? baseCurrency})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="transfer-amount" className="text-sm font-medium text-neutral-700 dark:text-[#ECEAE4]">
            {tForm("amount")} ({fromCurrency})
          </label>
          <input
            id="transfer-amount"
            name="amount"
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            dir="ltr"
            placeholder="0.00"
            value={amountInput}
            onChange={(e) => handleAmountChange(e.target.value)}
            className="rounded-lg border border-neutral-300 dark:border-[#26302C] bg-white dark:bg-[#1E2824] dark:text-[#ECEAE4] px-3 py-2 text-start font-mono text-base font-bold"
            required
            disabled={!canTransfer}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="transfer-date" className="text-sm font-medium text-neutral-700 dark:text-[#ECEAE4]">
            {tForm("date")}
          </label>
          <input
            id="transfer-date"
            name="transferDate"
            type="date"
            defaultValue={todayIsoDate()}
            className="rounded-lg border border-neutral-300 dark:border-[#26302C] bg-white dark:bg-[#1E2824] dark:text-[#ECEAE4] px-3 py-2 text-start"
            required
            disabled={!canTransfer}
          />
        </div>

        {isCrossCurrency && (
          <div className="sm:col-span-2 rounded-xl border border-amber-200 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-950/20 p-3.5 flex flex-col gap-3">
            {!canUseMultiCurrency ? (
              <p className="text-xs font-medium text-amber-800 dark:text-amber-200">
                {tFeatureGate("multiCurrency")}{" "}
                <Link href="/pricing" className="font-bold underline">
                  ↗
                </Link>
              </p>
            ) : (
              <>
                {savedDefaultRate == null && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800 dark:text-amber-300">
                    <span>{tForm("missingRatePrompt")}</span>
                    <Link href="/dashboard/accounts#exchange-rates" className="font-semibold underline">
                      {tForm("manageRatesHint")}
                    </Link>
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="transfer-exchange-rate"
                      className="text-xs font-medium text-neutral-700 dark:text-[#ECEAE4]"
                    >
                      {tForm("exchangeRateLabel", { from: fromCurrency, to: toCurrency })}
                    </label>
                    <input
                      id="transfer-exchange-rate"
                      name="exchangeRate"
                      type="number"
                      step="any"
                      min="0.000001"
                      inputMode="decimal"
                      dir="ltr"
                      value={activeRateText}
                      onChange={(e) => handleRateChange(e.target.value)}
                      placeholder="0.00"
                      className="rounded-lg border border-neutral-300 dark:border-[#26302C] bg-white dark:bg-[#1E2824] dark:text-[#ECEAE4] px-3 py-2 font-mono text-sm"
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor="transfer-target-amount"
                      className="text-xs font-medium text-neutral-700 dark:text-[#ECEAE4]"
                    >
                      {tForm("targetAmountLabel", { currency: toCurrency })}
                    </label>
                    <input
                      id="transfer-target-amount"
                      name="targetAmount"
                      type="number"
                      step="0.01"
                      min="0.01"
                      inputMode="decimal"
                      dir="ltr"
                      value={activeTargetText}
                      onChange={(e) => handleTargetChange(e.target.value)}
                      placeholder="0.00"
                      className="rounded-lg border border-neutral-300 dark:border-[#26302C] bg-white dark:bg-[#1E2824] dark:text-[#ECEAE4] px-3 py-2 font-mono text-sm font-bold"
                    />
                  </div>
                </div>

                {previewValid && (
                  <p className="rounded-lg bg-white/80 dark:bg-[#161E1B] px-3 py-2 text-xs font-semibold text-emerald-800 dark:text-[#34D399]">
                    {tForm("conversionPreview", {
                      fromAmount: formatMoney(toMinorUnits(numericAmount), {
                        currency: fromCurrency,
                        locale,
                      }),
                      toAmount: formatMoney(toMinorUnits(fromMinorUnits(toMinorUnits(numericTarget))), {
                        currency: toCurrency,
                        locale,
                      }),
                    })}
                  </p>
                )}
              </>
            )}
          </div>
        )}

        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <label htmlFor="transfer-description" className="text-sm font-medium text-neutral-700 dark:text-[#ECEAE4]">
            {tForm("description")}
          </label>
          <input
            id="transfer-description"
            name="description"
            type="text"
            placeholder={tCommon("optional")}
            className="rounded-lg border border-neutral-300 dark:border-[#26302C] bg-white dark:bg-[#1E2824] dark:text-[#ECEAE4] px-3 py-2 text-start"
            disabled={!canTransfer}
          />
        </div>
      </div>

      {!canTransfer && (
        <p className="text-sm text-amber-600 dark:text-amber-400">{tForm("needsTwoAccounts")}</p>
      )}

      {state.error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={isPending || !canTransfer || (isCrossCurrency && !canUseMultiCurrency)}
          className="rounded-xl bg-blue-700 dark:bg-blue-600 px-5 py-2.5 font-medium text-white shadow-xs transition hover:bg-blue-800 dark:hover:bg-blue-500 disabled:opacity-60"
        >
          {isPending ? tCommon("saving") : tForm("submit")}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={isPending}
            className="rounded-xl border border-neutral-300 dark:border-[#26302C] px-4 py-2.5 font-medium text-neutral-700 dark:text-[#ECEAE4] transition hover:bg-neutral-100 dark:hover:bg-[#1E2824] disabled:opacity-60"
          >
            {tCommon("cancel")}
          </button>
        )}
      </div>
    </form>
  );
}
