export type AuthenticatedApiContext = {
  getAccessToken: () => string | null;
  familyId: string | null;
  babyId: string | null;
  onUnauthorized?: () => void;
};

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function getDefaultErrorMessage(status: number, fallback: string): string {
  if (status === 401) {
    return "Your session has expired. Please sign in again.";
  }
  if (status === 403) {
    return "You do not have permission to perform this action.";
  }
  if (status === 409) {
    return "This action conflicted with the current state. Please refresh and try again.";
  }
  if (status === 503) {
    return "The service is temporarily unavailable. Please try again.";
  }
  return fallback;
}

export async function readNormalizedApiError(
  response: Response,
  fallback: string,
): Promise<{ code: string; message: string }> {
  const defaultMessage = getDefaultErrorMessage(response.status, fallback);
  const body = (await response.text().catch(() => "")).trim();
  if (!body) {
    return { code: "API_ERROR", message: defaultMessage };
  }

  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  const looksLikeJson =
    contentType.includes("json") ||
    body.startsWith("{") ||
    body.startsWith("[");

  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed === "string" && parsed.trim()) {
      return { code: "API_ERROR", message: parsed.trim() };
    }

    if (isRecord(parsed)) {
      if (isRecord(parsed.error)) {
        const code =
          typeof parsed.error.code === "string" && parsed.error.code.trim()
            ? parsed.error.code.trim()
            : "API_ERROR";
        const message =
          typeof parsed.error.message === "string" &&
          parsed.error.message.trim()
            ? parsed.error.message.trim()
            : defaultMessage;
        return { code, message };
      }

      if (typeof parsed.error === "string" && parsed.error.trim()) {
        return { code: "API_ERROR", message: parsed.error.trim() };
      }

      if (typeof parsed.message === "string" && parsed.message.trim()) {
        return { code: "API_ERROR", message: parsed.message.trim() };
      }
    }

    return { code: "API_ERROR", message: defaultMessage };
  } catch {
    if (looksLikeJson) {
      return { code: "API_ERROR", message: defaultMessage };
    }
  }

  const looksLikeHtml =
    contentType.includes("text/html") || /^<[^>]+>/.test(body);
  return {
    code: "API_ERROR",
    message: looksLikeHtml ? defaultMessage : body,
  };
}

export function buildAuthenticatedHeaders(
  auth: AuthenticatedApiContext,
  extraHeaders?: Record<string, string>,
): Record<string, string> {
  const token = auth.getAccessToken()?.trim();
  if (!token) {
    auth.onUnauthorized?.();
    throw new ApiRequestError(
      401,
      "UNAUTHORIZED",
      "Your session has expired. Please sign in again.",
    );
  }

  const familyId = auth.familyId?.trim();
  if (!familyId) {
    throw new ApiRequestError(
      409,
      "FAMILY_SELECTION_REQUIRED",
      "Please select a family before continuing.",
    );
  }

  const babyId = auth.babyId?.trim();
  if (!babyId) {
    throw new ApiRequestError(
      409,
      "BABY_SELECTION_REQUIRED",
      "Please select a baby before continuing.",
    );
  }

  return {
    ...extraHeaders,
    Authorization: `Bearer ${token}`,
    "X-Family-Id": familyId,
    "X-Baby-Id": babyId,
  };
}

export async function authenticatedFetch(
  auth: AuthenticatedApiContext,
  url: string,
  init: RequestInit = {},
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  const headers = new Headers(init.headers);
  const authenticatedHeaders = buildAuthenticatedHeaders(auth);

  for (const [key, value] of Object.entries(authenticatedHeaders)) {
    headers.set(key, value);
  }

  const response = await fetcher(url, {
    ...init,
    headers,
  });

  if (response.status === 401) {
    auth.onUnauthorized?.();
  }

  return response;
}

export async function toApiRequestError(
  response: Response,
  fallback: string,
): Promise<ApiRequestError> {
  const { code, message } = await readNormalizedApiError(response, fallback);
  return new ApiRequestError(response.status, code, message);
}
