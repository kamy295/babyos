import {
  authenticatedFetch,
  toApiRequestError,
  type AuthenticatedApiContext,
} from "../../lib/authenticatedApi";
import type { Task } from "../../types/tasks";

type AskBabyOSResponse = {
  answer: string;
};

export async function askBabyOS(
  auth: AuthenticatedApiContext,
  question: string,
  tasks: Task[],
  fetcher: typeof fetch = fetch,
): Promise<string> {
  const response = await authenticatedFetch(
    auth,
    "/api/ai/ask",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        question,
        tasks: tasks.map(({ id, title, dueDate, completed, createdAt }) => ({
          id,
          title,
          dueDate,
          completed,
          createdAt,
        })),
      }),
    },
    fetcher,
  );

  if (!response.ok) {
    throw await toApiRequestError(
      response,
      "Unable to get an answer right now.",
    );
  }

  const data = (await response.json()) as AskBabyOSResponse;

  if (typeof data.answer !== "string" || !data.answer.trim()) {
    throw new Error("BabyOS couldn't generate an answer. Please try again.");
  }

  return data.answer;
}
