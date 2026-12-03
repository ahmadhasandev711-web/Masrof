"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Modal } from "@/components/ui/modal";
import { formatMoney } from "@/lib/money";
import {
  formatInvoiceDate,
  formatInvoiceDateTime,
} from "@/features/invoices/format-date";
import {
  formatPaymentSummaryLine,
  type WorkspacePaymentDetails,
} from "@/features/invoices/payment-url";
import type { InvoiceListItem } from "@/features/invoices/types";
import {
  getOrCreateShareTokenAction,
  regenerateShareTokenAction,
  toggleShareableAction,
} from "@/features/invoices/actions/share-invoice";
import {
  invoiceShareWhatsAppMessage,
  type WhatsAppTranslator,
} from "@/features/whatsapp/messages";
import { normalizeWhatsAppPhone } from "@/lib/whatsapp";
import { useLocale, useTranslations } from "next-intl";

export function InvoiceShareDialog({
  invoice,
  workspaceId,
  workspaceName,
  paymentDetails = null,
  currency,
  canUseWhatsApp,
  onClose,
}: {
  invoice: InvoiceListItem;
  workspaceId: string;
  workspaceName: string;
  paymentDetails?: WorkspacePaymentDetails | null;
  currency: string;
  canUseWhatsApp: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("forms.invoice");
  const tCommon = useTranslations("common");
  const tWhatsappMessages = useTranslations("whatsapp");
  const locale = useLocale();

  const [token, setToken] = useState<string | null>(invoice.shareToken ?? null);
  const [isShareable, setIsShareable] = useState<boolean>(invoice.isShareable ?? true);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [draftMessage, setDraftMessage] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const loadingToken = !token && !actionError;

  // Lazily ensure token exists if invoice didn't have one
  useEffect(() => {
    if (token) return;
    let active = true;
    getOrCreateShareTokenAction(invoice._id, workspaceId).then((res) => {
      if (!active) return;
      if (res.success && res.token) {
        setToken(res.token);
      } else if (res.error) {
        setActionError(res.error);
      }
    });
    return () => {
      active = false;
    };
  }, [token, invoice._id, workspaceId]);

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const shareUrl = token ? `${origin}/i/${token}` : "";

  const paymentSummary = useMemo(
    () =>
      invoice.remainingAmount > 0
        ? formatPaymentSummaryLine(paymentDetails, {
            instapay: t("instapayLabel"),
            wallet: t("walletLabel"),
            bank: t("bankLabel"),
          })
        : null,
    [invoice.remainingAmount, paymentDetails, t],
  );

  const defaultWhatsAppText = useMemo(() => {
    const translator: WhatsAppTranslator = (key, values) =>
      tWhatsappMessages(key as Parameters<typeof tWhatsappMessages>[0], values);
    return invoiceShareWhatsAppMessage(translator, {
      clientName: invoice.clientName,
      invoiceNumber: invoice.invoiceNumber,
      remainingLabel: formatMoney(invoice.remainingAmount, { currency, locale }),
      dueDateLabel: formatInvoiceDate(invoice.dueDate, locale),
      workspaceName,
      shareUrl,
      paymentSummary,
    });
  }, [
    tWhatsappMessages,
    invoice.clientName,
    invoice.invoiceNumber,
    invoice.remainingAmount,
    invoice.dueDate,
    currency,
    locale,
    workspaceName,
    shareUrl,
    paymentSummary,
  ]);

  const messageText = draftMessage ?? defaultWhatsAppText;

  async function handleCopy() {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch (e) {
      console.error("Failed to copy:", e);
    }
  }

  function handleRegenerate() {
    if (!confirm(t("regenerateLinkConfirm"))) return;
    startTransition(async () => {
      setActionError(null);
      const res = await regenerateShareTokenAction(invoice._id, workspaceId);
      if (res.success && res.token) {
        setToken(res.token);
        setDraftMessage(null);
      } else if (res.error) {
        setActionError(res.error);
      }
    });
  }

  function handleToggleShareable() {
    startTransition(async () => {
      setActionError(null);
      const nextState = !isShareable;
      const res = await toggleShareableAction(invoice._id, workspaceId, nextState);
      if (res.success) {
        setIsShareable(nextState);
      } else if (res.error) {
        setActionError(res.error);
      }
    });
  }

  const normalizedPhone = invoice.clientPhone ? normalizeWhatsAppPhone(invoice.clientPhone) : null;
  const whatsappHref = normalizedPhone
    ? `https://wa.me/${normalizedPhone}?text=${encodeURIComponent(messageText)}`
    : `https://wa.me/?text=${encodeURIComponent(messageText)}`;

  return (
    <Modal
      isOpen={true}
      onClose={onClose}
      title={t("shareDialogTitle")}
      subtitle={t("shareDialogSubtitle")}
      maxWidthClassName="max-w-md"
    >
      <div className="flex flex-col gap-4">
        {/* Invoice Summary Pill */}
        <div className="rounded-xl border border-neutral-100 dark:border-[#26302C] bg-neutral-50 dark:bg-[#1E2824] p-3 text-xs flex justify-between items-center">
          <div>
            <span className="font-semibold text-neutral-800 dark:text-[#ECEAE4]">{invoice.invoiceNumber}</span>
            <span className="text-neutral-500 dark:text-[#9AA39F] ms-2">({invoice.clientName})</span>
          </div>
          <span className="font-bold text-neutral-900 dark:text-[#ECEAE4]">
            {formatMoney(invoice.remainingAmount, { currency, locale })}
          </span>
        </div>

        {/* Viewed Status */}
        <div className="text-xs">
          {invoice.viewedAt ? (
            <p className="flex items-center gap-1.5 text-emerald-700 dark:text-[#34D399] font-medium">
              <span>👁️</span>
              <span>
                {t("viewedAt", {
                  date: formatInvoiceDateTime(invoice.viewedAt, locale) ?? "",
                })}
              </span>
            </p>
          ) : (
            <p className="text-neutral-400 dark:text-[#9AA39F]">{t("notViewedYet")}</p>
          )}
        </div>

        {actionError && (
          <div className="rounded-lg bg-rose-50 dark:bg-rose-950/30 p-2.5 text-xs text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30">
            {actionError}
          </div>
        )}

        {/* Link Field */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-neutral-700 dark:text-[#ECEAE4]">{t("directInvoiceLink")}</label>
          <div className="flex gap-2">
            <input
              type="text"
              readOnly
              value={loadingToken ? t("generating") : shareUrl}
              dir="ltr"
              className="flex-1 rounded-lg border border-neutral-300 dark:border-[#26302C] bg-neutral-50 dark:bg-[#1E2824] px-3 py-2 text-xs text-neutral-700 dark:text-[#ECEAE4] focus:outline-none"
            />
            <button
              type="button"
              disabled={loadingToken || !shareUrl}
              onClick={handleCopy}
              className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
                copied
                  ? "bg-emerald-600 dark:bg-[#10B981] text-white dark:text-[#04231A]"
                  : "bg-neutral-900 dark:bg-[#ECEAE4] text-white dark:text-[#0E1412] hover:bg-neutral-800 dark:hover:bg-white disabled:opacity-50"
              }`}
            >
              {copied ? t("linkCopied") : t("copyLink")}
            </button>
          </div>
        </div>

        {/* Editable WhatsApp Message Preview */}
        {canUseWhatsApp && (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="whatsapp-share-message"
                className="text-xs font-semibold text-neutral-700 dark:text-[#ECEAE4]"
              >
                {t("whatsappMessageLabel")}
              </label>
              {draftMessage !== null && (
                <button
                  type="button"
                  onClick={() => setDraftMessage(null)}
                  className="text-[11px] font-medium text-emerald-700 dark:text-[#34D399] hover:underline"
                >
                  {t("resetTemplate")}
                </button>
              )}
            </div>
            <textarea
              id="whatsapp-share-message"
              rows={6}
              value={messageText}
              onChange={(e) => setDraftMessage(e.target.value)}
              className="w-full rounded-lg border border-neutral-300 dark:border-[#26302C] bg-white dark:bg-[#1E2824] px-3 py-2 text-xs leading-relaxed text-neutral-800 dark:text-[#ECEAE4]"
            />
          </div>
        )}

        {/* Action Buttons */}
        <div className="flex flex-col gap-2 pt-2 border-t border-neutral-100 dark:border-[#26302C]">
          {/* WhatsApp Button */}
          {canUseWhatsApp && (
            <a
              href={loadingToken || !shareUrl ? undefined : whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={loadingToken || !shareUrl}
              className={`flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-sm transition ${
                loadingToken || !shareUrl
                  ? "pointer-events-none bg-emerald-600/50"
                  : "bg-emerald-600 hover:bg-emerald-700"
              }`}
            >
              <span>💬</span>
              <span>{loadingToken ? t("generating") : t("shareViaWhatsApp")}</span>
            </a>
          )}

          {/* Toggle Share / Regenerate Controls */}
          <div className="flex justify-between items-center text-xs pt-1">
            <button
              type="button"
              disabled={isPending}
              onClick={handleToggleShareable}
              className={`font-medium ${
                isShareable ? "text-amber-700 dark:text-amber-400 hover:underline" : "text-emerald-700 dark:text-[#34D399] hover:underline"
              }`}
            >
              {isShareable ? t("disableShare") : t("toggleShare")}
            </button>

            <button
              type="button"
              disabled={isPending}
              onClick={handleRegenerate}
              className="text-neutral-400 dark:text-[#9AA39F] hover:text-neutral-700 dark:hover:text-[#ECEAE4] hover:underline"
            >
              {isPending ? t("regenerating") : t("regenerateLink")}
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-neutral-300 dark:border-[#26302C] px-4 py-2 text-xs font-medium text-neutral-700 dark:text-[#ECEAE4] hover:bg-neutral-50 dark:hover:bg-[#1E2824]"
          >
            {tCommon("close")}
          </button>
        </div>
      </div>
    </Modal>
  );
}
