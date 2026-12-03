"use client";

import { useState } from "react";
import {
  hasConfiguredPaymentDetails,
  normalizePaymentDetails,
  resolveSafePaymentUrl,
  type WorkspacePaymentDetails,
} from "@/features/invoices/payment-url";

export function InvoicePaymentInstructions({
  paymentDetails,
  isEn = false,
}: {
  paymentDetails?: Partial<WorkspacePaymentDetails> | null;
  isEn?: boolean;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!hasConfiguredPaymentDetails(paymentDetails)) {
    return null;
  }

  const details = normalizePaymentDetails(paymentDetails);
  const instapayUrl = resolveSafePaymentUrl(details.instapayHandle);

  async function handleCopy(key: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((current) => (current === key ? null : current)), 2000);
    } catch (error) {
      console.error("Failed to copy payment field:", error);
    }
  }

  const rows: Array<{
    key: string;
    label: string;
    value: string;
    href?: string | null;
  }> = [];

  if (details.instapayHandle) {
    rows.push({
      key: "instapay",
      label: isEn ? "InstaPay" : "إنستاباي (InstaPay)",
      value: details.instapayHandle,
      href: instapayUrl,
    });
  }

  if (details.walletNumber) {
    rows.push({
      key: "wallet",
      label: isEn ? "Mobile Wallet" : "محفظة إلكترونية",
      value: details.walletNumber,
    });
  }

  if (details.bankAccountOrIban) {
    rows.push({
      key: "bank",
      label: details.bankName
        ? `${isEn ? "Bank Transfer" : "تحويل بنكي"} — ${details.bankName}`
        : isEn
          ? "Bank Account / IBAN"
          : "حساب بنكي / IBAN",
      value: details.bankAccountOrIban,
    });
  }

  const copyLabel = isEn ? "Copy" : "نسخ";
  const copiedLabel = isEn ? "Copied!" : "تم النسخ!";

  return (
    <section className="mt-8 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4 sm:p-5 text-xs text-neutral-700">
      <h3 className="text-sm font-bold text-emerald-900">
        {isEn ? "How to Pay" : "بيانات وطرق الدفع"}
      </h3>

      {rows.length > 0 && (
        <div className="mt-3 flex flex-col gap-2.5">
          {rows.map((row) => (
            <div
              key={row.key}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-white px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-[11px] font-semibold text-neutral-500">{row.label}</p>
                <p className="mt-0.5 font-mono text-xs sm:text-sm font-bold text-neutral-900 break-all" dir="ltr">
                  {row.value}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0 print:hidden">
                {row.href && (
                  <a
                    href={row.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-md border border-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-50"
                  >
                    {isEn ? "Open Link" : "فتح الرابط"}
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => handleCopy(row.key, row.value)}
                  className={`rounded-md px-3 py-1 text-[11px] font-semibold transition ${
                    copiedKey === row.key
                      ? "bg-emerald-700 text-white"
                      : "bg-neutral-900 text-white hover:bg-neutral-800"
                  }`}
                >
                  {copiedKey === row.key ? copiedLabel : copyLabel}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {details.paymentNote && (
        <p className="mt-3 text-xs leading-relaxed text-emerald-900/80">
          {details.paymentNote}
        </p>
      )}
    </section>
  );
}
