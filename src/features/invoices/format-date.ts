function resolveDateLocale(locale = "ar"): string {
  return locale.startsWith("en") ? "en-US" : "ar-EG-u-nu-latn";
}

/**
 * Formats an ISO date string into a localized calendar date (e.g. "3 Dec 2026").
 */
export function formatInvoiceDate(isoDate: string | null | undefined, locale = "ar"): string | null {
  if (!isoDate) return null;
  return new Intl.DateTimeFormat(resolveDateLocale(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(isoDate));
}

/**
 * Formats an ISO timestamp with full date + hour:minute (used in share modal and tooltips).
 */
export function formatInvoiceDateTime(
  isoDate: string | null | undefined,
  locale = "ar",
): string | null {
  if (!isoDate) return null;
  return new Intl.DateTimeFormat(resolveDateLocale(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(isoDate));
}

/**
 * Formats an ISO timestamp with compact day, month, and hour:minute for card read-receipt pills.
 */
export function formatInvoiceShortDateTime(
  isoDate: string | null | undefined,
  locale = "ar",
): string | null {
  if (!isoDate) return null;
  return new Intl.DateTimeFormat(resolveDateLocale(locale), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(isoDate));
}
