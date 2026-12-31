export type FamilyRole = "owner" | "admin" | "member";

export type MeUser = {
  id: string;
  email: string | null;
  emailConfirmed: boolean;
};

export type MeMembership = {
  familyId: string;
  familyName: string;
  role: FamilyRole;
};

export type MeActiveFamily = {
  id: string;
  name: string;
  role: FamilyRole;
};

export type MeBaby = {
  id: string;
  name: string;
};

export type MeResponse = {
  user: MeUser;
  memberships: MeMembership[];
  activeFamily: MeActiveFamily | null;
  babies: MeBaby[];
};

export class MeApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "MeApiError";
    this.status = status;
    this.code = code;
  }
}

const VALID_ROLES: ReadonlySet<string> = new Set(["owner", "admin", "member"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isRole(value: unknown): value is FamilyRole {
  return typeof value === "string" && VALID_ROLES.has(value);
}

function parseMeResponse(payload: unknown): MeResponse | null {
  if (!isRecord(payload)) return null;

  const { user, memberships, activeFamily, babies } = payload;
  if (
    !isRecord(user) ||
    typeof user.id !== "string" ||
    !(typeof user.email === "string" || user.email === null) ||
    typeof user.emailConfirmed !== "boolean"
  ) {
    return null;
  }

  if (!Array.isArray(memberships) || !Array.isArray(babies)) {
    return null;
  }

  const parsedMemberships: MeMembership[] = [];
  for (const item of memberships) {
    if (
      !isRecord(item) ||
      typeof item.familyId !== "string" ||
      typeof item.familyName !== "string" ||
      !isRole(item.role)
    ) {
      return null;
    }
    parsedMemberships.push({
      familyId: item.familyId,
      familyName: item.familyName,
      role: item.role,
    });
  }

  let parsedActiveFamily: MeActiveFamily | null = null;
  if (activeFamily !== null) {
    if (
      !isRecord(activeFamily) ||
      typeof activeFamily.id !== "string" ||
      typeof activeFamily.name !== "string" ||
      !isRole(activeFamily.role)
    ) {
      return null;
    }
    parsedActiveFamily = {
      id: activeFamily.id,
      name: activeFamily.name,
      role: activeFamily.role,
    };
  }

  const parsedBabies: MeBaby[] = [];
  for (const item of babies) {
    if (
      !isRecord(item) ||
      typeof item.id !== "string" ||
      typeof item.name !== "string"
    ) {
      return null;
    }
    parsedBabies.push({ id: item.id, name: item.name });
  }

  return {
    user: {
      id: user.id,
      email: user.email,
      emailConfirmed: user.emailConfirmed,
    },
    memberships: parsedMemberships,
    activeFamily: parsedActiveFamily,
    babies: parsedBabies,
  };
}

export async function parseApiErrorResponse(
  response: Response,
  fallbackMessage: string,
): Promise<{ code: string; message: string }> {
  const payload = await response.json().catch(() => null);

  if (isRecord(payload)) {
    if (isRecord(payload.error)) {
      const code =
        typeof payload.error.code === "string" && payload.error.code.trim()
          ? payload.error.code.trim()
          : "API_ERROR";
      const message =
        typeof payload.error.message === "string" && payload.error.message.trim()
          ? payload.error.message.trim()
          : fallbackMessage;
      return { code, message };
    }

    if (typeof payload.error === "string" && payload.error.trim()) {
      return { code: "API_ERROR", message: payload.error.trim() };
    }
  }

  return { code: "API_ERROR", message: fallbackMessage };
}

export function resolveSelectedBaby(
  babies: MeBaby[],
  requestedBabyId: string | null,
): MeBaby | null {
  if (babies.length === 0) {
    return null;
  }

  if (babies.length === 1) {
    return babies[0] ?? null;
  }

  if (!requestedBabyId) {
    return null;
  }

  return babies.find((baby) => baby.id === requestedBabyId) ?? null;
}

export async function fetchMe(
  accessToken: string,
  options?: {
    familyId?: string | null;
    fetcher?: typeof fetch;
    signal?: AbortSignal;
  },
): Promise<MeResponse> {
  const token = accessToken.trim();
  if (!token) {
    throw new MeApiError(
      401,
      "UNAUTHORIZED",
      "Your session has expired. Please sign in again.",
    );
  }

  const fetcher = options?.fetcher ?? fetch;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };

  const selectedFamilyId = options?.familyId?.trim();
  if (selectedFamilyId) {
    headers["X-Family-Id"] = selectedFamilyId;
  }

  const response = await fetcher("/api/me", {
    method: "GET",
    headers,
    signal: options?.signal,
  });

  if (!response.ok) {
    const parsedError = await parseApiErrorResponse(
      response,
      response.status === 401
        ? "Your session has expired. Please sign in again."
        : "Unable to load your account right now.",
    );
    throw new MeApiError(response.status, parsedError.code, parsedError.message);
  }

  const payload = await response.json().catch(() => null);
  const parsed = parseMeResponse(payload);
  if (!parsed) {
    throw new MeApiError(
      500,
      "INVALID_ME_RESPONSE",
      "Unable to load your account details right now.",
    );
  }

  return parsed;
}
