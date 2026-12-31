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
import { optionalMediaUrlSchema } from "../schemas/mediaUrl.js";
import {
  createBabyEvent,
  deleteBabyEvent,
  getBabyEvents,
  updateBabyEvent,
} from "../repositories/events.repository.js";

const uuidSchema = z.string().uuid();
const categoryQuerySchema = z
  .enum([
    "All",
    "Sleep",
    "Feeding",
    "Activity",
    "Health",
    "Milestone",
    "General",
  ])
  .optional();

const eventSchema = z.object({
  content: z.string().trim().min(1).max(1000),
  category: z.enum([
    "Sleep",
    "Feeding",
    "Activity",
    "Health",
    "Milestone",
    "General",
  ]),
  eventDate: z.string().date().nullable(),
  startTime: z.iso.time().nullable(),
  endTime: z.iso.time().nullable(),
  quantity: z.number().nonnegative().nullable(),
  unit: z.string().nullable(),
  durationMinutes: z.number().int().nonnegative().nullable(),
  mediaUrl: optionalMediaUrlSchema,
});

const createEventSchema = eventSchema.extend({
  eventDate: z.union([z.iso.date(), z.literal(""), z.null()]).optional(),
});

function logEventsDatabaseFailure(operation: string, error: unknown) {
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

  console.error("Baby events database operation failed.", {
    operation,
    diagnostic,
  });
}

export function createEventsRoutes(options?: {
  createUserClient?: UserClientFactory;
}) {
  const events = new Hono<BabyContextEnv>();
  const authMiddleware = createAuthMiddleware({
    createUserClient: options?.createUserClient,
  });

  events.use("*", authMiddleware, requireFamilyContext, requireBabyContext);

  // GET all baby events
  events.get("/", async (c) => {
    try {
      const query = c.req.query();
      const isPaginated = Object.keys(query).some((key) => {
        const normalizedKey = key.toLowerCase();
        return normalizedKey === "page" || normalizedKey === "pagesize";
      });

      if (isPaginated) {
        return c.json(
          { error: "Paginated events are not yet available." },
          501,
        );
      }

      const context = getAuthenticatedBabyContext(c);

      if ("category" in query) {
        const parsedCategory = categoryQuerySchema.safeParse(query.category);
        if (!parsedCategory.success) {
          return c.json({ error: "Invalid timeline category." }, 400);
        }

        const result = await getBabyEvents(context, parsedCategory.data);
        return c.json({ events: result });
      }

      const result = await getBabyEvents(context);
      return c.json({ events: result });
    } catch (error) {
      logEventsDatabaseFailure("list", error);
      return c.json({ error: "Unable to fetch baby events." }, 500);
    }
  });

  // CREATE a baby event
  events.post("/", async (c) => {
    const body = await c.req.json().catch(() => null);
    const parsedBody = createEventSchema.safeParse(body);

    if (!parsedBody.success) {
      return c.json(
        {
          error: "Invalid event data.",
          details: parsedBody.error.flatten(),
        },
        400,
      );
    }

    try {
      const result = await createBabyEvent(
        getAuthenticatedBabyContext(c),
        parsedBody.data,
      );

      return c.json({ event: result }, 201);
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505" &&
        "message" in error &&
        typeof error.message === "string" &&
        error.message.includes("idx_one_active_sleep_per_baby")
      ) {
        return c.json({ error: "An active sleep session already exists." }, 409);
      }

      logEventsDatabaseFailure("create", error);
      return c.json({ error: "Unable to create baby event." }, 500);
    }
  });

  // DELETE a baby event
  events.delete("/:id", async (c) => {
    const parsedId = uuidSchema.safeParse(c.req.param("id"));

    if (!parsedId.success) {
      return c.json({ error: "Invalid event ID." }, 400);
    }

    try {
      const deleted = await deleteBabyEvent(
        getAuthenticatedBabyContext(c),
        parsedId.data,
      );

      if (!deleted) {
        return c.json({ error: "Event not found." }, 404);
      }

      return c.json({ message: "Event deleted successfully." });
    } catch (error) {
      logEventsDatabaseFailure("delete", error);
      return c.json({ error: "Unable to delete baby event." }, 500);
    }
  });

  events.patch("/:id", async (c) => {
    const parsedId = uuidSchema.safeParse(c.req.param("id"));

    if (!parsedId.success) {
      return c.json({ error: "Invalid event ID." }, 400);
    }

    const body = await c.req.json().catch(() => null);
    const parsedBody = eventSchema.safeParse(body);

    if (!parsedBody.success) {
      return c.json(
        {
          error: "Invalid event data.",
          details: parsedBody.error.flatten(),
        },
        400,
      );
    }

    try {
      const updated = await updateBabyEvent(
        getAuthenticatedBabyContext(c),
        parsedId.data,
        parsedBody.data,
      );

      if (!updated) {
        return c.json({ error: "Event not found." }, 404);
      }

      return c.json({ message: "Event updated successfully." });
    } catch (error) {
      logEventsDatabaseFailure("update", error);
      return c.json({ error: "Unable to update baby event." }, 500);
    }
  });

  return events;
}

const events = createEventsRoutes();

export default events;
