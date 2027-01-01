import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UserSupabaseClient } from "../lib/supabaseUser";
import type { AuthenticatedBabyContext } from "../middleware/babyContext";
import {
  createBabyEvent,
  deleteBabyEvent,
  getBabyEvents,
  searchBabyEvents,
  updateBabyEvent,
} from "./events.repository";

function createMockSupabase() {
  const state = {
    result: { data: [] as unknown, error: null as unknown },
  };

  const queryBuilder = {
    select: vi.fn(),
    delete: vi.fn(),
    update: vi.fn(),
    insert: vi.fn(),
    eq: vi.fn(),
    gte: vi.fn(),
    lte: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    maybeSingle: vi.fn(),
    single: vi.fn(),
    then: (
      resolve: (value: unknown) => unknown,
      reject: (reason: unknown) => unknown,
    ) => Promise.resolve(state.result).then(resolve, reject),
  };

  const from = vi.fn(() => queryBuilder);
  const rpc = vi.fn();

  queryBuilder.select.mockReturnValue(queryBuilder);
  queryBuilder.delete.mockReturnValue(queryBuilder);
  queryBuilder.update.mockReturnValue(queryBuilder);
  queryBuilder.insert.mockReturnValue(queryBuilder);
  queryBuilder.eq.mockReturnValue(queryBuilder);
  queryBuilder.gte.mockReturnValue(queryBuilder);
  queryBuilder.lte.mockReturnValue(queryBuilder);
  queryBuilder.order.mockReturnValue(queryBuilder);
  queryBuilder.limit.mockReturnValue(queryBuilder);
  queryBuilder.maybeSingle.mockReturnValue(queryBuilder);
  queryBuilder.single.mockReturnValue(queryBuilder);

  return {
    supabase: { from, rpc } as unknown as UserSupabaseClient,
    from,
    rpc,
    queryBuilder,
    setResult: (result: { data: unknown; error: unknown }) => {
      state.result = result;
    },
  };
}

function makeContext(
  supabase: UserSupabaseClient,
  overrides: Partial<AuthenticatedBabyContext> = {},
): AuthenticatedBabyContext {
  return {
    supabase,
    familyId: "family-a",
    babyId: "baby-a1",
    userId: "user-1",
    ...overrides,
  };
}

const eventInput = {
  content: "Baby slept from 1 PM to 3 PM",
  category: "Sleep" as const,
  eventDate: "2026-11-23",
  startTime: "13:00",
  endTime: "15:00",
  quantity: null,
  unit: null,
  durationMinutes: 120,
  mediaUrl: null,
};

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("getBabyEvents", () => {
  it("fetches events scoped to the authenticated family and baby", async () => {
    const mock = createMockSupabase();
    const events = [{ id: "event-1", content: "Baby slept" }];
    mock.setResult({ data: events, error: null });

    await expect(getBabyEvents(makeContext(mock.supabase))).resolves.toEqual(
      events,
    );

    expect(mock.from).toHaveBeenCalledWith("baby_events");
    expect(mock.queryBuilder.select).toHaveBeenCalledOnce();
    expect(mock.queryBuilder.select.mock.calls[0]?.[0]).toContain("end_date");
    expect(mock.queryBuilder.select.mock.calls[0]?.[0]).toContain("media_url");
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      1,
      "family_id",
      "family-a",
    );
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      2,
      "baby_id",
      "baby-a1",
    );
    expect(mock.queryBuilder.order).toHaveBeenCalledWith("created_at", {
      ascending: false,
    });
  });

  it("isolates event queries across families", async () => {
    const mockA = createMockSupabase();
    const mockB = createMockSupabase();
    mockA.setResult({ data: [], error: null });
    mockB.setResult({ data: [], error: null });

    await getBabyEvents(
      makeContext(mockA.supabase, { familyId: "family-a", babyId: "baby-a1" }),
    );
    await getBabyEvents(
      makeContext(mockB.supabase, { familyId: "family-b", babyId: "baby-b1" }),
    );

    expect(mockA.queryBuilder.eq).toHaveBeenNthCalledWith(
      1,
      "family_id",
      "family-a",
    );
    expect(mockB.queryBuilder.eq).toHaveBeenNthCalledWith(
      1,
      "family_id",
      "family-b",
    );
  });

  it("applies category filtering before the unpaginated fetch", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: [{ id: "sleep-event" }], error: null });

    await expect(
      getBabyEvents(makeContext(mock.supabase), "Sleep"),
    ).resolves.toEqual([{ id: "sleep-event" }]);

    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      3,
      "category",
      "Sleep",
    );
  });

  it("throws when authenticated context is incomplete", async () => {
    const mock = createMockSupabase();

    await expect(
      getBabyEvents(makeContext(mock.supabase, { familyId: "" })),
    ).rejects.toThrow(
      "Authenticated family, baby, and user context is required.",
    );

    expect(mock.from).not.toHaveBeenCalled();
  });

  it("throws when Supabase returns an error", async () => {
    const mock = createMockSupabase();
    const error = new Error("Database unavailable");
    mock.setResult({ data: null, error });

    await expect(getBabyEvents(makeContext(mock.supabase))).rejects.toBe(error);
  });
});

