import type { User } from "@supabase/supabase-js";
import { Hono } from "hono";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createHealthApp } from "./app";
import {
  SupabaseConfigError,
  type UserSupabaseClient,
} from "./lib/supabaseUser";
import { createAuthMiddleware, extractBearerToken } from "./middleware/auth";
import {
  requireFamilyContext,
  type FamilyContextEnv,
} from "./middleware/familyContext";

type MockTableResult = {
  data: unknown;
  error: { message: string } | null;
};

type FakeSupabaseOptions = {
  user?: User | null;
  authError?: { message: string; name?: string; status?: number } | null;
  authThrows?: boolean;
  memberships?: MockTableResult;
  families?: MockTableResult;
  babies?: MockTableResult;
};

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-1",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-01-01T00:00:00.000Z",
    email: "parent@example.com",
    email_confirmed_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeFakeUserClient(options: FakeSupabaseOptions = {}) {
  const getUser = vi.fn(async () => {
    if (options.authThrows) {
      throw new Error("Network failure");
    }
    return {
      data: { user: options.user ?? null },
      error: options.authError ?? null,
    };
  });

  const fromCalls: Array<{
    table: string;
    selectColumns?: string;
    filters: Array<{ op: string; column: string; value: unknown }>;
  }> = [];

  const from = vi.fn((table: string) => {
    const call: (typeof fromCalls)[number] = { table, filters: [] };
    fromCalls.push(call);

    const resolveResult = (): MockTableResult => {
      if (table === "family_members") {
        return options.memberships ?? { data: [], error: null };
      }
      if (table === "families") {
        return options.families ?? { data: [], error: null };
      }
      if (table === "babies") {
        return options.babies ?? { data: [], error: null };
      }
      return { data: [], error: { message: `Unexpected table: ${table}` } };
    };

    const query = {
      select: vi.fn((columns: string) => {
        call.selectColumns = columns;
        return query;
      }),
      eq: vi.fn((column: string, value: unknown) => {
        call.filters.push({ op: "eq", column, value });
        return query;
      }),
      in: vi.fn((column: string, value: unknown) => {
        call.filters.push({ op: "in", column, value });
        return query;
      }),
      single: vi.fn(() => {
        throw new Error(`Unexpected .single() call on ${table}`);
      }),
      then: (
        onFulfilled: (value: MockTableResult) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(resolveResult()).then(onFulfilled, onRejected),
    };

    return query;
  });

  const client = {
    auth: { getUser },
    from,
  } as unknown as UserSupabaseClient;

  return { client, getUser, from, fromCalls };
}

describe("extractBearerToken", () => {
  it("extracts valid bearer tokens case-insensitively", () => {
    expect(extractBearerToken("Bearer abc.def.ghi")).toBe("abc.def.ghi");
    expect(extractBearerToken("  bearer   token-123  ")).toBe("token-123");
  });

  it("rejects missing or malformed authorization headers", () => {
    expect(extractBearerToken(undefined)).toBeNull();
    expect(extractBearerToken("")).toBeNull();
    expect(extractBearerToken("Bearer")).toBeNull();
    expect(extractBearerToken("Bearer   ")).toBeNull();
    expect(extractBearerToken("Basic abc")).toBeNull();
    expect(extractBearerToken("Bearer part1 part2")).toBeNull();
    expect(extractBearerToken("token-only")).toBeNull();
  });
});

describe("GET /api/me auth and family context resolution", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([undefined, "", "Basic dXNlcjpwYXNz", "Bearer ", "Bearer two parts"])(
    "returns 401 for missing or malformed Authorization header (%s)",
    async (authHeader) => {
      const createUserClient = vi.fn();
      const app = createHealthApp({ createUserClient });
      const headers: Record<string, string> = {};
      if (authHeader !== undefined) {
        headers.Authorization = authHeader;
      }

      const response = await app.request("/api/me", { headers });

      expect(response.status).toBe(401);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(createUserClient).not.toHaveBeenCalled();
    },
  );

  it("returns 500 when Supabase publishable config is missing", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = createHealthApp({
      createUserClient: () => {
        throw new SupabaseConfigError("Missing SUPABASE_PUBLISHABLE_KEY");
      },
    });

    const response = await app.request("/api/me", {
      headers: { Authorization: "Bearer valid-shape-token" },
    });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "AUTH_CONFIG_ERROR",
        message: "Authentication service is not configured.",
      },
    });
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it("returns 401 when auth.getUser rejects the token", async () => {
    const fake = makeFakeUserClient({
      user: null,
      authError: { message: "JWT expired" },
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: { Authorization: "Bearer expired-token" },
    });

    expect(response.status).toBe(401);
    expect(fake.getUser).toHaveBeenCalledWith("expired-token");
    expect(fake.from).not.toHaveBeenCalled();
  });

  it("returns 503 when auth.getUser throws a network or service error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = makeFakeUserClient({ authThrows: true });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: { Authorization: "Bearer flaky-token" },
    });

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual({
      error: {
        code: "AUTH_UNAVAILABLE",
        message: "Authentication service is temporarily unavailable.",
      },
    });
    expect(JSON.stringify(body)).not.toContain("flaky-token");
    expect(JSON.stringify(body)).not.toContain("Network failure");
    expect(fake.from).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it.each([
    {
      label: "AuthRetryableFetchError",
      authError: {
        name: "AuthRetryableFetchError",
        message: "upstream timeout",
        status: 0,
      },
    },
    {
      label: "5xx service error",
      authError: {
        name: "AuthApiError",
        message: "internal auth failure",
        status: 503,
      },
    },
    {
      label: "429 rate limit",
      authError: {
        name: "AuthApiError",
        message: "rate limit exceeded",
        status: 429,
      },
    },
  ])("returns 503 when auth.getUser returns $label", async ({ authError }) => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = makeFakeUserClient({ authError });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: { Authorization: "Bearer valid-shape-token" },
    });

    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body).toEqual({
      error: {
        code: "AUTH_UNAVAILABLE",
        message: "Authentication service is temporarily unavailable.",
      },
    });
    expect(JSON.stringify(body)).not.toContain(authError.message);
    expect(JSON.stringify(body)).not.toContain("valid-shape-token");
    expect(fake.from).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it("returns 403 when user email is not confirmed", async () => {
    const fake = makeFakeUserClient({
      user: makeUser({ email_confirmed_at: undefined }),
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: { Authorization: "Bearer unverified-token" },
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "EMAIL_NOT_VERIFIED",
        message: "Email verification is required.",
      },
    });
    expect(fake.from).not.toHaveBeenCalled();
  });

  it("returns 200 with empty memberships, null activeFamily, and empty babies for 0 memberships", async () => {
    const fake = makeFakeUserClient({
      user: makeUser(),
      memberships: { data: [], error: null },
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: { Authorization: "Bearer secret-jwt-value" },
    });

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = await response.json();
    expect(body).toEqual({
      user: {
        id: "user-1",
        email: "parent@example.com",
        emailConfirmed: true,
      },
      memberships: [],
      activeFamily: null,
      babies: [],
    });
    expect(JSON.stringify(body)).not.toContain("secret-jwt-value");
    expect(fake.fromCalls.map((call) => call.table)).toEqual([
      "family_members",
    ]);
    expect(fake.fromCalls[0]?.selectColumns).toBe("family_id, role");
  });

  it("returns 403 when a user with 0 memberships sends X-Family-Id", async () => {
    const fake = makeFakeUserClient({
      user: makeUser(),
      memberships: { data: [], error: null },
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: {
        Authorization: "Bearer valid-token",
        "X-Family-Id": "family-foreign",
      },
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "FAMILY_ACCESS_DENIED",
        message: "You do not have access to the requested family.",
      },
    });
  });

  it.each([
    { label: "0 babies", babies: [] },
    { label: "1 baby", babies: [{ id: "baby-1", name: "Aarav" }] },
    {
      label: "multiple babies",
      babies: [
        { id: "baby-1", name: "Aarav" },
        { id: "baby-2", name: "Meera" },
      ],
    },
  ])(
    "auto-selects single membership and returns $label",
    async ({ babies }) => {
      const fake = makeFakeUserClient({
        user: makeUser(),
        memberships: {
          data: [{ family_id: "fam-1", role: "owner" }],
          error: null,
        },
        families: {
          data: [{ id: "fam-1", name: "Kapoor Family" }],
          error: null,
        },
        babies: {
          data: babies,
          error: null,
        },
      });
      const app = createHealthApp({
        createUserClient: () => fake.client,
      });

      const response = await app.request("/api/me", {
        headers: { Authorization: "Bearer valid-token" },
      });

      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({
        user: {
          id: "user-1",
          email: "parent@example.com",
          emailConfirmed: true,
        },
        memberships: [
          { familyId: "fam-1", familyName: "Kapoor Family", role: "owner" },
        ],
        activeFamily: { id: "fam-1", name: "Kapoor Family", role: "owner" },
        babies,
      });
    },
  );

  it("returns 403 when a single-membership user sends a foreign X-Family-Id", async () => {
    const fake = makeFakeUserClient({
      user: makeUser(),
      memberships: {
        data: [{ family_id: "fam-1", role: "member" }],
        error: null,
      },
      families: {
        data: [{ id: "fam-1", name: "Kapoor Family" }],
        error: null,
      },
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: {
        Authorization: "Bearer valid-token",
        "X-Family-Id": "fam-other",
      },
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "FAMILY_ACCESS_DENIED",
        message: "You do not have access to the requested family.",
      },
    });
  });

  it("returns 200 with all memberships, null activeFamily, and empty babies for multiple memberships without X-Family-Id", async () => {
    const fake = makeFakeUserClient({
      user: makeUser(),
      memberships: {
        data: [
          { family_id: "fam-1", role: "owner" },
          { family_id: "fam-2", role: "member" },
        ],
        error: null,
      },
      families: {
        data: [
          { id: "fam-1", name: "Family One" },
          { id: "fam-2", name: "Family Two" },
        ],
        error: null,
      },
      babies: {
        data: [{ id: "baby-should-not-query", name: "Hidden" }],
        error: null,
      },
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: { Authorization: "Bearer valid-token" },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      user: {
        id: "user-1",
        email: "parent@example.com",
        emailConfirmed: true,
      },
      memberships: [
        { familyId: "fam-1", familyName: "Family One", role: "owner" },
        { familyId: "fam-2", familyName: "Family Two", role: "member" },
      ],
      activeFamily: null,
      babies: [],
    });
    expect(fake.fromCalls.map((call) => call.table)).toEqual([
      "family_members",
      "families",
    ]);
  });

  it("selects matching family when multiple memberships exist and valid X-Family-Id is provided", async () => {
    const fake = makeFakeUserClient({
      user: makeUser(),
      memberships: {
        data: [
          { family_id: "fam-1", role: "owner" },
          { family_id: "fam-2", role: "admin" },
        ],
        error: null,
      },
      families: {
        data: [
          { id: "fam-1", name: "Family One" },
          { id: "fam-2", name: "Family Two" },
        ],
        error: null,
      },
      babies: {
        data: [{ id: "baby-2", name: "Meera" }],
        error: null,
      },
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: {
        Authorization: "Bearer valid-token",
        "X-Family-Id": "fam-2",
      },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      user: {
        id: "user-1",
        email: "parent@example.com",
        emailConfirmed: true,
      },
      memberships: [
        { familyId: "fam-1", familyName: "Family One", role: "owner" },
        { familyId: "fam-2", familyName: "Family Two", role: "admin" },
      ],
      activeFamily: { id: "fam-2", name: "Family Two", role: "admin" },
      babies: [{ id: "baby-2", name: "Meera" }],
    });
    const babiesCall = fake.fromCalls.find((call) => call.table === "babies");
    expect(babiesCall?.filters).toContainEqual({
      op: "eq",
      column: "family_id",
      value: "fam-2",
    });
  });

  it("returns 403 when multiple memberships exist and X-Family-Id is foreign or invalid", async () => {
    const fake = makeFakeUserClient({
      user: makeUser(),
      memberships: {
        data: [
          { family_id: "fam-1", role: "owner" },
          { family_id: "fam-2", role: "member" },
        ],
        error: null,
      },
      families: {
        data: [
          { id: "fam-1", name: "Family One" },
          { id: "fam-2", name: "Family Two" },
        ],
        error: null,
      },
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: {
        Authorization: "Bearer valid-token",
        "X-Family-Id": "fam-999",
      },
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "FAMILY_ACCESS_DENIED",
        message: "You do not have access to the requested family.",
      },
    });
  });

  it("fails closed with 500 when a membership query returns an error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = makeFakeUserClient({
      user: makeUser(),
      memberships: { data: null, error: { message: "permission denied" } },
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: { Authorization: "Bearer valid-token" },
    });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "FAMILY_CONTEXT_ERROR",
        message: "Unable to load family memberships.",
      },
    });
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it("fails closed with 500 when the families query returns an error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = makeFakeUserClient({
      user: makeUser(),
      memberships: {
        data: [{ family_id: "fam-1", role: "owner" }],
        error: null,
      },
      families: {
        data: null,
        error: { message: "permission denied on families" },
      },
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: { Authorization: "Bearer valid-token" },
    });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "FAMILY_CONTEXT_ERROR",
        message: "Unable to load family details.",
      },
    });
    expect(errorSpy).toHaveBeenCalledOnce();
  });

  it("fails closed with 500 when the babies query returns an error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fake = makeFakeUserClient({
      user: makeUser(),
      memberships: {
        data: [{ family_id: "fam-1", role: "owner" }],
        error: null,
      },
      families: {
        data: [{ id: "fam-1", name: "Family One" }],
        error: null,
      },
      babies: {
        data: null,
        error: { message: "database error" },
      },
    });
    const app = createHealthApp({
      createUserClient: () => fake.client,
    });

    const response = await app.request("/api/me", {
      headers: { Authorization: "Bearer valid-token" },
    });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "FAMILY_CONTEXT_ERROR",
        message: "Unable to load babies.",
      },
    });
    expect(errorSpy).toHaveBeenCalledOnce();
  });
});

