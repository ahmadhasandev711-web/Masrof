export type AuthErrorKey =
  | "invalidCredentials"
  | "emailNotVerified"
  | "userNotFound"
  | "emailAlreadyInUse"
  | "phoneAlreadyInUse"
  | "weakPassword"
  | "tooManyRequests"
  | "registerFailed"
  | "resetSendFailed"
  | "resetFailed"
  | "verificationSendFailed";

export interface AuthErrorLike {
  message?: string | null;
  code?: string | null;
  status?: number | null;
}

export type AuthErrorContext =
  | "login"
  | "register"
  | "resetSend"
  | "resetConfirm"
  | "verifySend";

const DEFAULT_ERROR_KEY: Record<AuthErrorContext, AuthErrorKey> = {
  login: "invalidCredentials",
  register: "registerFailed",
  resetSend: "resetSendFailed",
  resetConfirm: "resetFailed",
  verifySend: "verificationSendFailed",
};

/**
 * Maps raw Better Auth errors to localized `auth.errors.*` translation keys.
 * Ensures upstream English error text is never surfaced verbatim to users.
 */
export function resolveAuthErrorKey(
  error: AuthErrorLike | string | null | undefined,
  context: AuthErrorContext,
): AuthErrorKey {
  if (!error) return DEFAULT_ERROR_KEY[context];

  const status = typeof error === "object" ? error.status : undefined;
  const code = (typeof error === "object" ? error.code : "") ?? "";
  const message = typeof error === "string" ? error : (error.message ?? "");
  const combined = `${code} ${message}`.toLowerCase();

  if (status === 429 || combined.includes("too_many_requests") || combined.includes("too many")) {
    return "tooManyRequests";
  }

  if (context === "login") {
    if (
      combined.includes("email_not_verified") ||
      combined.includes("not verified") ||
      combined.includes("unverified") ||
      combined.includes("verif")
    ) {
      return "emailNotVerified";
    }
    if (
      combined.includes("user_not_found") ||
      combined.includes("user not found") ||
      combined.includes("not found") ||
      combined.includes("invalid_phone_number_or_password")
    ) {
      return "userNotFound";
    }
    return "invalidCredentials";
  }

  if (context === "register") {
    if (
      combined.includes("phone_number_already_exists") ||
      (combined.includes("phone") && combined.includes("exist"))
    ) {
      return "phoneAlreadyInUse";
    }
    if (
      combined.includes("user_already_exists") ||
      combined.includes("email_already_exists") ||
      (combined.includes("email") && combined.includes("exist")) ||
      combined.includes("already registered")
    ) {
      return "emailAlreadyInUse";
    }
    if (
      combined.includes("password_too_short") ||
      combined.includes("too weak") ||
      combined.includes("weak password")
    ) {
      return "weakPassword";
    }
    return "registerFailed";
  }

  return DEFAULT_ERROR_KEY[context];
}
