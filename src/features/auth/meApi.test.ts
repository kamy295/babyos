import { describe, expect, it, vi } from "vitest";
import {
  deriveAuthGateStatus,
  getSafeSignInErrorMessage,
} from "./authState";
import {
  MeApiError,
  fetchMe,
  resolveSelectedBaby,
  type MeResponse,
} from "./meApi";

const validMeResponse: MeResponse = {
  user: {
    id: "user-1",
    email: "parent@example.com",
    emailConfirmed: true,
  },
  memberships: [
    { familyId: "fam-1", familyName: "Family One", role: "owner" },
  ],
  activeFamily: { id: "fam-1", name: "Family One", role: "owner" },
  babies: [{ id: "baby-1", name: "Aarav" }],
};

describe("fetchMe", () => {
  it("sends Authorization Bearer token and optional X-Family-Id header", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(validMeResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const result = await fetchMe("token-123", {
      familyId: "fam-1",
      fetcher,
    });

    expect(result).toEqual(validMeResponse);
    expect(fetcher).toHaveBeenCalledWith(
      "/api/me",
      expect.objectContaining({
        method: "GET",
        headers: {
          Authorization: "Bearer token-123",
          "X-Family-Id": "fam-1",
        },
      }),
    );
  });

  it("omits X-Family-Id when no family has been selected", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(validMeResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await fetchMe("token-456", { fetcher });

    expect(fetcher).toHaveBeenCalledWith(
      "/api/me",
      expect.objectContaining({
        headers: { Authorization: "Bearer token-456" },
      }),
    );
  });

  it("rejects an empty access token before making a network call", async () => {
    const fetcher = vi.fn<typeof fetch>();

    await expect(fetchMe("   ", { fetcher })).rejects.toMatchObject({
      name: "MeApiError",
      status: 401,
      code: "UNAUTHORIZED",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    {
      status: 401,
      code: "UNAUTHORIZED",
      message: "Invalid or expired token.",
    },
    {
      status: 403,
      code: "EMAIL_NOT_VERIFIED",
      message: "Email verification is required.",
    },
    {
      status: 403,
      code: "FAMILY_ACCESS_DENIED",
      message: "You do not have access to the requested family.",
    },
    {
      status: 503,
      code: "AUTH_UNAVAILABLE",
      message: "Authentication service is temporarily unavailable.",
    },
  ])(
    "preserves structured error code and message for $status $code without leaking token",
    async ({ status, code, message }) => {
      const fetcher = vi.fn<typeof fetch>(async () =>
        new Response(JSON.stringify({ error: { code, message } }), {
          status,
          headers: { "Content-Type": "application/json" },
        }),
      );

      let caught: unknown;
      try {
        await fetchMe("super-secret-jwt", { fetcher });
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(MeApiError);
      expect(caught).toMatchObject({ status, code, message });
      expect((caught as Error).message).not.toContain("super-secret-jwt");
    },
  );

  it("fails safely when /api/me returns malformed JSON", async () => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify({ unexpected: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(fetchMe("token-123", { fetcher })).rejects.toMatchObject({
      status: 500,
      code: "INVALID_ME_RESPONSE",
    });
  });

  it("supports multiple memberships with activeFamily null", async () => {
    const multiMe: MeResponse = {
      user: { id: "user-1", email: "p@example.com", emailConfirmed: true },
      memberships: [
        { familyId: "fam-1", familyName: "Family One", role: "owner" },
        { familyId: "fam-2", familyName: "Family Two", role: "member" },
      ],
      activeFamily: null,
      babies: [],
    };
    const fetcher = vi.fn<typeof fetch>(async () =>
      new Response(JSON.stringify(multiMe), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(fetchMe("token-123", { fetcher })).resolves.toEqual(multiMe);
  });
});

describe("resolveSelectedBaby", () => {
  it("returns null for 0 babies", () => {
    expect(resolveSelectedBaby([], "baby-1")).toBeNull();
  });

  it("auto-selects the sole baby even if requestedBabyId is null or stale", () => {
    const babies = [{ id: "baby-1", name: "Aarav" }];
    expect(resolveSelectedBaby(babies, null)).toEqual(babies[0]);
    expect(resolveSelectedBaby(babies, "stale-id")).toEqual(babies[0]);
  });

  it("requires explicit valid selection when multiple babies exist", () => {
    const babies = [
      { id: "baby-1", name: "Aarav" },
      { id: "baby-2", name: "Meera" },
    ];
    expect(resolveSelectedBaby(babies, null)).toBeNull();
    expect(resolveSelectedBaby(babies, "baby-foreign")).toBeNull();
    expect(resolveSelectedBaby(babies, "baby-2")).toEqual(babies[1]);
  });
});

describe("deriveAuthGateStatus", () => {
  const base = {
    isConfigured: true,
    isInitializing: false,
    hasSession: true,
    isLoadingMe: false,
    me: validMeResponse,
    activeBaby: validMeResponse.babies[0] ?? null,
    errorKind: "none" as const,
  };

  it("covers all auth gate states accurately", () => {
    expect(deriveAuthGateStatus({ ...base, isConfigured: false })).toBe(
      "config-error",
    );
    expect(deriveAuthGateStatus({ ...base, isInitializing: true })).toBe(
      "loading",
    );
    expect(deriveAuthGateStatus({ ...base, hasSession: false })).toBe(
      "unauthenticated",
    );
    expect(
      deriveAuthGateStatus({ ...base, errorKind: "email-unverified" }),
    ).toBe("email-unverified");
    expect(deriveAuthGateStatus({ ...base, errorKind: "error" })).toBe("error");
    expect(deriveAuthGateStatus({ ...base, isLoadingMe: true })).toBe("loading");
    expect(deriveAuthGateStatus({ ...base, me: null })).toBe("loading");
    expect(
      deriveAuthGateStatus({
        ...base,
        me: {
          ...validMeResponse,
          user: { ...validMeResponse.user, emailConfirmed: false },
        },
      }),
    ).toBe("email-unverified");
    expect(
      deriveAuthGateStatus({
        ...base,
        me: { ...validMeResponse, memberships: [], activeFamily: null, babies: [] },
      }),
    ).toBe("no-family");
    expect(
      deriveAuthGateStatus({
        ...base,
        me: {
          ...validMeResponse,
          memberships: [
            { familyId: "fam-1", familyName: "Family One", role: "owner" },
            { familyId: "fam-2", familyName: "Family Two", role: "member" },
          ],
          activeFamily: null,
          babies: [],
        },
      }),
    ).toBe("select-family");
    expect(
      deriveAuthGateStatus({
        ...base,
        me: { ...validMeResponse, babies: [] },
        activeBaby: null,
      }),
    ).toBe("no-baby");
    expect(
      deriveAuthGateStatus({
        ...base,
        me: {
          ...validMeResponse,
          babies: [
            { id: "baby-1", name: "Aarav" },
            { id: "baby-2", name: "Meera" },
          ],
        },
        activeBaby: null,
      }),
    ).toBe("select-baby");
    expect(deriveAuthGateStatus(base)).toBe("ready");
  });
});

describe("getSafeSignInErrorMessage", () => {
  it("maps known Supabase errors to safe user-facing messages", () => {
    expect(
      getSafeSignInErrorMessage({ code: "invalid_credentials", status: 400 }),
    ).toBe("Invalid email or password.");
    expect(
      getSafeSignInErrorMessage({ code: "email_not_confirmed", status: 400 }),
    ).toBe("Please verify your email address before signing in.");
    expect(getSafeSignInErrorMessage({ status: 429 })).toBe(
      "Too many sign-in attempts. Please wait a moment and try again.",
    );
    expect(
      getSafeSignInErrorMessage(new Error("internal stack detail token-xyz")),
    ).toBe("Unable to sign in right now. Please try again.");
  });
});
