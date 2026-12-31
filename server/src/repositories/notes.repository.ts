import type { AuthenticatedBabyContext } from "../middleware/babyContext.js";

export type CreateNoteInput = {
  content: string;
};

export type FamilyNoteRecord = {
  id: string;
  content: string;
  createdAt: string;
};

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
    .select("id, content, created_at")
    .eq("family_id", context.familyId)
    .eq("baby_id", context.babyId)
    .order("created_at", { ascending: false });

  if (error) {
    throw error;
  }

  return data.map((note) => ({
    id: note.id,
    content: note.content,
    createdAt: note.created_at,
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
    .select("id, content, created_at")
    .single();

  if (error) {
    throw error;
  }

  return {
    id: data.id,
    content: data.content,
    createdAt: data.created_at,
  };
}
