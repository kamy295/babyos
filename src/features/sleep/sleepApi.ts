import {
  authenticatedFetch,
  toApiRequestError,
  type AuthenticatedApiContext,
} from "../../lib/authenticatedApi";
import type { SleepSession } from "../../types/sleep";

const SLEEP_SESSIONS_API_URL = "/api/sleep-sessions";

type CreateSleepEventResponse = {
  event: {
    id: string;
  };
};

export async function createSleepEvent(
  auth: AuthenticatedApiContext,
  startTime: string,
  endTime: string | null = null,
  fetcher: typeof fetch = fetch,
): Promise<SleepSession> {
  const response = await authenticatedFetch(
    auth,
    SLEEP_SESSIONS_API_URL,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ startTime, endTime }),
    },
    fetcher,
  );

  if (!response.ok) {
    throw await toApiRequestError(response, "Unable to save sleep session.");
  }

  const result = (await response.json()) as CreateSleepEventResponse;

  if (!result.event?.id) {
    throw new Error("The server did not return the created sleep event.");
  }

  return {
    id: result.event.id,
    startTime,
    endTime,
  };
}

export async function completeSleepEvent(
  auth: AuthenticatedApiContext,
  session: SleepSession,
  endTime: string,
  fetcher: typeof fetch = fetch,
): Promise<SleepSession> {
  const response = await authenticatedFetch(
    auth,
    `${SLEEP_SESSIONS_API_URL}/${session.id}/complete`,
    {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ endTime }),
    },
    fetcher,
  );

  if (!response.ok) {
    throw await toApiRequestError(response, "Unable to save sleep session.");
  }

  return {
    ...session,
    endTime,
  };
}
