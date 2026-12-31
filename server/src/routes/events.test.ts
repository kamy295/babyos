const {
  createBabyEvent,
  deleteBabyEvent,
  getBabyEvents,
  updateBabyEvent,
} = vi.hoisted(() => ({
  createBabyEvent: vi.fn(),
  deleteBabyEvent: vi.fn(),
  getBabyEvents: vi.fn(),
  updateBabyEvent: vi.fn(),
}));

vi.mock("../repositories/events.repository.js", () => ({
  createBabyEvent,
  deleteBabyEvent,
  getBabyEvents,
  updateBabyEvent,
}));

import type { User } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Hono } from "hono";
import type { UserSupabaseClient } from "../lib/supabaseUser";
import { createEventsRoutes } from "./events";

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
            data: [{ family_id: "fam-1", role: "owner" }],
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
  supabase: defaultClient,
  familyId: "fam-1",
  babyId: "baby-1",
  userId: "user-1",
};
const app = new Hono().route(
  "/api/events",
  createEventsRoutes({ createUserClient: () => defaultClient }),
);

const authHeaders = {
  Authorization: "Bearer valid-token",
};

const eventInput = {
  content: "Baby slept for one hour",
  category: "Sleep",
  eventDate: "2026-11-23",
  startTime: "13:00:00",
  endTime: null,
  quantity: null,
  unit: null,
  durationMinutes: null,
};

const eventId = "00000000-0000-4000-8000-000000000001";

function requestEventMutation(method: "POST" | "PATCH", input: unknown) {
  return app.request(
    method === "POST" ? "/api/events" : `/api/events/${eventId}`,
    {
      method,
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    },
  );
}

function mockEventMutationSuccess(method: "POST" | "PATCH") {
  if (method === "POST") {
    vi.mocked(createBabyEvent).mockResolvedValue({ id: "event-1" } as never);
  } else {
    vi.mocked(updateBabyEvent).mockResolvedValue(true);
  }
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Events auth, family isolation, and baby selection", () => {
  it("returns 401 when Authorization header is missing", async () => {
    const response = await app.request("/api/events");

    expect(response.status).toBe(401);
    expect(getBabyEvents).not.toHaveBeenCalled();
  });

  it("rejects foreign X-Family-Id with 403", async () => {
    const response = await app.request("/api/events", {
      headers: {
        ...authHeaders,
        "X-Family-Id": "fam-foreign",
      },
    });

    expect(response.status).toBe(403);
    expect(getBabyEvents).not.toHaveBeenCalled();
  });

  it("returns 403 NO_BABY_IN_FAMILY when active family has no babies", async () => {
    const client = makeFakeUserClient({
      babies: { data: [], error: null },
    });
    const scopedApp = new Hono().route(
      "/api/events",
      createEventsRoutes({ createUserClient: () => client }),
    );

    const response = await scopedApp.request("/api/events", {
      headers: authHeaders,
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "NO_BABY_IN_FAMILY" },
    });
    expect(getBabyEvents).not.toHaveBeenCalled();
  });

  it("rejects mismatched X-Baby-Id for a single-baby family with 403", async () => {
    const response = await app.request("/api/events", {
      headers: {
        ...authHeaders,
        "X-Baby-Id": "baby-foreign",
      },
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      error: { code: "BABY_ACCESS_DENIED" },
    });
  });

  it("requires X-Baby-Id for multiple babies (409 missing, 403 foreign, 200 valid)", async () => {
    const client = makeFakeUserClient({
      babies: {
        data: [
          { id: "baby-1", name: "Aarav" },
          { id: "baby-2", name: "Meera" },
        ],
        error: null,
      },
    });
    const scopedApp = new Hono().route(
      "/api/events",
      createEventsRoutes({ createUserClient: () => client }),
    );
    vi.mocked(getBabyEvents).mockResolvedValue([] as never);

    expect(
      (await scopedApp.request("/api/events", { headers: authHeaders })).status,
    ).toBe(409);

    expect(
      (
        await scopedApp.request("/api/events", {
          headers: { ...authHeaders, "X-Baby-Id": "baby-foreign" },
        })
      ).status,
    ).toBe(403);

    const ok = await scopedApp.request("/api/events", {
      headers: { ...authHeaders, "X-Baby-Id": "baby-2" },
    });
    expect(ok.status).toBe(200);
    expect(getBabyEvents).toHaveBeenCalledWith({
      supabase: client,
      familyId: "fam-1",
      babyId: "baby-2",
      userId: "user-1",
    });
  });
});

