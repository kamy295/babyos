async function readApiErrorMessage(
  response: Response,
  fallback: string,
): Promise<string> {
  const body = (await response.text().catch(() => "")).trim();
  if (!body) return fallback;

  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const looksLikeJson =
    contentType.includes("json") || body.startsWith("{") || body.startsWith("[");

  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === "string" && parsed.trim()) return parsed.trim();
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      const value = parsed as { error?: unknown; message?: unknown };
      if (typeof value.error === "string" && value.error.trim()) {
        return value.error.trim();
      }
      if (typeof value.message === "string" && value.message.trim()) {
        return value.message.trim();
      }
    }
    return fallback;
  } catch {
    if (looksLikeJson) return fallback;
  }

  const looksLikeHtml =
    contentType.includes("text/html") ||
    /^<[^>]+>/.test(body);
  return looksLikeHtml ? fallback : body;
}

async function finishEventMutation(
  response: Response,
  fallback: string,
): Promise<void> {
  if (!response.ok) {
    throw new Error(await readApiErrorMessage(response, fallback));
  }

  // Keep parsing successful responses as the original handlers did.
  await response.json();
}

export async function deleteEventRequest(
  eventId: string,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const response = await fetcher(`/api/events/${eventId}`, {
    method: "DELETE",
  });
  await finishEventMutation(response, "Unable to delete event.");
}

export async function updateEventRequest(
  eventId: string,
  updates: unknown,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const response = await fetcher(`/api/events/${eventId}`, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(updates),
  });
  await finishEventMutation(response, "Unable to update event.");
}
