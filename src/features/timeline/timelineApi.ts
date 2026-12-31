import {
  authenticatedFetch,
  toApiRequestError,
  type AuthenticatedApiContext,
} from "../../lib/authenticatedApi";
import type { TimelineFilter } from "../../types/notes";

export const TIMELINE_PAGE_SIZES = [5, 10, 15, 20, 50] as const;
export type TimelinePageSize = (typeof TIMELINE_PAGE_SIZES)[number];
export const DEFAULT_TIMELINE_PAGE_SIZE: TimelinePageSize = 10;

export type TimelinePagination = {
  page: number;
  pageSize: number;
  totalRecords: number;
  totalPages: number;
};

export type TimelinePageResponse<T> = {
  events: T[];
  pagination: TimelinePagination;
};

export type SortableTimelineEvent = {
  id: string;
  category: string;
  event_date: string | null;
  start_time: string | null;
  created_at: string;
};

export function buildTimelinePageUrl(
  page: number,
  pageSize: TimelinePageSize,
  category: TimelineFilter,
): string {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });
  if (category !== "All") params.set("category", category);
  return `/api/events?${params.toString()}`;
}

function getIstDateString(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function compareDesc(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? 1 : -1;
}

export function sortEventsForTimeline<T extends SortableTimelineEvent>(
  events: T[],
): T[] {
  return [...events].sort((a, b) => {
    const effectiveA = a.event_date || getIstDateString(a.created_at);
    const effectiveB = b.event_date || getIstDateString(b.created_at);
    const dateOrder = compareDesc(effectiveA, effectiveB);
    if (dateOrder !== 0) return dateOrder;

    // start_time DESC NULLS LAST
    if (a.start_time !== b.start_time) {
      if (a.start_time === null) return 1;
      if (b.start_time === null) return -1;
      const timeOrder = compareDesc(a.start_time, b.start_time);
      if (timeOrder !== 0) return timeOrder;
    }

    const createdOrder = compareDesc(a.created_at, b.created_at);
    if (createdOrder !== 0) return createdOrder;

    return compareDesc(a.id, b.id);
  });
}

export function paginateTimelineEventsClientSide<
  T extends SortableTimelineEvent,
>(
  allEvents: T[],
  page: number,
  pageSize: TimelinePageSize,
  category: TimelineFilter,
): TimelinePageResponse<T> & { totalAllEvents: number } {
  const filtered =
    category === "All"
      ? allEvents
      : allEvents.filter((event) => event.category === category);
  const sorted = sortEventsForTimeline(filtered);
  const totalRecords = sorted.length;
  const totalPages = Math.ceil(totalRecords / pageSize);
  const safePage = Math.max(1, page);
  const offset = (safePage - 1) * pageSize;

  return {
    events: sorted.slice(offset, offset + pageSize),
    pagination: {
      page: safePage,
      pageSize,
      totalRecords,
      totalPages,
    },
    totalAllEvents: allEvents.length,
  };
}

export function createUnpaginatedEventsLoader(fetcher: typeof fetch = fetch) {
  let latestRequestId = 0;

  return async function loadAllEvents<T>(
    auth: AuthenticatedApiContext,
    signal?: AbortSignal,
  ): Promise<{ status: "success"; events: T[] } | { status: "stale" }> {
    const requestId = ++latestRequestId;

    try {
      const response = await authenticatedFetch(
        auth,
        "/api/events",
        { method: "GET", signal },
        fetcher,
      );
      if (!response.ok) {
        throw await toApiRequestError(
          response,
          "Unable to load timeline events.",
        );
      }

      const data = (await response.json()) as { events: T[] };
      if (signal?.aborted || requestId !== latestRequestId) {
        return { status: "stale" };
      }

      return { status: "success", events: data.events };
    } catch (error) {
      if (signal?.aborted || requestId !== latestRequestId) {
        return { status: "stale" };
      }
      throw error;
    }
  };
}

export async function getAllEventsCount(
  auth: AuthenticatedApiContext,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<number> {
  const response = await authenticatedFetch(
    auth,
    "/api/events",
    { method: "GET", signal },
    fetcher,
  );
  if (!response.ok) {
    throw await toApiRequestError(response, "Unable to load event count.");
  }

  const data = (await response.json()) as { events: unknown[] };
  return data.events.length;
}

export function createTimelinePageLoader(fetcher: typeof fetch = fetch) {
  let latestRequestId = 0;

  return async function loadTimelinePage<T>(
    auth: AuthenticatedApiContext,
    url: string,
    signal: AbortSignal,
  ): Promise<
    { status: "success"; data: TimelinePageResponse<T> } | { status: "stale" }
  > {
    const requestId = ++latestRequestId;

    try {
      const response = await authenticatedFetch(
        auth,
        url,
        { method: "GET", signal },
        fetcher,
      );
      if (!response.ok) {
        throw await toApiRequestError(
          response,
          "Unable to load timeline events.",
        );
      }

      const data = (await response.json()) as TimelinePageResponse<T>;
      if (signal.aborted || requestId !== latestRequestId) {
        return { status: "stale" };
      }

      return { status: "success", data };
    } catch (error) {
      if (signal.aborted || requestId !== latestRequestId) {
        return { status: "stale" };
      }
      throw error;
    }
  };
}