describe("GET /api/events", () => {
  it("preserves the unpaginated response for existing callers", async () => {
    vi.mocked(getBabyEvents).mockResolvedValue([{ id: "event-old" }] as never);

    const response = await app.request("/api/events", { headers: authHeaders });

    expect(response.status).toBe(200);
    expect(getBabyEvents).toHaveBeenCalledWith(defaultContext);
    expect(await response.json()).toEqual({ events: [{ id: "event-old" }] });
  });

  it("supports an unpaginated category query for existing timeline consumers", async () => {
    vi.mocked(getBabyEvents).mockResolvedValue([{ id: "sleep-event" }] as never);

    const response = await app.request("/api/events?category=Sleep", {
      headers: authHeaders,
    });

    expect(response.status).toBe(200);
    expect(getBabyEvents).toHaveBeenCalledWith(defaultContext, "Sleep");
    expect(await response.json()).toEqual({ events: [{ id: "sleep-event" }] });
  });

  it.each([
    "page=1&pageSize=10",
    "pageSize=10",
    "page=2&pageSize=5&category=Sleep",
    "page=0&pageSize=10",
    "PAGE=1",
    "Page=2&pagesize=10",
    "PAGESIZE=20",
    "PageSize=5",
  ])("returns 501 Not Implemented for paginated query %s", async (query) => {
    const response = await app.request(`/api/events?${query}`, {
      headers: authHeaders,
    });

    expect(response.status).toBe(501);
    await expect(response.json()).resolves.toEqual({
      error: "Paginated events are not yet available.",
    });
    expect(getBabyEvents).not.toHaveBeenCalled();
  });

  it("sanitizes database error logs on failure and keeps client responses generic", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const sensitiveError = Object.assign(
      new Error("Sensitive event DB detail secret-token"),
      { code: "42501", details: "Private row data" },
    );
    vi.mocked(getBabyEvents).mockRejectedValue(sensitiveError);

    const response = await app.request("/api/events", { headers: authHeaders });

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: "Unable to fetch baby events.",
    });
    expect(errorLog).toHaveBeenCalledWith(
      "Baby events database operation failed.",
      { operation: "list", diagnostic: "42501" },
    );
    const serializedLogs = JSON.stringify(errorLog.mock.calls);
    expect(serializedLogs).not.toContain("Sensitive event DB detail");
    expect(serializedLogs).not.toContain("Private row data");
    expect(serializedLogs).not.toContain("secret-token");
    errorLog.mockRestore();
  });
});

describe("POST /api/events", () => {
  it("ignores forged tracker, source_note_id, family, baby, and creator fields", async () => {
    vi.mocked(createBabyEvent).mockResolvedValue({ id: "event-1" } as never);

    const response = await app.request("/api/events", {
      method: "POST",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ...eventInput,
        is_tracker_session: true,
        source_note_id: "forged-note",
        family_id: "fam-forged",
        baby_id: "baby-forged",
        created_by: "user-forged",
      }),
    });

    expect(response.status).toBe(201);
    expect(createBabyEvent).toHaveBeenCalledWith(defaultContext, eventInput);
  });

  it("accepts an omitted event date and normalizes an empty media URL", async () => {
    vi.mocked(createBabyEvent).mockResolvedValue({ id: "event-1" } as never);
    const input = { ...eventInput, eventDate: "", mediaUrl: "  " };
    const response = await app.request("/api/events", {
      method: "POST",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    });

    expect(response.status).toBe(201);
    expect(createBabyEvent).toHaveBeenCalledWith(defaultContext, {
      ...input,
      eventDate: "",
      mediaUrl: null,
    });
  });

  it.each(["javascript:alert(1)", "ftp://example.com/photo", "not a url"])(
    "rejects invalid media URL %s",
    async (mediaUrl) => {
      const response = await app.request("/api/events", {
        method: "POST",
        headers: {
          ...authHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ...eventInput, mediaUrl }),
      });

      expect(response.status).toBe(400);
      expect(createBabyEvent).not.toHaveBeenCalled();
    },
  );
});

