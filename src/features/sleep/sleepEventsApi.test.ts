import { describe, expect, it, vi } from "vitest";
import { createSleepEventsLoader } from "./sleepEventsApi";

describe("Sleep events loader", () => {
  it("loads Sleep events from the existing API endpoint", async () => {
    const events = [{ id: "sleep-1" }];
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ events }),
    );
    const loadSleepEvents = createSleepEventsLoader(fetcher);

    await expect(loadSleepEvents()).resolves.toEqual({ status: "success", events });
    expect(fetcher).toHaveBeenCalledWith("/api/events?category=Sleep", {
      signal: undefined,
    });
  });

  it("reports initial request failures and can succeed on retry", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ events: [{ id: "sleep-1" }] }));
    const loadSleepEvents = createSleepEventsLoader(fetcher);

    await expect(loadSleepEvents()).rejects.toThrow("Unable to load sleep events.");
    await expect(loadSleepEvents()).resolves.toEqual({
      status: "success",
      events: [{ id: "sleep-1" }],
    });
  });

  it("continues to report an error when a retry also fails", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 500 }));
    const loadSleepEvents = createSleepEventsLoader(fetcher);

    await expect(loadSleepEvents()).rejects.toThrow("Unable to load sleep events.");
    await expect(loadSleepEvents()).rejects.toThrow("Unable to load sleep events.");
  });

  it("ignores an aborted request", async () => {
    let resolveResponse!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>(
      () => new Promise((resolve) => (resolveResponse = resolve)),
    );
    const loadSleepEvents = createSleepEventsLoader(fetcher);
    const controller = new AbortController();
    const request = loadSleepEvents(controller.signal);

    controller.abort();
    resolveResponse(Response.json({ events: [{ id: "stale" }] }));

    await expect(request).resolves.toEqual({ status: "stale" });
  });

  it("ignores an earlier response after a newer request starts", async () => {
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
    const loadSleepEvents = createSleepEventsLoader(fetcher);
    const first = loadSleepEvents();
    const second = loadSleepEvents();

    resolveSecond(Response.json({ events: [{ id: "current" }] }));
    await expect(second).resolves.toEqual({
      status: "success",
      events: [{ id: "current" }],
    });

    resolveFirst(Response.json({ events: [{ id: "stale" }] }));
    await expect(first).resolves.toEqual({ status: "stale" });
  });
});
