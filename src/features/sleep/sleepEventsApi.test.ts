import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedApiContext } from "../../lib/authenticatedApi";
import { createSleepEventsLoader } from "./sleepEventsApi";

const auth: AuthenticatedApiContext = {
  getAccessToken: () => "jwt-token",
  familyId: "fam-1",
  babyId: "baby-1",
};

describe("Sleep events loader", () => {
  it("loads Sleep events with auth, family, and baby headers", async () => {
    const events = [{ id: "sleep-1" }];
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({ events }),
    );
    const loadSleepEvents = createSleepEventsLoader(fetcher);

    await expect(loadSleepEvents(auth)).resolves.toEqual({
      status: "success",
      events,
    });
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe("/api/events?category=Sleep");
    expect(init?.method).toBe("GET");
    expect(init?.signal).toBeUndefined();
    const headers = new Headers(init?.headers);
    expect(headers.get("Authorization")).toBe("Bearer jwt-token");
    expect(headers.get("X-Family-Id")).toBe("fam-1");
    expect(headers.get("X-Baby-Id")).toBe("baby-1");
  });

  it("reports initial request failures and can succeed on retry", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ events: [{ id: "sleep-1" }] }));
    const loadSleepEvents = createSleepEventsLoader(fetcher);

    await expect(loadSleepEvents(auth)).rejects.toThrow(
      "Unable to load sleep events.",
    );
    await expect(loadSleepEvents(auth)).resolves.toEqual({
      status: "success",
      events: [{ id: "sleep-1" }],
    });
  });

  it("normalizes structured 403 error responses", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "FAMILY_ACCESS_DENIED",
            message: "You do not have access to the requested family.",
          },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );
    const loadSleepEvents = createSleepEventsLoader(fetcher);

    await expect(loadSleepEvents(auth)).rejects.toMatchObject({
      status: 403,
      code: "FAMILY_ACCESS_DENIED",
      message: "You do not have access to the requested family.",
    });
  });

  it("continues to report an error when a retry also fails", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 500 }));
    const loadSleepEvents = createSleepEventsLoader(fetcher);

    await expect(loadSleepEvents(auth)).rejects.toThrow(
      "Unable to load sleep events.",
    );
    await expect(loadSleepEvents(auth)).rejects.toThrow(
      "Unable to load sleep events.",
    );
  });

  it("ignores an aborted request", async () => {
    let resolveResponse!: (response: Response) => void;
    const fetcher = vi.fn<typeof fetch>(
      () => new Promise((resolve) => (resolveResponse = resolve)),
    );
    const loadSleepEvents = createSleepEventsLoader(fetcher);
    const controller = new AbortController();
    const request = loadSleepEvents(auth, controller.signal);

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
    const first = loadSleepEvents(auth);
    const second = loadSleepEvents(auth);

    resolveSecond(Response.json({ events: [{ id: "current" }] }));
    await expect(second).resolves.toEqual({
      status: "success",
      events: [{ id: "current" }],
    });

    resolveFirst(Response.json({ events: [{ id: "stale" }] }));
    await expect(first).resolves.toEqual({ status: "stale" });
  });
});