describe("requireFamilyContext (strict middleware for family-scoped routes)", () => {
  function createStrictApp(fake: ReturnType<typeof makeFakeUserClient>) {
    const app = new Hono<FamilyContextEnv>();
    app.get(
      "/api/protected",
      createAuthMiddleware({ createUserClient: () => fake.client }),
      requireFamilyContext,
      (c) =>
        c.json({
          activeFamily: c.get("activeFamily"),
          memberships: c.get("memberships"),
          babies: c.get("babies"),
        }),
    );
    return app;
  }

  it("returns 403 NO_FAMILY_MEMBERSHIP when user has 0 memberships", async () => {
    const app = createStrictApp(
      makeFakeUserClient({
        user: makeUser(),
        memberships: { data: [], error: null },
      }),
    );

    const response = await app.request("/api/protected", {
      headers: { Authorization: "Bearer valid-token" },
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "NO_FAMILY_MEMBERSHIP",
        message: "User does not belong to any family.",
      },
    });
  });

  it("returns 409 FAMILY_SELECTION_REQUIRED when user has multiple memberships and omits X-Family-Id", async () => {
    const app = createStrictApp(
      makeFakeUserClient({
        user: makeUser(),
        memberships: {
          data: [
            { family_id: "fam-1", role: "owner" },
            { family_id: "fam-2", role: "member" },
          ],
          error: null,
        },
        families: {
          data: [
            { id: "fam-1", name: "Family One" },
            { id: "fam-2", name: "Family Two" },
          ],
          error: null,
        },
      }),
    );

    const response = await app.request("/api/protected", {
      headers: { Authorization: "Bearer valid-token" },
    });

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "FAMILY_SELECTION_REQUIRED",
        message:
          "Multiple family memberships found. Specify a valid X-Family-Id header.",
      },
    });
  });

  it("returns 403 FAMILY_ACCESS_DENIED when user passes a foreign X-Family-Id", async () => {
    const app = createStrictApp(
      makeFakeUserClient({
        user: makeUser(),
        memberships: {
          data: [
            { family_id: "fam-1", role: "owner" },
            { family_id: "fam-2", role: "member" },
          ],
          error: null,
        },
        families: {
          data: [
            { id: "fam-1", name: "Family One" },
            { id: "fam-2", name: "Family Two" },
          ],
          error: null,
        },
      }),
    );

    const response = await app.request("/api/protected", {
      headers: {
        Authorization: "Bearer valid-token",
        "X-Family-Id": "fam-foreign",
      },
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "FAMILY_ACCESS_DENIED",
        message: "You do not have access to the requested family.",
      },
    });
  });

  it("populates activeFamily, memberships, and babies for a valid selected family", async () => {
    const app = createStrictApp(
      makeFakeUserClient({
        user: makeUser(),
        memberships: {
          data: [
            { family_id: "fam-1", role: "owner" },
            { family_id: "fam-2", role: "member" },
          ],
          error: null,
        },
        families: {
          data: [
            { id: "fam-1", name: "Family One" },
            { id: "fam-2", name: "Family Two" },
          ],
          error: null,
        },
        babies: {
          data: [{ id: "baby-1", name: "Aarav" }],
          error: null,
        },
      }),
    );

    const response = await app.request("/api/protected", {
      headers: {
        Authorization: "Bearer valid-token",
        "X-Family-Id": "fam-2",
      },
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      activeFamily: { id: "fam-2", name: "Family Two", role: "member" },
      memberships: [
        { familyId: "fam-1", familyName: "Family One", role: "owner" },
        { familyId: "fam-2", familyName: "Family Two", role: "member" },
      ],
      babies: [{ id: "baby-1", name: "Aarav" }],
    });
  });
});
