import type { Context, MiddlewareHandler } from "hono";
import type { AuthEnv, AuthVariables } from "./auth.js";

export type FamilyRole = "owner" | "admin" | "member";

export type FamilyMembershipSummary = {
  familyId: string;
  familyName: string;
  role: FamilyRole;
};

export type ActiveFamily = {
  id: string;
  name: string;
  role: FamilyRole;
};

export type BabySummary = {
  id: string;
  name: string;
};

export type FamilyContextVariables = AuthVariables & {
  memberships: FamilyMembershipSummary[];
  activeFamily: ActiveFamily;
  babies: BabySummary[];
};

export type FamilyContextEnv = {
  Variables: FamilyContextVariables;
};

export type FamilyContextResolution =
  | {
      ok: true;
      memberships: FamilyMembershipSummary[];
      activeFamily: ActiveFamily | null;
      babies: BabySummary[];
    }
  | {
      ok: false;
      status: 403 | 500;
      code: string;
      message: string;
    };

export const FAMILY_ID_HEADER = "X-Family-Id";

const VALID_FAMILY_ROLES: ReadonlySet<string> = new Set([
  "owner",
  "admin",
  "member",
]);

function isFamilyRole(value: unknown): value is FamilyRole {
  return typeof value === "string" && VALID_FAMILY_ROLES.has(value);
}

type FamilyMemberRow = {
  family_id: string;
  role: string;
};

type FamilyRow = {
  id: string;
  name: string;
};

type BabyRow = {
  id: string;
  name: string;
};

export async function resolveFamilyContext<E extends AuthEnv>(
  c: Context<E>,
): Promise<FamilyContextResolution> {
  const user = c.get("user");
  const supabase = c.get("supabase");
  const requestedFamilyId = c.req.header(FAMILY_ID_HEADER)?.trim() || null;

  const { data: memberRows, error: memberError } = await supabase
    .from("family_members")
    .select("family_id, role")
    .eq("user_id", user.id);

  if (memberError) {
    console.error("Failed to query family memberships.");
    return {
      ok: false,
      status: 500,
      code: "FAMILY_CONTEXT_ERROR",
      message: "Unable to load family memberships.",
    };
  }

  const rows = (memberRows ?? []) as FamilyMemberRow[];

  if (rows.length === 0) {
    if (requestedFamilyId) {
      return {
        ok: false,
        status: 403,
        code: "FAMILY_ACCESS_DENIED",
        message: "You do not have access to the requested family.",
      };
    }

    return {
      ok: true,
      memberships: [],
      activeFamily: null,
      babies: [],
    };
  }

  const familyIds = rows.map((row) => row.family_id);
  const { data: familyRows, error: familyError } = await supabase
    .from("families")
    .select("id, name")
    .in("id", familyIds);

  if (familyError) {
    console.error("Failed to query family details.");
    return {
      ok: false,
      status: 500,
      code: "FAMILY_CONTEXT_ERROR",
      message: "Unable to load family details.",
    };
  }

  const familyNamesById = new Map<string, string>();
  for (const family of (familyRows ?? []) as FamilyRow[]) {
    familyNamesById.set(family.id, family.name);
  }

  const memberships: FamilyMembershipSummary[] = [];
  for (const row of rows) {
    const familyName = familyNamesById.get(row.family_id);
    if (!familyName || !isFamilyRole(row.role)) {
      console.error("Inconsistent family membership record encountered.");
      return {
        ok: false,
        status: 500,
        code: "FAMILY_CONTEXT_ERROR",
        message: "Unable to load family memberships.",
      };
    }

    memberships.push({
      familyId: row.family_id,
      familyName,
      role: row.role,
    });
  }

  let selected: FamilyMembershipSummary | null = null;
  if (requestedFamilyId) {
    selected =
      memberships.find((membership) => membership.familyId === requestedFamilyId) ??
      null;

    if (!selected) {
      return {
        ok: false,
        status: 403,
        code: "FAMILY_ACCESS_DENIED",
        message: "You do not have access to the requested family.",
      };
    }
  } else if (memberships.length === 1) {
    selected = memberships[0] ?? null;
  }

  if (!selected) {
    return {
      ok: true,
      memberships,
      activeFamily: null,
      babies: [],
    };
  }

  const { data: babyRows, error: babiesError } = await supabase
    .from("babies")
    .select("id, name")
    .eq("family_id", selected.familyId);

  if (babiesError) {
    console.error("Failed to query babies for active family.");
    return {
      ok: false,
      status: 500,
      code: "FAMILY_CONTEXT_ERROR",
      message: "Unable to load babies.",
    };
  }

  const babies: BabySummary[] = ((babyRows ?? []) as BabyRow[]).map((baby) => ({
    id: baby.id,
    name: baby.name,
  }));

  return {
    ok: true,
    memberships,
    activeFamily: {
      id: selected.familyId,
      name: selected.familyName,
      role: selected.role,
    },
    babies,
  };
}

export const requireFamilyContext: MiddlewareHandler<FamilyContextEnv> = async (
  c,
  next,
) => {
  c.header("Cache-Control", "no-store");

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

  if (result.memberships.length === 0) {
    return c.json(
      {
        error: {
          code: "NO_FAMILY_MEMBERSHIP",
          message: "User does not belong to any family.",
        },
      },
      403,
    );
  }

  if (!result.activeFamily) {
    return c.json(
      {
        error: {
          code: "FAMILY_SELECTION_REQUIRED",
          message: `Multiple family memberships found. Specify a valid ${FAMILY_ID_HEADER} header.`,
        },
      },
      409,
    );
  }

  c.set("memberships", result.memberships);
  c.set("activeFamily", result.activeFamily);
  c.set("babies", result.babies);

  await next();
};
