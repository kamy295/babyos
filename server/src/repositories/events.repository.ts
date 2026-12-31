import type { AuthenticatedBabyContext } from "../middleware/babyContext.js";
import { resolveEventDate } from "../utils/eventDate.js";

const BABY_EVENT_COLUMNS = `
  id,
  source_note_id,
  is_tracker_session,
  content,
  category,
  event_date,
  end_date,
  start_time,
  end_time,
  quantity,
  unit,
  duration_minutes,
  media_url,
  recorded_at,
  created_at
`;

function assertAuthenticatedContext(context: AuthenticatedBabyContext) {
  if (
    !context.supabase ||
    !context.familyId ||
    !context.babyId ||
    !context.userId
  ) {
    throw new Error(
      "Authenticated family, baby, and user context is required.",
    );
  }
}

export async function getBabyEvents(
  context: AuthenticatedBabyContext,
  category?: string,
) {
  assertAuthenticatedContext(context);

  let query = context.supabase
    .from("baby_events")
    .select(BABY_EVENT_COLUMNS)
    .eq("family_id", context.familyId)
    .eq("baby_id", context.babyId);

  if (category && category !== "All") {
    query = query.eq("category", category);
  }

  const { data, error } = await query.order("created_at", { ascending: false });

  if (error) {
    throw error;
  }

  return data;
}

export async function deleteBabyEvent(
  context: AuthenticatedBabyContext,
  eventId: string,
) {
  assertAuthenticatedContext(context);

  const { data, error } = await context.supabase
    .from("baby_events")
    .delete()
    .eq("id", eventId)
    .eq("family_id", context.familyId)
    .eq("baby_id", context.babyId)
    .eq("is_tracker_session", false)
    .select("id");

  if (error) {
    throw error;
  }

  return data.length > 0;
}

export type UpdateBabyEventInput = {
  content: string;
  category:
    | "Sleep"
    | "Feeding"
    | "Activity"
    | "Health"
    | "Milestone"
    | "General";
  eventDate?: string | null;
  startTime: string | null;
  endTime: string | null;
  quantity: number | null;
  unit: string | null;
  durationMinutes: number | null;
  mediaUrl?: string | null;
};

export async function updateBabyEvent(
  context: AuthenticatedBabyContext,
  eventId: string,
  input: UpdateBabyEventInput,
) {
  assertAuthenticatedContext(context);

  const { data, error } = await context.supabase
    .from("baby_events")
    .update({
      content: input.content,
      category: input.category,
      ...(input.eventDate !== undefined ? { event_date: input.eventDate } : {}),
      start_time: input.startTime,
      end_time: input.endTime,
      quantity: input.quantity,
      unit: input.unit,
      duration_minutes: input.durationMinutes,
      ...(input.mediaUrl !== undefined ? { media_url: input.mediaUrl } : {}),
    })
    .eq("id", eventId)
    .eq("family_id", context.familyId)
    .eq("baby_id", context.babyId)
    .eq("is_tracker_session", false)
    .select("id")
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data !== null;
}

export async function createBabyEvent(
  context: AuthenticatedBabyContext,
  input: UpdateBabyEventInput,
) {
  assertAuthenticatedContext(context);

  const { data, error } = await context.supabase
    .from("baby_events")
    .insert({
      family_id: context.familyId,
      baby_id: context.babyId,
      created_by: context.userId,
      content: input.content,
      category: input.category,
      event_date: resolveEventDate(input.eventDate),
      start_time: input.startTime,
      end_time: input.endTime,
      quantity: input.quantity,
      unit: input.unit,
      duration_minutes: input.durationMinutes,
      media_url: input.mediaUrl ?? null,
    })
    .select(BABY_EVENT_COLUMNS)
    .single();

  if (error) {
    throw error;
  }

  return data;
}
