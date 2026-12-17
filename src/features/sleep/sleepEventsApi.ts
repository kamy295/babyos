export function createSleepEventsLoader<T>(fetcher: typeof fetch = fetch) {
  let latestRequestId = 0;

  return async function loadSleepEvents(
    signal?: AbortSignal,
  ): Promise<{ status: "success"; events: T[] } | { status: "stale" }> {
    const requestId = ++latestRequestId;

    try {
      const response = await fetcher("/api/events?category=Sleep", { signal });
      if (!response.ok) throw new Error("Unable to load sleep events.");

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
