import type { NoteCategory } from "../../types/notes";
import { normalizeOptionalHttpUrl } from "../../utils/mediaUrl";

export type AiSuggestedEvent = {
  content: string;
  category: NoteCategory;
  eventDate: string | null;
  startTime: string | null;
  endTime: string | null;
  quantity: number | null;
  unit: string | null;
  durationMinutes: number | null;
  mediaUrl?: string | null;
};

export type QuickCaptureDraftEvent = AiSuggestedEvent & {
  mediaUrl?: string | null;
};

export type QuickCaptureDraftField =
  | "content"
  | "category"
  | "eventDate"
  | "startTime"
  | "endTime"
  | "quantity"
  | "unit"
  | "durationMinutes"
  | "mediaUrl";

export type QuickCaptureDraftFieldValue = string;

export function updateQuickCaptureDraftEvent(
  events: QuickCaptureDraftEvent[],
  index: number,
  field: QuickCaptureDraftField,
  value: QuickCaptureDraftFieldValue,
): QuickCaptureDraftEvent[] {
  return events.map((event, currentIndex) => {
    if (currentIndex !== index) return event;
    if (field === "content") return { ...event, content: value };
    if (field === "category") return { ...event, category: value as NoteCategory };
    if (field === "quantity" || field === "durationMinutes") {
      if (value === "") return { ...event, [field]: null };
      const parsedValue = Number(value);
      if (
        !Number.isFinite(parsedValue) ||
        parsedValue < 0 ||
        (field === "durationMinutes" && !Number.isInteger(parsedValue))
      ) {
        return event;
      }
      return { ...event, [field]: parsedValue };
    }
    if (field === "eventDate" || field === "startTime" || field === "endTime" || field === "unit") {
      return { ...event, [field]: value || null };
    }
    return { ...event, mediaUrl: value || null };
  });
}

export async function processQuickCapture(
  text: string,
): Promise<AiSuggestedEvent[]> {
  const currentDateTime = new Date().toISOString();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const response = await fetch("/api/ai/quick-capture", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ text, currentDateTime, timeZone }),
  });

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const error =
      typeof data === "object" &&
      data !== null &&
      "error" in data &&
      typeof data.error === "string"
        ? data.error
        : "Unable to process your note.";

    throw new Error(error);
  }

  if (
    typeof data !== "object" ||
    data === null ||
    !("events" in data) ||
    !Array.isArray(data.events) ||
    data.events.length === 0
  ) {
    throw new Error("No events were identified. Please try again.");
  }

  return data.events as AiSuggestedEvent[];
}

export async function saveQuickCapture(
  content: string,
  events: QuickCaptureDraftEvent[],
): Promise<void> {
  const eventsWithMediaUrls = events.map((event) => ({
    ...event,
    startTime: event.startTime || null,
    endTime: event.endTime || null,
    mediaUrl: normalizeOptionalHttpUrl(event.mediaUrl ?? ""),
  }));

  const response = await fetch("/api/captures/confirm", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ content, events: eventsWithMediaUrls }),
  });

  if (!response.ok) {
    const result: unknown = await response.json().catch(() => null);

    const error =
      typeof result === "object" &&
      result !== null &&
      "error" in result &&
      typeof result.error === "string"
        ? result.error
        : "Unable to save your capture.";

    throw new Error(error);
  }
}
