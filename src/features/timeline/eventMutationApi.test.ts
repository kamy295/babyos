import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedApiContext } from "../../lib/authenticatedApi";
import { deleteEventRequest, updateEventRequest } from "./eventMutationApi";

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

const errorResponses = [
  {
    name: "structured middleware JSON error",
    body: JSON.stringify({
      error: {
        code: "FAMILY_ACCESS_DENIED",
        message: "You do not have access to the requested family.",
      },
    }),
    contentType: "application/json",
    expected: "You do not have access to the requested family.",
  },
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
      updateEventRequest("event-1", { content: "Updated event" }, auth, fetcher),
    fallback: "Unable to update event.",
    expectedUrl: "/api/events/event-1",
    expectedMethod: "PATCH",
    expectedHeaders: { "Content-Type": "application/json", ...authHeaders },
    expectedBody: JSON.stringify({ content: "Updated event" }),
  },
  {
    name: "delete",
    request: (fetcher: typeof fetch) =>
      deleteEventRequest("event-1", auth, fetcher),
    fallback: "Unable to delete event.",
    expectedUrl: "/api/events/event-1",
    expectedMethod: "DELETE",
    expectedHeaders: authHeaders,
    expectedBody: undefined,
  },
];

function expectRequestMatch(
  fetcher: ReturnType<typeof vi.fn<typeof fetch>>,
  expectedUrl: string,
  expectedMethod: string,
  expectedHeaders: Record<string, string>,
  expectedBody: string | undefined,
) {
  expect(fetcher).toHaveBeenCalledOnce();
  const [url, init] = fetcher.mock.calls[0] ?? [];
  expect(url).toBe(expectedUrl);
  expect(init?.method).toBe(expectedMethod);
  expect(init?.body).toBe(expectedBody);

  const actualHeaders = new Headers(init?.headers);
  for (const [key, value] of Object.entries(expectedHeaders)) {
    expect(actualHeaders.get(key)).toBe(value);
  }
}

describe.each(mutations)("$name event request", ({
  request,
  fallback,
  expectedUrl,
  expectedMethod,
  expectedHeaders,
  expectedBody,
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
    expectRequestMatch(
      fetcher,
      expectedUrl,
      expectedMethod,
      expectedHeaders,
      expectedBody,
    );
  });

  it("keeps successful response handling", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ message: "Event saved." }));

    await expect(request(fetcher)).resolves.toBeUndefined();
    expectRequestMatch(
      fetcher,
      expectedUrl,
      expectedMethod,
      expectedHeaders,
      expectedBody,
    );
  });
});
