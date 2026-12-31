import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { AuthContextValue } from "./authContext";
import { AuthGateView } from "./AuthGate";
import SignInView from "./SignInView";

function makeAuthValue(
  overrides: Partial<AuthContextValue> = {},
): AuthContextValue {
  return {
    status: "ready",
    session: null,
    user: null,
    me: {
      user: {
        id: "user-1",
        email: "parent@example.com",
        emailConfirmed: true,
      },
      memberships: [
        { familyId: "fam-1", familyName: "Kapoor Family", role: "owner" },
      ],
      activeFamily: { id: "fam-1", name: "Kapoor Family", role: "owner" },
      babies: [{ id: "baby-1", name: "Aarav" }],
    },
    memberships: [
      { familyId: "fam-1", familyName: "Kapoor Family", role: "owner" },
    ],
    activeFamily: { id: "fam-1", name: "Kapoor Family", role: "owner" },
    babies: [{ id: "baby-1", name: "Aarav" }],
    activeBaby: { id: "baby-1", name: "Aarav" },
    errorMessage: "",
    isSigningIn: false,
    signIn: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    selectFamily: vi.fn().mockResolvedValue(undefined),
    selectBaby: vi.fn(),
    clearFamilySelection: vi.fn().mockResolvedValue(undefined),
    clearBabySelection: vi.fn(),
    retryLoadAccount: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("SignInView", () => {
  it("renders email/password sign-in without any public signup flow", () => {
    const html = renderToStaticMarkup(
      createElement(SignInView, {
        errorMessage: "Invalid email or password.",
        isSubmitting: false,
        onSignIn: vi.fn().mockResolvedValue(undefined),
      }),
    );

    expect(html).toContain("Sign in to BabyOS");
    expect(html).toContain('type="email"');
    expect(html).toContain('type="password"');
    expect(html).toContain("Invalid email or password.");
    expect(html.toLowerCase()).not.toContain("sign up");
    expect(html.toLowerCase()).not.toContain("register");
    expect(html.toLowerCase()).not.toContain("create account");
  });

  it("disables inputs and button while signing in", () => {
    const html = renderToStaticMarkup(
      createElement(SignInView, {
        isSubmitting: true,
        onSignIn: vi.fn().mockResolvedValue(undefined),
      }),
    );

    expect(html).toContain("Signing in...");
    expect(html).toContain("disabled=\"\"");
  });
});

describe("AuthGateView", () => {
  const protectedContent = createElement("div", null, "Protected App Content");

  it("renders loading state while restoring session", () => {
    const html = renderToStaticMarkup(
      createElement(AuthGateView, {
        auth: makeAuthValue({ status: "loading" }),
        children: protectedContent,
      }),
    );

    expect(html).toContain("Loading BabyOS...");
    expect(html).not.toContain("Protected App Content");
  });

  it("renders sign-in screen when unauthenticated", () => {
    const html = renderToStaticMarkup(
      createElement(AuthGateView, {
        auth: makeAuthValue({
          status: "unauthenticated",
          errorMessage: "Your session has expired. Please sign in again.",
        }),
        children: protectedContent,
      }),
    );

    expect(html).toContain("Sign in to BabyOS");
    expect(html).toContain("Your session has expired. Please sign in again.");
    expect(html).not.toContain("Protected App Content");
  });

  it("renders email verification prompt when email is unverified", () => {
    const html = renderToStaticMarkup(
      createElement(AuthGateView, {
        auth: makeAuthValue({
          status: "email-unverified",
          errorMessage: "Email verification is required.",
        }),
        children: protectedContent,
      }),
    );

    expect(html).toContain("Verify your email");
    expect(html).toContain("Sign out");
    expect(html).not.toContain("Protected App Content");
  });

  it("renders Retry and Sign out when /api/me fails", () => {
    const html = renderToStaticMarkup(
      createElement(AuthGateView, {
        auth: makeAuthValue({
          status: "error",
          errorMessage: "Authentication service is temporarily unavailable.",
        }),
        children: protectedContent,
      }),
    );

    expect(html).toContain("Unable to load your account");
    expect(html).toContain("Retry");
    expect(html).toContain("Sign out");
    expect(html).not.toContain("Protected App Content");
  });

  it("renders explicit family picker when multiple families exist", () => {
    const html = renderToStaticMarkup(
      createElement(AuthGateView, {
        auth: makeAuthValue({
          status: "select-family",
          memberships: [
            { familyId: "fam-1", familyName: "Family One", role: "owner" },
            { familyId: "fam-2", familyName: "Family Two", role: "member" },
          ],
          activeFamily: null,
        }),
        children: protectedContent,
      }),
    );

    expect(html).toContain("Choose a family");
    expect(html).toContain("Family One");
    expect(html).toContain("Family Two");
    expect(html).not.toContain("Protected App Content");
  });

  it("renders explicit baby picker when multiple babies exist", () => {
    const html = renderToStaticMarkup(
      createElement(AuthGateView, {
        auth: makeAuthValue({
          status: "select-baby",
          babies: [
            { id: "baby-1", name: "Aarav" },
            { id: "baby-2", name: "Meera" },
          ],
          activeBaby: null,
        }),
        children: protectedContent,
      }),
    );

    expect(html).toContain("Choose a baby");
    expect(html).toContain("Aarav");
    expect(html).toContain("Meera");
    expect(html).not.toContain("Protected App Content");
  });

  it("renders context bar and children when ready", () => {
    const html = renderToStaticMarkup(
      createElement(AuthGateView, {
        auth: makeAuthValue({
          memberships: [
            { familyId: "fam-1", familyName: "Kapoor Family", role: "owner" },
            { familyId: "fam-2", familyName: "Second Family", role: "member" },
          ],
          babies: [
            { id: "baby-1", name: "Aarav" },
            { id: "baby-2", name: "Meera" },
          ],
        }),
        children: protectedContent,
      }),
    );

    expect(html).toContain("parent@example.com");
    expect(html).toContain("Kapoor Family");
    expect(html).toContain("Aarav");
    expect(html).toContain("Switch family");
    expect(html).toContain("Switch baby");
    expect(html).toContain("Sign out");
    expect(html).toContain("Protected App Content");
  });

  it("hides switch buttons when only one family and one baby exist", () => {
    const html = renderToStaticMarkup(
      createElement(AuthGateView, {
        auth: makeAuthValue(),
        children: protectedContent,
      }),
    );

    expect(html).not.toContain("Switch family");
    expect(html).not.toContain("Switch baby");
    expect(html).toContain("Sign out");
    expect(html).toContain("Protected App Content");
  });
});
