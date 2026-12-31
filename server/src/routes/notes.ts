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
  getFamilyNotes,
} from "../repositories/notes.repository.js";

const createNoteSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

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

  return notes;
}

const notes = createNotesRoutes();

export default notes;
