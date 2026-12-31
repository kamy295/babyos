const { completeTrackerSleepSession, createTrackerSleepSession } =
  vi.hoisted(() => ({
    completeTrackerSleepSession: vi.fn(),
    createTrackerSleepSession: vi.fn(),
  }));

vi.mock("../repositories/sleepSessions.repository.js", () => ({
  completeTrackerSleepSession,
  createTrackerSleepSession,
}));

import type { User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { UserSupabaseClient } from "../lib/supabaseUser";
import { createSleepSessionsRoutes } from "./sleepSessions";

type MockTableResult = { data: unknown; error: { message: string } | null };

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

function makeFakeUserClient(options: {
  user?: User | null;
  memberships?: MockTableResult;
  families?: MockTableResult;
  babies?: MockTableResult;
} = {}) {
  const from = vi.fn((table: string) => {
    const result: MockTableResult =
      table === "family_members"
        ? (options.memberships ?? {
            data: [{ family_id: "fam-1", role: "member" }],
            error: null,
          })
        : table === "families"
          ? (options.families ?? {
              data: [{ id: "fam-1", name: "Family One" }],
              error: null,
            })
          : (options.babies ?? {
              data: [{ id: "baby-1", name: "Aarav" }],
              error: null,
            });

    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      in: vi.fn(() => query),
      then: (
        onFulfilled: (value: MockTableResult) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(result).then(onFulfilled, onRejected),
    };
    return query;
  });

  return {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: options.user ?? makeUser() },
        error: null,
      })),
    },
    from,
  } as unknown as UserSupabaseClient;
}

const defaultClient = makeFakeUserClient();
const defaultContext = {
  familyId: "fam-1",
  babyId: "baby-1",
  userId: "user-1",
};
const app = new Hono().route(
  "/api/sleep-sessions",
  createSleepSessionsRoutes({ createUserClient: () => defaultClient }),
);
const authHeaders = {
  Authorization: "Bearer valid-token",
  "Content-Type": "application/json",
};
const startTime = "2026-11-23T07:30:00.000Z";
const endTime = "2026-11-23T08:30:00.000Z";
const sessionId = "00000000-0000-4000-8000-000000000001";

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-23T09:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("Sleep Tracker auth, family, and baby authorization", () => {
  it("returns 401 when Authorization header is missing", async () => {
    const startResponse = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ startTime, endTime: null }),
    });
    const completeResponse = await app.request(
      `/api/sleep-sessions/${sessionId}/complete`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endTime }),
      },
    );

    expect(startResponse.status).toBe(401);
    expect(completeResponse.status).toBe(401);
    expect(createTrackerSleepSession).not.toHaveBeenCalled();
    expect(completeTrackerSleepSession).not.toHaveBeenCalled();
  });

  it("returns 403 when user email is not confirmed", async () => {
    const unverifiedClient = makeFakeUserClient({
      user: makeUser({ email_confirmed_at: undefined }),
    });
    const scopedApp = new Hono().route(
      "/api/sleep-sessions",
      createSleepSessionsRoutes({ createUserClient: () => unverifiedClient }),
    );

    const response = await scopedApp.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime: null }),
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "EMAIL_NOT_VERIFIED" },
    });
    expect(createTrackerSleepSession).not.toHaveBeenCalled();
  });

  it("returns 403 NO_FAMILY_MEMBERSHIP when user has no memberships", async () => {
    const client = makeFakeUserClient({
      memberships: { data: [], error: null },
    });
    const scopedApp = new Hono().route(
      "/api/sleep-sessions",
      createSleepSessionsRoutes({ createUserClient: () => client }),
    );

    const response = await scopedApp.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime: null }),
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "NO_FAMILY_MEMBERSHIP" },
    });
    expect(createTrackerSleepSession).not.toHaveBeenCalled();
  });

  it("handles ambiguous (409) and foreign (403) family selection", async () => {
    const client = makeFakeUserClient({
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
    const scopedApp = new Hono().route(
      "/api/sleep-sessions",
      createSleepSessionsRoutes({ createUserClient: () => client }),
    );

    const ambiguous = await scopedApp.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime: null }),
    });
    expect(ambiguous.status).toBe(409);
    await expect(ambiguous.json()).resolves.toMatchObject({
      error: { code: "FAMILY_SELECTION_REQUIRED" },
    });

    const foreign = await scopedApp.request("/api/sleep-sessions", {
      method: "POST",
      headers: { ...authHeaders, "X-Family-Id": "fam-other" },
      body: JSON.stringify({ startTime, endTime: null }),
    });
    expect(foreign.status).toBe(403);
    await expect(foreign.json()).resolves.toMatchObject({
      error: { code: "FAMILY_ACCESS_DENIED" },
    });
    expect(createTrackerSleepSession).not.toHaveBeenCalled();
  });

  it("handles 0 babies (403), ambiguous babies (409), and foreign baby (403)", async () => {
    const noBabyClient = makeFakeUserClient({
      babies: { data: [], error: null },
    });
    const noBabyApp = new Hono().route(
      "/api/sleep-sessions",
      createSleepSessionsRoutes({ createUserClient: () => noBabyClient }),
    );
    const noBabyResponse = await noBabyApp.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime: null }),
    });
    expect(noBabyResponse.status).toBe(403);
    await expect(noBabyResponse.json()).resolves.toMatchObject({
      error: { code: "NO_BABY_IN_FAMILY" },
    });

    const multiBabyClient = makeFakeUserClient({
      babies: {
        data: [
          { id: "baby-1", name: "Aarav" },
          { id: "baby-2", name: "Meera" },
        ],
        error: null,
      },
    });
    const multiBabyApp = new Hono().route(
      "/api/sleep-sessions",
      createSleepSessionsRoutes({ createUserClient: () => multiBabyClient }),
    );

    const missingBaby = await multiBabyApp.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime: null }),
    });
    expect(missingBaby.status).toBe(409);
    await expect(missingBaby.json()).resolves.toMatchObject({
      error: { code: "BABY_SELECTION_REQUIRED" },
    });

    const foreignBaby = await multiBabyApp.request("/api/sleep-sessions", {
      method: "POST",
      headers: { ...authHeaders, "X-Baby-Id": "baby-foreign" },
      body: JSON.stringify({ startTime, endTime: null }),
    });
    expect(foreignBaby.status).toBe(403);
    await expect(foreignBaby.json()).resolves.toMatchObject({
      error: { code: "BABY_ACCESS_DENIED" },
    });

    vi.mocked(createTrackerSleepSession).mockResolvedValue({ id: "session-2" });
    const validBaby = await multiBabyApp.request("/api/sleep-sessions", {
      method: "POST",
      headers: { ...authHeaders, "X-Baby-Id": "baby-2" },
      body: JSON.stringify({ startTime, endTime: null }),
    });
    expect(validBaby.status).toBe(201);
    expect(createTrackerSleepSession).toHaveBeenCalledWith(
      { familyId: "fam-1", babyId: "baby-2", userId: "user-1" },
      { startTime: new Date(startTime), endTime: null },
    );
  });
});

