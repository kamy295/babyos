import type { Context, MiddlewareHandler } from "hono";
import type { UserSupabaseClient } from "../lib/supabaseUser.js";
import type {
  BabySummary,
  FamilyContextVariables,
} from "./familyContext.js";

export const BABY_ID_HEADER = "X-Baby-Id";

export type AuthenticatedBabyContext = {
  supabase: UserSupabaseClient;
  familyId: string;
  babyId: string;
  userId: string;
};

export type BabyContextVariables = FamilyContextVariables & {
  activeBaby: BabySummary;
};

export type BabyContextEnv = {
  Variables: BabyContextVariables;
};

export function getAuthenticatedBabyContext<E extends BabyContextEnv>(
  c: Context<E>,
): AuthenticatedBabyContext {
  return {
    supabase: c.get("supabase"),
    familyId: c.get("activeFamily").id,
    babyId: c.get("activeBaby").id,
    userId: c.get("user").id,
  };
}

export const requireBabyContext: MiddlewareHandler<BabyContextEnv> = async (
  c,
  next,
) => {
  c.header("Cache-Control", "no-store");

  const babies = c.get("babies");
  if (babies.length === 0) {
    return c.json(
      {
        error: {
          code: "NO_BABY_IN_FAMILY",
          message: "Active family does not have any babies.",
        },
      },
      403,
    );
  }

  const requestedBabyId = c.req.header(BABY_ID_HEADER)?.trim() || null;

  let selected: BabySummary | null;
  if (requestedBabyId) {
    selected = babies.find((baby) => baby.id === requestedBabyId) ?? null;

    if (!selected) {
      return c.json(
        {
          error: {
            code: "BABY_ACCESS_DENIED",
            message: "You do not have access to the requested baby.",
          },
        },
        403,
      );
    }
  } else if (babies.length === 1) {
    selected = babies[0] ?? null;
  } else {
    return c.json(
      {
        error: {
          code: "BABY_SELECTION_REQUIRED",
          message: `Multiple babies found in the active family. Specify a valid ${BABY_ID_HEADER} header.`,
        },
      },
      409,
    );
  }

  if (!selected) {
    return c.json(
      {
        error: {
          code: "NO_BABY_IN_FAMILY",
          message: "Active family does not have any babies.",
        },
      },
      403,
    );
  }

  c.set("activeBaby", selected);
  await next();
};
