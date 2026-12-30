import { Hono } from "hono";
import { cors } from "hono/cors";

export function createHealthApp(options?: { corsOrigin?: string }) {
  const app = new Hono();

  if (options?.corsOrigin) {
    app.use(
      "/api/*",
      cors({
        origin: options.corsOrigin,
        allowMethods: ["GET", "POST", "DELETE", "PATCH", "OPTIONS"],
        allowHeaders: ["Content-Type"],
      }),
    );
  }

  app.get("/api/health", (c) => {
    return c.json({
      status: "ok",
      message: "BabyOS backend is running",
    });
  });

  return app;
}

const app = createHealthApp();

export default app;