describe("POST /api/sleep-sessions", () => {
  it("creates an ongoing tracker session with verified context", async () => {
    vi.mocked(createTrackerSleepSession).mockResolvedValue({ id: "session-1" });

    const response = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime: null }),
    });

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ event: { id: "session-1" } });
    expect(createTrackerSleepSession).toHaveBeenCalledWith(defaultContext, {
      startTime: new Date(startTime),
      endTime: null,
    });
  });

  it("creates a completed past session and lets the backend calculate duration", async () => {
    vi.mocked(createTrackerSleepSession).mockResolvedValue({ id: "session-2" });

    const response = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime }),
    });

    expect(response.status).toBe(201);
    expect(createTrackerSleepSession).toHaveBeenCalledWith(defaultContext, {
      startTime: new Date(startTime),
      endTime: new Date(endTime),
    });
  });

  it("rejects invalid timestamps and end times not after start", async () => {
    const invalidDate = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime: "not-a-date", endTime: null }),
    });
    const invalidInterval = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime: startTime }),
    });

    expect(invalidDate.status).toBe(400);
    expect(invalidInterval.status).toBe(400);
    expect(createTrackerSleepSession).not.toHaveBeenCalled();
  });

  it("rejects future starts and completed-session ends beyond two minutes of clock skew", async () => {
    const futureStart = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        startTime: "2026-11-23T09:02:01.000Z",
        endTime: null,
      }),
    });
    const futureEnd = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        startTime: "2026-11-23T08:00:00.000Z",
        endTime: "2026-11-23T09:02:01.000Z",
      }),
    });

    expect(futureStart.status).toBe(400);
    expect(futureEnd.status).toBe(400);
    expect(createTrackerSleepSession).not.toHaveBeenCalled();
  });

  it("allows timestamps within the documented two-minute clock-skew tolerance", async () => {
    vi.mocked(createTrackerSleepSession).mockResolvedValue({ id: "session-3" });

    const response = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        startTime: "2026-11-23T09:02:00.000Z",
        endTime: null,
      }),
    });

    expect(response.status).toBe(201);
  });

  it.each([
    { is_tracker_session: false },
    { family_id: "fam-forged" },
    { baby_id: "baby-forged" },
    { created_by: "user-forged" },
  ])("rejects client-supplied privileged field %o", async (extraField) => {
    const response = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        startTime,
        endTime: null,
        ...extraField,
      }),
    });

    expect(response.status).toBe(400);
    expect(createTrackerSleepSession).not.toHaveBeenCalled();
  });

  it("returns 409 for a concurrent active-session conflict", async () => {
    vi.mocked(createTrackerSleepSession).mockRejectedValue(
      Object.assign(
        new Error('duplicate key violates "idx_one_active_sleep_per_baby"'),
        { code: "23505" },
      ),
    );

    const response = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime: null }),
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "An active sleep session already exists.",
    });
  });

  it("recognizes the pre-swap tracker index name during staged migration", async () => {
    vi.mocked(createTrackerSleepSession).mockRejectedValue(
      Object.assign(
        new Error(
          'duplicate key violates "idx_one_active_tracker_sleep_per_baby"',
        ),
        { code: "23505" },
      ),
    );

    const response = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime: null }),
    });

    expect(response.status).toBe(409);
  });

  it("logs sanitized diagnostics for database failures", async () => {
    vi.mocked(createTrackerSleepSession).mockRejectedValue(
      Object.assign(new Error("Sensitive database value 123"), {
        code: "08006",
      }),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await app.request("/api/sleep-sessions", {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({ startTime, endTime: null }),
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "Unable to create sleep session.",
    });
    expect(log).toHaveBeenCalledWith(
      "Sleep tracker database operation failed.",
      { operation: "create", errorClass: "Error", databaseCode: "08006" },
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      "Sensitive database value 123",
    );
  });
});

