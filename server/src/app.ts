import { Hono } from "hono";
import { cors } from "hono/cors";
import {
  createAuthMiddleware,
  type AuthEnv,
  type UserClientFactory,
} from "./middleware/auth.js";
import { resolveFamilyContext } from "./middleware/familyContext.js";
import { createEventsRoutes } from "./routes/events.js";
import { createNotesRoutes } from "./routes/notes.js";
import { createSleepSessionsRoutes } from "./routes/sleepSessions.js";

export function createHealthApp(options?: {
  corsOrigin?: string;
  createUserClient?: UserClientFactory;
}) {
  const app = new Hono();

  if (options?.corsOrigin) {
    app.use(
      "/api/*",
      cors({
        origin: options.corsOrigin,
        allowMethods: ["GET", "POST", "DELETE", "PATCH", "OPTIONS"],
        allowHeaders: [
          "Content-Type",
          "Authorization",
          "X-Family-Id",
          "X-Baby-Id",
        ],
      }),
    );
  }

  app.get("/api/health", (c) => {
    return c.json({
      status: "ok",
      message: "BabyOS backend is running",
    });
  });

  const authMiddleware = createAuthMiddleware({
    createUserClient: options?.createUserClient,
  });

  const meApp = new Hono<AuthEnv>();
  meApp.get("/", authMiddleware, async (c) => {
    const result = await resolveFamilyContext(c);

    if (!result.ok) {
      return c.json(
        {
          error: {
            code: result.code,
            message: result.message,
          },
        },
        result.status,
      );
    }

    const user = c.get("user");

    return c.json({
      user: {
        id: user.id,
        email: user.email ?? null,
        emailConfirmed: Boolean(user.email_confirmed_at),
      },
      memberships: result.memberships,
      activeFamily: result.activeFamily,
      babies: result.babies,
    });
  });

  app.route("/api/me", meApp);
  app.route(
    "/api/notes",
    createNotesRoutes({ createUserClient: options?.createUserClient }),
  );
  app.route(
    "/api/events",
    createEventsRoutes({ createUserClient: options?.createUserClient }),
  );
  app.route(
    "/api/sleep-sessions",
    createSleepSessionsRoutes({ createUserClient: options?.createUserClient }),
  );

  return app;
}

const app = createHealthApp();

export default app;