describe("deleteBabyEvent", () => {
  it("deletes only non-tracker events scoped to the authenticated family and baby", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: [{ id: "event-1" }], error: null });

    await expect(
      deleteBabyEvent(makeContext(mock.supabase), "event-1"),
    ).resolves.toBe(true);

    expect(mock.from).toHaveBeenCalledWith("baby_events");
    expect(mock.queryBuilder.delete).toHaveBeenCalledOnce();
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(1, "id", "event-1");
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      2,
      "family_id",
      "family-a",
    );
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      3,
      "baby_id",
      "baby-a1",
    );
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      4,
      "is_tracker_session",
      false,
    );
  });

  it("returns false when no event was deleted (missing, other family, or tracker row)", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: [], error: null });

    await expect(
      deleteBabyEvent(makeContext(mock.supabase), "missing-event"),
    ).resolves.toBe(false);
  });

  it("throws when Supabase returns an error", async () => {
    const mock = createMockSupabase();
    const error = new Error("Delete failed");
    mock.setResult({ data: null, error });

    await expect(
      deleteBabyEvent(makeContext(mock.supabase), "event-1"),
    ).rejects.toBe(error);
  });
});

describe("updateBabyEvent", () => {
  it("updates only non-tracker events scoped to the authenticated family and baby", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: { id: "event-1" }, error: null });

    await expect(
      updateBabyEvent(makeContext(mock.supabase), "event-1", eventInput),
    ).resolves.toBe(true);

    expect(mock.queryBuilder.update).toHaveBeenCalledWith({
      content: eventInput.content,
      category: eventInput.category,
      event_date: eventInput.eventDate,
      start_time: eventInput.startTime,
      end_time: eventInput.endTime,
      quantity: eventInput.quantity,
      unit: eventInput.unit,
      duration_minutes: eventInput.durationMinutes,
      media_url: null,
    });

    expect(mock.queryBuilder.eq).toHaveBeenCalledTimes(4);
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(1, "id", "event-1");
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      2,
      "family_id",
      "family-a",
    );
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      3,
      "baby_id",
      "baby-a1",
    );
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      4,
      "is_tracker_session",
      false,
    );
    expect(mock.queryBuilder.maybeSingle).toHaveBeenCalledOnce();
  });

  it("returns false when the event does not exist", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: null, error: null });

    await expect(
      updateBabyEvent(makeContext(mock.supabase), "missing-event", eventInput),
    ).resolves.toBe(false);
  });

  it("throws when Supabase returns an error", async () => {
    const mock = createMockSupabase();
    const error = new Error("Update failed");
    mock.setResult({ data: null, error });

    await expect(
      updateBabyEvent(makeContext(mock.supabase), "event-1", eventInput),
    ).rejects.toBe(error);
  });

  it("preserves the existing media URL when an update omits the field", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: { id: "event-1" }, error: null });

    await updateBabyEvent(makeContext(mock.supabase), "event-1", {
      ...eventInput,
      mediaUrl: undefined,
    });

    expect(mock.queryBuilder.update.mock.calls[0]?.[0]).not.toHaveProperty(
      "media_url",
    );
  });
});

