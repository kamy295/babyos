import { describe, expect, it, vi } from "vitest";
import {
  deleteEventRequest,
  updateEventRequest,
} from "./eventMutationApi";

const errorResponses = [
  {
    name: "JSON error",
    body: JSON.stringify({ error: "Event is locked." }),
    contentType: "application/json",
    expected: "Event is locked.",
  },
  {
    name: "plain-text error",
    body: "Event service is unavailable.",
    contentType: "text/plain",
    expected: "Event service is unavailable.",
  },
  {
    name: "HTML error",
    body: "<!doctype html><html><body>Gateway error</body></html>",
    contentType: "text/html",
    expected: "FALLBACK",
  },
  {
    name: "empty error",
    body: "",
    contentType: "text/plain",
    expected: "FALLBACK",
  },
  {
    name: "malformed JSON error",
    body: "{invalid json",
    contentType: "application/json",
    expected: "FALLBACK",
  },
];

const mutations = [
  {
    name: "update",
    request: (fetcher: typeof fetch) =>
      updateEventRequest("event-1", { content: "Updated event" }, fetcher),
    fallback: "Unable to update event.",
    expectedRequest: [
      "/api/events/event-1",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Updated event" }),
      },
    ],
  },
  {
    name: "delete",
    request: (fetcher: typeof fetch) =>
      deleteEventRequest("event-1", fetcher),
    fallback: "Unable to delete event.",
    expectedRequest: ["/api/events/event-1", { method: "DELETE" }],
  },
];

describe.each(mutations)("$name event request", ({
  request,
  fallback,
  expectedRequest,
}) => {
  it.each(errorResponses)("handles a $name safely", async (errorResponse) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(errorResponse.body, {
        status: 502,
        headers: { "Content-Type": errorResponse.contentType },
      }),
    );

    await expect(request(fetcher)).rejects.toThrow(
      errorResponse.expected === "FALLBACK"
        ? fallback
        : errorResponse.expected,
    );
    expect(fetcher).toHaveBeenCalledWith(...expectedRequest);
  });

  it("keeps successful response handling", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ message: "Event saved." }));

    await expect(request(fetcher)).resolves.toBeUndefined();
    expect(fetcher).toHaveBeenCalledWith(...expectedRequest);
  });
});
