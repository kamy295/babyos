import { describe, expect, it, vi } from "vitest";
import {
  ApiRequestError,
  authenticatedFetch,
  buildAuthenticatedHeaders,
  toApiRequestError,
  type AuthenticatedApiContext,
} from "./authenticatedApi";

function makeAuth(
  overrides: Partial<AuthenticatedApiContext> = {},
): AuthenticatedApiContext {
  return {
    getAccessToken: () => "token-1",
    familyId: "fam-1",
    babyId: "baby-1",
    ...overrides,
  };
}

describe("authenticatedApi", () => {
  it("attaches authenticated headers using the live token", async () => {
    let currentToken = "token-initial";
    const auth = makeAuth({ getAccessToken: () => currentToken });
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ ok: true }),
    );

    await authenticatedFetch(auth, "/api/notes", { method: "GET" }, fetcher);
    currentToken = "token-refreshed";

    await authenticatedFetch(
      auth,
      "/api/notes",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      },
      fetcher,
    );

    const firstHeaders = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
    const secondHeaders = new Headers(fetcher.mock.calls[1]?.[1]?.headers);

    expect(firstHeaders.get("Authorization")).toBe("Bearer token-initial");
    expect(firstHeaders.get("X-Family-Id")).toBe("fam-1");
    expect(firstHeaders.get("X-Baby-Id")).toBe("baby-1");

    expect(secondHeaders.get("Authorization")).toBe("Bearer token-refreshed");
    expect(secondHeaders.get("X-Family-Id")).toBe("fam-1");
    expect(secondHeaders.get("X-Baby-Id")).toBe("baby-1");
    expect(secondHeaders.get("Content-Type")).toBe("application/json");
  });

  it.each([
    {
      name: "plain object",
      headers: {
        "Content-Type": "application/json",
        "X-Custom": "custom-value",
      },
    },
    {
      name: "Headers instance",
      headers: new Headers({
        "Content-Type": "application/json",
        "X-Custom": "custom-value",
      }),
    },
    {
      name: "tuple array",
      headers: [
        ["Content-Type", "application/json"],
        ["X-Custom", "custom-value"],
      ] as [string, string][],
    },
  ])("preserves existing headers supplied as $name", async ({ headers }) => {
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ ok: true }),
    );

    await authenticatedFetch(
      makeAuth(),
      "/api/notes",
      { method: "POST", headers },
      fetcher,
    );

    const actual = new Headers(fetcher.mock.calls[0]?.[1]?.headers);

    expect(actual.get("Content-Type")).toBe("application/json");
    expect(actual.get("X-Custom")).toBe("custom-value");
    expect(actual.get("Authorization")).toBe("Bearer token-1");
    expect(actual.get("X-Family-Id")).toBe("fam-1");
    expect(actual.get("X-Baby-Id")).toBe("baby-1");
  });

  it("fails closed with 401 and invokes onUnauthorized when session token is missing", () => {
    const onUnauthorized = vi.fn();

    expect(() =>
      buildAuthenticatedHeaders(
        makeAuth({ getAccessToken: () => null, onUnauthorized }),
      ),
    ).toThrow(ApiRequestError);
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it("fails closed with 409 when family or baby selection is missing", () => {
    expect(() =>
      buildAuthenticatedHeaders(makeAuth({ familyId: null })),
    ).toThrow("Please select a family before continuing.");
    expect(() => buildAuthenticatedHeaders(makeAuth({ babyId: "  " }))).toThrow(
      "Please select a baby before continuing.",
    );
  });

  it("invokes onUnauthorized on 401 HTTP responses", async () => {
    const onUnauthorized = vi.fn();
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json(
        {
          error: { code: "UNAUTHORIZED", message: "Invalid or expired token." },
        },
        { status: 401 },
      ),
    );

    const response = await authenticatedFetch(
      makeAuth({ onUnauthorized }),
      "/api/events",
      { method: "GET" },
      fetcher,
    );

    expect(response.status).toBe(401);
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });

  it.each([
    {
      status: 401,
      code: "UNAUTHORIZED",
      message: "Invalid or expired token.",
    },
    {
      status: 403,
      code: "BABY_ACCESS_DENIED",
      message: "You do not have access to the requested baby.",
    },
    {
      status: 409,
      code: "BABY_SELECTION_REQUIRED",
      message: "Multiple babies found.",
    },
    {
      status: 503,
      code: "AUTH_UNAVAILABLE",
      message: "Authentication service is temporarily unavailable.",
    },
  ])(
    "normalizes structured { error: { code, message } } for $status $code",
    async ({ status, code, message }) => {
      const response = new Response(
        JSON.stringify({ error: { code, message } }),
        { status, headers: { "Content-Type": "application/json" } },
      );

      await expect(
        toApiRequestError(response, "Fallback message"),
      ).resolves.toMatchObject({
        name: "ApiRequestError",
        status,
        code,
        message,
      });
    },
  );
});
