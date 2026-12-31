import {
  authenticatedFetch,
  toApiRequestError,
  type AuthenticatedApiContext,
} from "../../lib/authenticatedApi";

async function finishEventMutation(
  response: Response,
  fallback: string,
): Promise<void> {
  if (!response.ok) {
    throw await toApiRequestError(response, fallback);
  }

  // Keep parsing successful responses as the original handlers did.
  await response.json();
}

export async function deleteEventRequest(
  eventId: string,
  auth: AuthenticatedApiContext,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const response = await authenticatedFetch(
    auth,
    `/api/events/${eventId}`,
    {
      method: "DELETE",
    },
    fetcher,
  );
  await finishEventMutation(response, "Unable to delete event.");
}

export async function updateEventRequest(
  eventId: string,
  updates: unknown,
  auth: AuthenticatedApiContext,
  fetcher: typeof fetch = fetch,
): Promise<void> {
  const response = await authenticatedFetch(
    auth,
    `/api/events/${eventId}`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(updates),
    },
    fetcher,
  );
  await finishEventMutation(response, "Unable to update event.");
}
