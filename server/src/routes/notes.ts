import { Hono } from "hono";
import { z } from "zod";
import {
  createAuthMiddleware,
  type UserClientFactory,
} from "../middleware/auth.js";
import {
  getAuthenticatedBabyContext,
  requireBabyContext,
  type BabyContextEnv,
} from "../middleware/babyContext.js";
import { requireFamilyContext } from "../middleware/familyContext.js";
import {
  createFamilyNote,
  deleteFamilyNote,
  getFamilyNotes,
  updateFamilyNote,
} from "../repositories/notes.repository.js";

const noteIdSchema = z.string().uuid();

const createNoteSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

const updateNoteSchema = z
  .object({
    content: z.string().trim().min(1).max(2000).optional(),
    completed: z.boolean().optional(),
  })
  .strict()
  .refine(
    (data) => data.content !== undefined || data.completed !== undefined,
    { message: "Provide content or completed status to update." },
  );

function logNotesDatabaseFailure(operation: string, error: unknown) {
  const rawCode =
    typeof error === "object" && error !== null && "code" in error
      ? error.code
      : undefined;
  const diagnostic =
    typeof rawCode === "string" && /^[A-Za-z0-9_]{1,20}$/.test(rawCode)
      ? rawCode
      : error instanceof Error
        ? "Error"
        : "UnclassifiedError";

  console.error("Family notes database operation failed.", {
    operation,
    diagnostic,
  });
}

export function createNotesRoutes(options?: {
  createUserClient?: UserClientFactory;
}) {
  const notes = new Hono<BabyContextEnv>();
  const authMiddleware = createAuthMiddleware({
    createUserClient: options?.createUserClient,
  });

  notes.use("*", authMiddleware, requireFamilyContext, requireBabyContext);

  notes.get("/", async (c) => {
    try {
      const data = await getFamilyNotes(getAuthenticatedBabyContext(c));

      return c.json({ notes: data });
    } catch (error) {
      logNotesDatabaseFailure("list", error);

      return c.json({ error: "Unable to fetch family notes." }, 500);
    }
  });

  notes.post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    const input = createNoteSchema.safeParse(body);

    if (!input.success) {
      return c.json({ error: "Please provide valid note content." }, 400);
    }

    try {
      const note = await createFamilyNote(
        getAuthenticatedBabyContext(c),
        input.data,
      );

      return c.json({ note }, 201);
    } catch (error) {
      logNotesDatabaseFailure("create", error);

      return c.json({ error: "Unable to save your note." }, 500);
    }
  });

  notes.patch("/:id", async (c) => {
    const noteId = noteIdSchema.safeParse(c.req.param("id"));

    if (!noteId.success) {
      return c.json({ error: "Invalid note ID." }, 400);
    }

    const body = await c.req.json().catch(() => null);
    const input = updateNoteSchema.safeParse(body);

    if (!input.success) {
      return c.json({ error: "Please provide valid note updates." }, 400);
    }

    try {
      const note = await updateFamilyNote(
        getAuthenticatedBabyContext(c),
        noteId.data,
        input.data,
      );

      if (!note) {
        return c.json(
          { error: "Note not found or you do not have permission to update it." },
          404,
        );
      }

      return c.json({ note });
    } catch (error) {
      logNotesDatabaseFailure("update", error);

      return c.json({ error: "Unable to update your note." }, 500);
    }
  });

  notes.delete("/:id", async (c) => {
    const noteId = noteIdSchema.safeParse(c.req.param("id"));

    if (!noteId.success) {
      return c.json({ error: "Invalid note ID." }, 400);
    }

    try {
      const deletedId = await deleteFamilyNote(
        getAuthenticatedBabyContext(c),
        noteId.data,
      );

      if (!deletedId) {
        return c.json(
          { error: "Note not found or you do not have permission to delete it." },
          404,
        );
      }

      return c.json({ deletedId });
    } catch (error) {
      logNotesDatabaseFailure("delete", error);

      return c.json({ error: "Unable to delete your note." }, 500);
    }
  });

  return notes;
}

const notes = createNotesRoutes();

export default notes;
