import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedApiContext } from "../../lib/authenticatedApi";
import {
  buildTimelinePageUrl,
  createTimelinePageLoader,
  createUnpaginatedEventsLoader,
  DEFAULT_TIMELINE_PAGE_SIZE,
  getAllEventsCount,
  paginateTimelineEventsClientSide,
  sortEventsForTimeline,
  TIMELINE_PAGE_SIZES,
  type SortableTimelineEvent,
} from "./timelineApi";

const auth: AuthenticatedApiContext = {
  getAccessToken: () => "jwt-token",
  familyId: "fam-1",
  babyId: "baby-1",
};

const authHeaders = {
  Authorization: "Bearer jwt-token",
  "X-Family-Id": "fam-1",
  "X-Baby-Id": "baby-1",
};

describe("timeline API helpers", () => {
  it("defaults to ten events and exposes all supported page sizes", () => {
    expect(DEFAULT_TIMELINE_PAGE_SIZE).toBe(10);
    expect(TIMELINE_PAGE_SIZES).toEqual([5, 10, 15, 20, 50]);
  });

  it("builds page URLs with an optional category filter", () => {
    expect(buildTimelinePageUrl(2, 15, "All")).toBe(
      "/api/events?page=2&pageSize=15",
    );
    expect(buildTimelinePageUrl(1, 10, "Sleep")).toBe(
      "/api/events?page=1&pageSize=10&category=Sleep",
    );
  });

  it("loads unpaginated events without page or pageSize parameters", async () => {
    const events = [{ id: "e1", category: "Sleep" }];
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ events }),
    );
    const loadAllEvents = createUnpaginatedEventsLoader(fetcher);

    await expect(loadAllEvents(auth)).resolves.toEqual({
      status: "success",
      events,
    });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[0]).toBe("/api/events");
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("GET");
    expect(fetcher.mock.calls[0]?.[1]?.signal).toBeUndefined();
    const headers = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
    expect(headers.get("Authorization")).toBe(authHeaders.Authorization);
    expect(headers.get("X-Family-Id")).toBe(authHeaders["X-Family-Id"]);
    expect(headers.get("X-Baby-Id")).toBe(authHeaders["X-Baby-Id"]);
  });

  it("sorts and paginates events client-side matching the backend RPC ordering", () => {
    const sampleEvents: SortableTimelineEvent[] = [
      {
        id: "a",
        category: "Sleep",
        event_date: "2026-11-23",
        start_time: "09:00:00",
        created_at: "2026-11-23T04:00:00.000Z",
      },
      {
        id: "b",
        category: "Sleep",
        event_date: "2026-11-23",
        start_time: null,
        created_at: "2026-11-23T05:00:00.000Z",
      },
      {
        id: "c",
        category: "Feeding",
        event_date: "2026-11-23",
        start_time: "14:00:00",
        created_at: "2026-11-23T09:00:00.000Z",
      },
      {
        id: "d",
        category: "Sleep",
        event_date: null,
        // IST calendar date is 2026-11-24
        start_time: null,
        created_at: "2026-11-23T19:00:00.000Z",
      },
    ];

    expect(sortEventsForTimeline(sampleEvents).map((e) => e.id)).toEqual([
      "d",
      "c",
      "a",
      "b",
    ]);

    const filtered = paginateTimelineEventsClientSide(
      sampleEvents,
      1,
      5,
      "Sleep",
    );
    expect(filtered.events.map((e) => e.id)).toEqual(["d", "a", "b"]);
    expect(filtered.pagination).toEqual({
      page: 1,
      pageSize: 5,
      totalRecords: 3,
      totalPages: 1,
    });
    expect(filtered.totalAllEvents).toBe(4);
  });

  it("gets the all-events count from unpaginated authenticated GET /api/events", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        events: Array.from({ length: 12 }, (_, index) => ({ id: index })),
      }),
    );

    await expect(getAllEventsCount(auth, fetcher)).resolves.toBe(12);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[0]).toBe("/api/events");
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("GET");
    expect(fetcher.mock.calls[0]?.[1]?.signal).toBeUndefined();
    const headers = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
    expect(headers.get("Authorization")).toBe(authHeaders.Authorization);
    expect(headers.get("X-Family-Id")).toBe(authHeaders["X-Family-Id"]);
    expect(headers.get("X-Baby-Id")).toBe(authHeaders["X-Baby-Id"]);
  });

  it("does not let a slower earlier page response overwrite the latest request", async () => {
    let resolveFirst!: (response: Response) => void;
    let resolveSecond!: (response: Response) => void;
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementationOnce(
        () => new Promise((resolve) => (resolveFirst = resolve)),
      )
      .mockImplementationOnce(
        () => new Promise((resolve) => (resolveSecond = resolve)),
      );
    const loadPage = createTimelinePageLoader(fetcher);
    const first = loadPage<{ id: string }>(
      auth,
      "/api/events?page=1",
      new AbortController().signal,
    );
    const second = loadPage<{ id: string }>(
      auth,
      "/api/events?page=2",
      new AbortController().signal,
    );

    resolveSecond(
      Response.json({ events: [{ id: "newer" }], pagination: { page: 2 } }),
    );
    await expect(second).resolves.toMatchObject({
      status: "success",
      data: { events: [{ id: "newer" }] },
    });

    resolveFirst(
      Response.json({ events: [{ id: "stale" }], pagination: { page: 1 } }),
    );
    await expect(first).resolves.toEqual({ status: "stale" });
  });
});
