import { describe, expect, it } from "vitest";
import { invoiceShareWhatsAppMessage } from "@/features/whatsapp/messages";
import arWhatsapp from "@/i18n/messages/ar/whatsapp";

function createArabicTranslator() {
  return (key: string, values?: Record<string, string | number>) => {
    const [, leaf] = key.split(".");
    const dict = arWhatsapp.whatsapp.invoiceShare as Record<string, string>;
    let text = dict[leaf ?? ""] ?? key;
    if (values) {
      for (const [k, v] of Object.entries(values)) {
        text = text.replaceAll(`{${k}}`, String(v));
      }
    }
    return text;
  };
}

describe("invoiceShareWhatsAppMessage", () => {
  it("builds an Arabic invoice share message with client, invoice, payment summary, and link", () => {
    const message = invoiceShareWhatsAppMessage(createArabicTranslator(), {
      clientName: "أحمد",
      invoiceNumber: "INV-001",
      remainingLabel: "1,500 ج.م.",
      dueDateLabel: "10 ديسمبر",
      workspaceName: "استوديو النور",
      shareUrl: "https://sanadat.site/i/tok123",
      paymentSummary: "إنستاباي: ahmed@instapay",
    });

    expect(message).toContain("أهلاً أحمد");
    expect(message).toContain("INV-001");
    expect(message).toContain("1,500 ج.م.");
    expect(message).toContain("إنستاباي: ahmed@instapay");
    expect(message).toContain("https://sanadat.site/i/tok123");
  });
});
