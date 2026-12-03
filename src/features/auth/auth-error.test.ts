import { describe, expect, it } from "vitest";
import { resolveAuthErrorKey } from "./auth-error";

describe("resolveAuthErrorKey", () => {
  it("maps raw Better Auth invalid email or password to invalidCredentials", () => {
    expect(resolveAuthErrorKey({ message: "Invalid email or password" }, "login")).toBe("invalidCredentials");
    expect(resolveAuthErrorKey({ code: "INVALID_EMAIL_OR_PASSWORD" }, "login")).toBe("invalidCredentials");
  });

  it("maps unverified email errors to emailNotVerified", () => {
    expect(resolveAuthErrorKey({ message: "Email is not verified" }, "login")).toBe("emailNotVerified");
    expect(resolveAuthErrorKey({ code: "EMAIL_NOT_VERIFIED" }, "login")).toBe("emailNotVerified");
  });

  it("maps unknown user / phone login errors to userNotFound", () => {
    expect(resolveAuthErrorKey({ message: "User not found" }, "login")).toBe("userNotFound");
    expect(resolveAuthErrorKey({ message: "INVALID_PHONE_NUMBER_OR_PASSWORD" }, "login")).toBe("userNotFound");
  });

  it("never exposes unknown raw English messages in any context", () => {
    expect(resolveAuthErrorKey({ message: "Some arbitrary English server error" }, "login")).toBe("invalidCredentials");
    expect(resolveAuthErrorKey({ message: "Internal database constraint failure" }, "register")).toBe("registerFailed");
    expect(resolveAuthErrorKey({ message: "Reset rate glitch" }, "resetSend")).toBe("resetSendFailed");
    expect(resolveAuthErrorKey({ message: "Invalid token" }, "resetConfirm")).toBe("resetFailed");
    expect(resolveAuthErrorKey({ message: "SMTP failed" }, "verifySend")).toBe("verificationSendFailed");
  });

  it("maps registration duplicate email, phone, and weak password errors", () => {
    expect(resolveAuthErrorKey({ code: "PHONE_NUMBER_ALREADY_EXISTS" }, "register")).toBe("phoneAlreadyInUse");
    expect(resolveAuthErrorKey({ message: "User with this email already exists" }, "register")).toBe("emailAlreadyInUse");
    expect(resolveAuthErrorKey({ code: "PASSWORD_TOO_SHORT" }, "register")).toBe("weakPassword");
  });

  it("detects HTTP 429 rate-limit errors across contexts", () => {
    expect(resolveAuthErrorKey({ status: 429, message: "Too many requests" }, "login")).toBe("tooManyRequests");
    expect(resolveAuthErrorKey({ code: "TOO_MANY_REQUESTS" }, "resetSend")).toBe("tooManyRequests");
  });
});