describe("PATCH /api/sleep-sessions/:id/complete", () => {
  it("completes the specified active tracker session with verified context", async () => {
    vi.mocked(completeTrackerSleepSession).mockResolvedValue({
      status: "completed",
    });

    const response = await app.request(
      `/api/sleep-sessions/${sessionId}/complete`,
      {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ endTime }),
      },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      message: "Sleep session completed successfully.",
    });
    expect(completeTrackerSleepSession).toHaveBeenCalledWith(
      defaultContext,
      sessionId,
      new Date(endTime),
    );
  });

  it("returns 404 when the active tracker session is missing or belongs to another family/baby", async () => {
    vi.mocked(completeTrackerSleepSession).mockResolvedValue({
      status: "not-found",
    });

    const response = await app.request(
      `/api/sleep-sessions/${sessionId}/complete`,
      {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ endTime }),
      },
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "Active tracker sleep session not found.",
    });
  });

  it("rejects an invalid completion timestamp", async () => {
    const response = await app.request(
      `/api/sleep-sessions/${sessionId}/complete`,
      {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ endTime: "not-a-date" }),
      },
    );

    expect(response.status).toBe(400);
    expect(completeTrackerSleepSession).not.toHaveBeenCalled();
  });

  it("rejects future completion requests beyond the clock-skew tolerance", async () => {
    const response = await app.request(
      `/api/sleep-sessions/${sessionId}/complete`,
      {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ endTime: "2026-11-23T09:02:01.000Z" }),
      },
    );

    expect(response.status).toBe(400);
    expect(completeTrackerSleepSession).not.toHaveBeenCalled();
  });

  it("allows completion exactly at the two-minute future tolerance boundary", async () => {
    vi.mocked(completeTrackerSleepSession).mockResolvedValue({
      status: "completed",
    });

    const response = await app.request(
      `/api/sleep-sessions/${sessionId}/complete`,
      {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ endTime: "2026-11-23T09:02:00.000Z" }),
      },
    );

    expect(response.status).toBe(200);
    expect(completeTrackerSleepSession).toHaveBeenCalledWith(
      defaultContext,
      sessionId,
      new Date("2026-11-23T09:02:00.000Z"),
    );
  });

  it("reports a conflict if another request completed the session first", async () => {
    vi.mocked(completeTrackerSleepSession).mockResolvedValue({
      status: "conflict",
    });

    const response = await app.request(
      `/api/sleep-sessions/${sessionId}/complete`,
      {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ endTime }),
      },
    );

    expect(response.status).toBe(409);
  });

  it("logs sanitized diagnostics for completion database failures", async () => {
    vi.mocked(completeTrackerSleepSession).mockRejectedValue(
      Object.assign(new Error("Sensitive row details"), { code: "XX999" }),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const response = await app.request(
      `/api/sleep-sessions/${sessionId}/complete`,
      {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({ endTime }),
      },
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({
      error: "Unable to complete sleep session.",
    });
    expect(log).toHaveBeenCalledWith(
      "Sleep tracker database operation failed.",
      { operation: "complete", errorClass: "Error" },
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain(
      "Sensitive row details",
    );
    expect(JSON.stringify(log.mock.calls)).not.toContain("XX999");
  });
});
