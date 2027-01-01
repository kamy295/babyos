import type { AuthenticatedBabyContext } from "../middleware/babyContext.js";

export type CreateNoteInput = {
  content: string;
};

export type UpdateNoteInput = {
  content?: string;
  completed?: boolean;
};

export type FamilyNoteRecord = {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  completed: boolean;
  completedAt: string | null;
};

type FamilyNoteRow = {
  id: string;
  content: string;
  created_at: string;
  updated_at: string;
  completed: boolean;
  completed_at: string | null;
};

const NOTE_SELECT_COLUMNS =
  "id, content, created_at, updated_at, completed, completed_at";

function mapFamilyNote(note: FamilyNoteRow): FamilyNoteRecord {
  return {
    id: note.id,
    content: note.content,
    createdAt: note.created_at,
    updatedAt: note.updated_at,
    completed: note.completed,
    completedAt: note.completed_at,
  };
}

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

export async function getFamilyNotes(
  context: AuthenticatedBabyContext,
): Promise<FamilyNoteRecord[]> {
  assertAuthenticatedContext(context);

  const { data, error } = await context.supabase
    .from("family_notes")
    .select(NOTE_SELECT_COLUMNS)
    .eq("family_id", context.familyId)
    .eq("baby_id", context.babyId)
    .order("created_at", { ascending: false });

  if (error) {
    throw error;
  }

  return data.map(mapFamilyNote);
}

export type SearchFamilyNotesInput = {
  query?: string;
  limit?: number;
};

export type FamilyNoteSearchRecord = {
  content: string;
  createdAt: string;
  completed: boolean;
  completedAt: string | null;
};

const SEARCH_NOTE_SELECT_COLUMNS =
  "content, created_at, completed, completed_at";

const DEFAULT_SEARCH_LIMIT = 20;
const MAX_SEARCH_LIMIT = 50;

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export async function searchFamilyNotes(
  context: AuthenticatedBabyContext,
  input: SearchFamilyNotesInput = {},
): Promise<FamilyNoteSearchRecord[]> {
  assertAuthenticatedContext(context);

  const limit = Math.min(
    MAX_SEARCH_LIMIT,
    Math.max(1, input.limit ?? DEFAULT_SEARCH_LIMIT),
  );

  let query = context.supabase
    .from("family_notes")
    .select(SEARCH_NOTE_SELECT_COLUMNS)
    .eq("family_id", context.familyId)
    .eq("baby_id", context.babyId);

  const trimmedQuery = input.query?.trim();
  if (trimmedQuery) {
    query = query.ilike("content", `%${escapeLikePattern(trimmedQuery)}%`);
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw error;
  }

  return data.map((note) => ({
    content: note.content,
    createdAt: note.created_at,
    completed: note.completed,
    completedAt: note.completed_at,
  }));
}

export async function createFamilyNote(
  context: AuthenticatedBabyContext,
  input: CreateNoteInput,
): Promise<FamilyNoteRecord> {
  assertAuthenticatedContext(context);

  const { data, error } = await context.supabase
    .from("family_notes")
    .insert({
      family_id: context.familyId,
      baby_id: context.babyId,
      created_by: context.userId,
      content: input.content,
    })
    .select(NOTE_SELECT_COLUMNS)
    .single();

  if (error) {
    throw error;
  }

  return mapFamilyNote(data);
}

export async function updateFamilyNote(
  context: AuthenticatedBabyContext,
  noteId: string,
  input: UpdateNoteInput,
): Promise<FamilyNoteRecord | null> {
  assertAuthenticatedContext(context);

  const updates: { content?: string; completed?: boolean } = {};
  if (input.content !== undefined) {
    updates.content = input.content;
  }
  if (input.completed !== undefined) {
    updates.completed = input.completed;
  }

  const { data, error } = await context.supabase
    .from("family_notes")
    .update(updates)
    .eq("family_id", context.familyId)
    .eq("baby_id", context.babyId)
    .eq("id", noteId)
    .select(NOTE_SELECT_COLUMNS)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data ? mapFamilyNote(data) : null;
}

export async function deleteFamilyNote(
  context: AuthenticatedBabyContext,
  noteId: string,
): Promise<string | null> {
  assertAuthenticatedContext(context);

  const { data, error } = await context.supabase
    .from("family_notes")
    .delete()
    .eq("family_id", context.familyId)
    .eq("baby_id", context.babyId)
    .eq("id", noteId)
    .select("id")
    .maybeSingle();

  if (error) {
    throw error;
  }

  return data ? data.id : null;
}
