import type { User } from "@supabase/supabase-js";
import type { MiddlewareHandler } from "hono";
import {
  SupabaseConfigError,
  createUserSupabaseClient,
  type UserSupabaseClient,
} from "../lib/supabaseUser.js";

export type AuthVariables = {
  user: User;
  accessToken: string;
  supabase: UserSupabaseClient;
};

export type AuthEnv = {
  Variables: AuthVariables;
};

export type UserClientFactory = (accessToken: string) => UserSupabaseClient;

export function extractBearerToken(
  authorizationHeader: string | undefined,
): string | null {
  if (!authorizationHeader) {
    return null;
  }

  const trimmed = authorizationHeader.trim();
  const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
  return match?.[1] ?? null;
}

function isAuthServiceError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }

  const candidate = error as { name?: unknown; status?: unknown };
  if (candidate.name === "AuthRetryableFetchError") {
    return true;
  }

  return (
    typeof candidate.status === "number" &&
    (candidate.status === 0 ||
      candidate.status === 429 ||
      candidate.status >= 500)
  );
}

export function createAuthMiddleware(options?: {
  createUserClient?: UserClientFactory;
}): MiddlewareHandler<AuthEnv> {
  const createUserClient =
    options?.createUserClient ?? createUserSupabaseClient;

  return async (c, next) => {
    c.header("Cache-Control", "no-store");

    const token = extractBearerToken(c.req.header("Authorization"));
    if (!token) {
      return c.json(
        {
          error: {
            code: "UNAUTHORIZED",
            message: "Missing or malformed Authorization header.",
          },
        },
        401,
      );
    }

    let supabase: UserSupabaseClient;
    try {
      supabase = createUserClient(token);
    } catch (error) {
      if (error instanceof SupabaseConfigError) {
        console.error(
          "Supabase auth client configuration error:",
          error.message,
        );
        return c.json(
          {
            error: {
              code: "AUTH_CONFIG_ERROR",
              message: "Authentication service is not configured.",
            },
          },
          500,
        );
      }

      console.error("Failed to initialize request-scoped Supabase client.");
      return c.json(
        {
          error: {
            code: "AUTH_ERROR",
            message: "Unable to verify authentication.",
          },
        },
        500,
      );
    }

    let user: User;
    try {
      const { data, error } = await supabase.auth.getUser(token);
      if (error) {
        if (isAuthServiceError(error)) {
          console.error(
            "Supabase Auth service error during token verification.",
          );
          return c.json(
            {
              error: {
                code: "AUTH_UNAVAILABLE",
                message: "Authentication service is temporarily unavailable.",
              },
            },
            503,
          );
        }

        return c.json(
          {
            error: {
              code: "UNAUTHORIZED",
              message: "Invalid or expired token.",
            },
          },
          401,
        );
      }

      if (!data?.user) {
        return c.json(
          {
            error: {
              code: "UNAUTHORIZED",
              message: "Invalid or expired token.",
            },
          },
          401,
        );
      }
      user = data.user;
    } catch {
      console.error("Supabase Auth request failed during token verification.");
      return c.json(
        {
          error: {
            code: "AUTH_UNAVAILABLE",
            message: "Authentication service is temporarily unavailable.",
          },
        },
        503,
      );
    }

    if (!user.email_confirmed_at) {
      return c.json(
        {
          error: {
            code: "EMAIL_NOT_VERIFIED",
            message: "Email verification is required.",
          },
        },
        403,
      );
    }

    c.set("user", user);
    c.set("accessToken", token);
    c.set("supabase", supabase);

    await next();
  };
}

export const requireAuth = createAuthMiddleware();
