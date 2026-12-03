import { describe, expect, it } from "vitest";
import {
  formatPaymentSummaryLine,
  hasConfiguredPaymentDetails,
  resolveSafePaymentUrl,
} from "./payment-url";

describe("resolveSafePaymentUrl", () => {
  it("allows https URLs", () => {
    expect(resolveSafePaymentUrl("https://ipn.eg/S/ahmed")).toBe("https://ipn.eg/S/ahmed");
  });

  it("rejects javascript, data, http, and plain handles", () => {
    expect(resolveSafePaymentUrl("javascript:alert(1)")).toBeNull();
    expect(resolveSafePaymentUrl("data:text/html,<script>")).toBeNull();
    expect(resolveSafePaymentUrl("http://ipn.eg/S/ahmed")).toBeNull();
    expect(resolveSafePaymentUrl("ahmed@instapay")).toBeNull();
  });
});

describe("payment details helpers", () => {
  it("detects configured vs empty payment details", () => {
    expect(hasConfiguredPaymentDetails(null)).toBe(false);
    expect(hasConfiguredPaymentDetails({ instapayHandle: "   " })).toBe(false);
    expect(hasConfiguredPaymentDetails({ walletNumber: "01012345678" })).toBe(true);
  });

  it("formats a clean summary line for WhatsApp", () => {
    expect(
      formatPaymentSummaryLine(
        {
          instapayHandle: "ahmed@instapay",
          walletNumber: "01012345678",
          bankName: "CIB",
          bankAccountOrIban: "EG123",
        },
        { instapay: "إنستاباي", wallet: "محفظة", bank: "تحويل بنكي" },
      ),
    ).toBe("إنستاباي: ahmed@instapay · محفظة: 01012345678 · تحويل بنكي (CIB): EG123");
  });
});