describe("DELETE /api/events/:id", () => {
  it("deletes an event using authenticated context", async () => {
    vi.mocked(deleteBabyEvent).mockResolvedValue(true);

    const response = await app.request(`/api/events/${eventId}`, {
      method: "DELETE",
      headers: authHeaders,
    });

    expect(response.status).toBe(200);
    expect(deleteBabyEvent).toHaveBeenCalledWith(defaultContext, eventId);
    await expect(response.json()).resolves.toEqual({
      message: "Event deleted successfully.",
    });
  });

  it("returns 404 when the event is missing, cross-family, or a tracker row", async () => {
    vi.mocked(deleteBabyEvent).mockResolvedValue(false);

    const response = await app.request(`/api/events/${eventId}`, {
      method: "DELETE",
      headers: authHeaders,
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Event not found.",
    });
  });
});

describe.each(["POST", "PATCH"] as const)(
  "%s /api/events event validation",
  (method) => {
    const successfulStatus = method === "POST" ? 201 : 200;
    const mutationRepository =
      method === "POST" ? createBabyEvent : updateBabyEvent;

    it.each(["00:00", "13:45", "23:59:59"])(
      "accepts valid %s time values",
      async (time) => {
        mockEventMutationSuccess(method);
        const response = await requestEventMutation(method, {
          ...eventInput,
          startTime: time,
          endTime: time,
        });

        expect(response.status).toBe(successfulStatus);
      },
    );

    it.each([
      ["startTime", "25:90"],
      ["endTime", "25:90"],
      ["startTime", "24:00"],
      ["endTime", "12:60"],
      ["startTime", "12:30:60"],
      ["endTime", "9:00"],
    ] as const)("rejects invalid %s value %s", async (field, value) => {
      const response = await requestEventMutation(method, {
        ...eventInput,
        [field]: value,
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: "Invalid event data.",
      });
      expect(mutationRepository).not.toHaveBeenCalled();
    });

    it.each([0, 150, 0.5])("accepts non-negative quantity %s", async (quantity) => {
      mockEventMutationSuccess(method);
      const response = await requestEventMutation(method, {
        ...eventInput,
        category: "Feeding",
        quantity,
      });

      expect(response.status).toBe(successfulStatus);
    });

    it("rejects a negative quantity", async () => {
      const response = await requestEventMutation(method, {
        ...eventInput,
        category: "Feeding",
        quantity: -1,
      });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: "Invalid event data.",
      });
      expect(mutationRepository).not.toHaveBeenCalled();
    });

    it("rejects a category outside the existing enum", async () => {
      const response = await requestEventMutation(method, {
        ...eventInput,
        category: "Diaper",
      });

      expect(response.status).toBe(400);
      expect(mutationRepository).not.toHaveBeenCalled();
    });

    it("keeps nullable fields and optional media URL valid", async () => {
      mockEventMutationSuccess(method);
      const input = {
        ...eventInput,
        startTime: null,
        endTime: null,
        quantity: null,
        unit: null,
        durationMinutes: null,
      };
      const response = await requestEventMutation(method, input);

      expect(response.status).toBe(successfulStatus);
    });
  },
);

describe("POST /api/events optional event date", () => {
  it("accepts an omitted eventDate", async () => {
    vi.mocked(createBabyEvent).mockResolvedValue({ id: "event-1" } as never);
    const input = { ...eventInput, eventDate: undefined };

    const response = await requestEventMutation("POST", input);

    expect(response.status).toBe(201);
  });
});
