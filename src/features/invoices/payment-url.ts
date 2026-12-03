export type WorkspacePaymentDetails = {
  instapayHandle: string;
  walletNumber: string;
  bankName: string;
  bankAccountOrIban: string;
  paymentNote: string;
};

/**
 * Normalizes nullable workspace payment details into trimmed non-null strings.
 */
export function normalizePaymentDetails(
  input?: Partial<Record<keyof WorkspacePaymentDetails, string | null>> | null,
): WorkspacePaymentDetails {
  return {
    instapayHandle: (input?.instapayHandle ?? "").trim(),
    walletNumber: (input?.walletNumber ?? "").trim(),
    bankName: (input?.bankName ?? "").trim(),
    bankAccountOrIban: (input?.bankAccountOrIban ?? "").trim(),
    paymentNote: (input?.paymentNote ?? "").trim(),
  };
}

/** Returns true if at least one payment method or note is configured. */
export function hasConfiguredPaymentDetails(
  input?: Partial<Record<keyof WorkspacePaymentDetails, string | null>> | null,
): boolean {
  const details = normalizePaymentDetails(input);
  return Boolean(
    details.instapayHandle ||
      details.walletNumber ||
      details.bankName ||
      details.bankAccountOrIban ||
      details.paymentNote,
  );
}

/**
 * Validates whether a handle/link should be rendered as a clickable external link.
 * Allows ONLY `https:` URLs to prevent `javascript:` / `data:` XSS vectors.
 */
export function resolveSafePaymentUrl(value: string | null | undefined): string | null {
  const trimmed = (value ?? "").trim();
  if (!trimmed || !/^https:\/\//i.test(trimmed)) {
    return null;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Builds a concise 1-line summary of primary payment channels for WhatsApp messages.
 */
export function formatPaymentSummaryLine(
  input: Partial<Record<keyof WorkspacePaymentDetails, string | null>> | null | undefined,
  labels: { instapay: string; wallet: string; bank: string },
): string | null {
  const details = normalizePaymentDetails(input);
  const parts: string[] = [];

  if (details.instapayHandle) {
    parts.push(`${labels.instapay}: ${details.instapayHandle}`);
  }
  if (details.walletNumber) {
    parts.push(`${labels.wallet}: ${details.walletNumber}`);
  }
  if (details.bankAccountOrIban) {
    const bankLabel = details.bankName ? `${labels.bank} (${details.bankName})` : labels.bank;
    parts.push(`${bankLabel}: ${details.bankAccountOrIban}`);
  }

  return parts.length > 0 ? parts.join(" · ") : null;
}