describe("createBabyEvent", () => {
  it("creates an event with created_by and omits source_note_id", async () => {
    const mock = createMockSupabase();
    const createdEvent = { id: "event-1", ...eventInput };
    mock.setResult({ data: createdEvent, error: null });

    await expect(
      createBabyEvent(makeContext(mock.supabase), eventInput),
    ).resolves.toEqual(createdEvent);

    expect(mock.from).toHaveBeenCalledWith("baby_events");
    const insertedRow = mock.queryBuilder.insert.mock.calls[0]?.[0];
    expect(insertedRow).toEqual({
      family_id: "family-a",
      baby_id: "baby-a1",
      created_by: "user-1",
      content: eventInput.content,
      category: eventInput.category,
      event_date: eventInput.eventDate,
      start_time: eventInput.startTime,
      end_time: eventInput.endTime,
      quantity: eventInput.quantity,
      unit: eventInput.unit,
      duration_minutes: eventInput.durationMinutes,
      media_url: null,
    });
    expect(insertedRow).not.toHaveProperty("source_note_id");
    expect(mock.queryBuilder.select.mock.calls[0]?.[0]).toContain("end_date");
    expect(mock.queryBuilder.single).toHaveBeenCalledOnce();
  });

  it("throws when authenticated context is incomplete", async () => {
    const mock = createMockSupabase();

    await expect(
      createBabyEvent(makeContext(mock.supabase, { userId: "" }), eventInput),
    ).rejects.toThrow(
      "Authenticated family, baby, and user context is required.",
    );

    expect(mock.from).not.toHaveBeenCalled();
  });

  it("throws when Supabase returns an error", async () => {
    const mock = createMockSupabase();
    const error = new Error("Insert failed");
    mock.setResult({ data: null, error });

    await expect(
      createBabyEvent(makeContext(mock.supabase), eventInput),
    ).rejects.toBe(error);
  });

  it.each([null, "", undefined])(
    "defaults a missing event date (%s) to today's Kolkata date",
    async (eventDate) => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-01-01T18:30:00.000Z"));
      const mock = createMockSupabase();
      mock.setResult({ data: { id: "event-1" }, error: null });

      await createBabyEvent(makeContext(mock.supabase), {
        ...eventInput,
        eventDate,
      });

      expect(mock.queryBuilder.insert.mock.calls[0]?.[0]).toMatchObject({
        event_date: "2026-01-02",
      });
    },
  );
});

describe("searchBabyEvents", () => {
  it("scopes by family and baby, applies filters, sorts event_date DESC NULLS LAST then created_at DESC, and omits internal fields", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: [], error: null });

    await searchBabyEvents(makeContext(mock.supabase), {
      category: "Sleep",
      startDate: "2026-11-01",
      endDate: "2026-11-30",
      limit: 12,
    });

    const selected = String(mock.queryBuilder.select.mock.calls[0]?.[0]);
    expect(selected).not.toContain("media_url");
    expect(selected).not.toContain("source_note_id");
    expect(selected).not.toMatch(/\bid\b/);
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(1, "family_id", "family-a");
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(2, "baby_id", "baby-a1");
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(3, "category", "Sleep");
    expect(mock.queryBuilder.gte).toHaveBeenCalledWith("event_date", "2026-11-01");
    expect(mock.queryBuilder.lte).toHaveBeenCalledWith("event_date", "2026-11-30");
    expect(mock.queryBuilder.order).toHaveBeenNthCalledWith(1, "event_date", {
      ascending: false,
      nullsFirst: false,
    });
    expect(mock.queryBuilder.order).toHaveBeenNthCalledWith(2, "created_at", {
      ascending: false,
    });
    expect(mock.queryBuilder.limit).toHaveBeenCalledWith(12);
  });

  it("defaults limit to 20 and clamps above 50", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: [], error: null });

    await searchBabyEvents(makeContext(mock.supabase));
    expect(mock.queryBuilder.limit).toHaveBeenLastCalledWith(20);

    await searchBabyEvents(makeContext(mock.supabase), { limit: 200 });
    expect(mock.queryBuilder.limit).toHaveBeenLastCalledWith(50);
  });
});
