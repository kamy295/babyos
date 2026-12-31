import type { AuthGateStatus } from "./authContext";
import { resolveSelectedBaby, type MeBaby, type MeResponse } from "./meApi";

export function deriveAuthGateStatus(input: {
  isConfigured: boolean;
  isInitializing: boolean;
  hasSession: boolean;
  isLoadingMe: boolean;
  me: MeResponse | null;
  activeBaby: MeBaby | null;
  errorKind: "none" | "email-unverified" | "error";
}): AuthGateStatus {
  if (!input.isConfigured) {
    return "config-error";
  }

  if (input.isInitializing) {
    return "loading";
  }

  if (!input.hasSession) {
    return "unauthenticated";
  }

  if (input.errorKind === "email-unverified") {
    return "email-unverified";
  }

  if (input.errorKind === "error") {
    return "error";
  }

  if (input.isLoadingMe || !input.me) {
    return "loading";
  }

  if (!input.me.user.emailConfirmed) {
    return "email-unverified";
  }

  if (input.me.memberships.length === 0) {
    return "no-family";
  }

  if (!input.me.activeFamily) {
    return "select-family";
  }

  if (input.me.babies.length === 0) {
    return "no-baby";
  }

  const resolvedBaby = resolveSelectedBaby(
    input.me.babies,
    input.activeBaby?.id ?? null,
  );
  if (!resolvedBaby) {
    return "select-baby";
  }

  return "ready";
}

export function getSafeSignInErrorMessage(error: unknown): string {
  if (!error || typeof error !== "object") {
    return "Unable to sign in. Please try again.";
  }

  const candidate = error as { status?: unknown; code?: unknown };
  if (candidate.code === "email_not_confirmed") {
    return "Please verify your email address before signing in.";
  }

  if (
    candidate.code === "invalid_credentials" ||
    candidate.status === 400 ||
    candidate.status === 401
  ) {
    return "Invalid email or password.";
  }

  if (candidate.status === 429) {
    return "Too many sign-in attempts. Please wait a moment and try again.";
  }

  return "Unable to sign in right now. Please try again.";
}
