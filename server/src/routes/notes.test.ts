import type { User } from "@supabase/supabase-js";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserSupabaseClient } from "../lib/supabaseUser";

const { createFamilyNote, getFamilyNotes } = vi.hoisted(() => ({
  createFamilyNote: vi.fn(),
  getFamilyNotes: vi.fn(),
}));

vi.mock("../repositories/notes.repository.js", () => ({
  createFamilyNote,
  getFamilyNotes,
}));

import { createNotesRoutes } from "./notes";

type MockTableResult = { data: unknown; error: { message: string } | null };

function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: "user-1",
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-01-01T00:00:00.000Z",
    email: "parent@example.com",
    email_confirmed_at: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeFakeUserClient(options: {
  user?: User | null;
  memberships?: MockTableResult;
  families?: MockTableResult;
  babies?: MockTableResult;
} = {}) {
  const from = vi.fn((table: string) => {
    const result: MockTableResult =
      table === "family_members"
        ? (options.memberships ?? {
            data: [{ family_id: "fam-1", role: "owner" }],
            error: null,
          })
        : table === "families"
          ? (options.families ?? {
              data: [{ id: "fam-1", name: "Family One" }],
              error: null,
            })
          : (options.babies ?? {
              data: [{ id: "baby-1", name: "Aarav" }],
              error: null,
            });

    const query = {
      select: vi.fn(() => query),
      eq: vi.fn(() => query),
      in: vi.fn(() => query),
      then: (
        onFulfilled: (value: MockTableResult) => unknown,
        onRejected?: (reason: unknown) => unknown,
      ) => Promise.resolve(result).then(onFulfilled, onRejected),
    };
    return query;
  });

  return {
    auth: {
      getUser: vi.fn(async () => ({
        data: { user: options.user ?? makeUser() },
        error: null,
      })),
    },
    from,
  } as unknown as UserSupabaseClient;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("Notes routes auth, baby selection, and isolation", () => {
  it("returns 401 when Authorization header is missing", async () => {
    const client = makeFakeUserClient();
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const response = await app.request("/api/notes");
    expect(response.status).toBe(401);
    expect(getFamilyNotes).not.toHaveBeenCalled();
  });

  it("returns 403 NO_BABY_IN_FAMILY when active family has 0 babies", async () => {
    const client = makeFakeUserClient({
      babies: { data: [], error: null },
    });
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const response = await app.request("/api/notes", {
      headers: { Authorization: "Bearer valid-token" },
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "NO_BABY_IN_FAMILY",
        message: "Active family does not have any babies.",
      },
    });
    expect(getFamilyNotes).not.toHaveBeenCalled();
  });

  it("rejects mismatched X-Baby-Id for a single-baby family with 403", async () => {
    const client = makeFakeUserClient({
      babies: { data: [{ id: "baby-1", name: "Aarav" }], error: null },
    });
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const response = await app.request("/api/notes", {
      headers: {
        Authorization: "Bearer valid-token",
        "X-Baby-Id": "baby-foreign",
      },
    });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({
      error: {
        code: "BABY_ACCESS_DENIED",
        message: "You do not have access to the requested baby.",
      },
    });
    expect(getFamilyNotes).not.toHaveBeenCalled();
  });

  it("requires X-Baby-Id when multiple babies exist (409 missing, 403 foreign, 200 valid)", async () => {
    const client = makeFakeUserClient({
      babies: {
        data: [
          { id: "baby-1", name: "Aarav" },
          { id: "baby-2", name: "Meera" },
        ],
        error: null,
      },
    });
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );
    getFamilyNotes.mockResolvedValue([]);

    const missing = await app.request("/api/notes", {
      headers: { Authorization: "Bearer valid-token" },
    });
    expect(missing.status).toBe(409);
    await expect(missing.json()).resolves.toMatchObject({
      error: { code: "BABY_SELECTION_REQUIRED" },
    });

    const foreign = await app.request("/api/notes", {
      headers: {
        Authorization: "Bearer valid-token",
        "X-Baby-Id": "baby-other-family",
      },
    });
    expect(foreign.status).toBe(403);
    await expect(foreign.json()).resolves.toMatchObject({
      error: { code: "BABY_ACCESS_DENIED" },
    });

    const valid = await app.request("/api/notes", {
      headers: {
        Authorization: "Bearer valid-token",
        "X-Baby-Id": "baby-2",
      },
    });
    expect(valid.status).toBe(200);
    expect(getFamilyNotes).toHaveBeenCalledWith({
      supabase: client,
      familyId: "fam-1",
      babyId: "baby-2",
      userId: "user-1",
    });
  });

  it("passes verified context and ignores forged family/baby/creator fields on POST /api/notes", async () => {
    const client = makeFakeUserClient({
      user: makeUser({ id: "verified-user" }),
      memberships: {
        data: [
          { family_id: "fam-1", role: "owner" },
          { family_id: "fam-2", role: "member" },
        ],
        error: null,
      },
      families: {
        data: [
          { id: "fam-1", name: "Family One" },
          { id: "fam-2", name: "Family Two" },
        ],
        error: null,
      },
      babies: {
        data: [{ id: "baby-2a", name: "Riya" }],
        error: null,
      },
    });
    const saved = {
      id: "note-1",
      content: "Had a calm nap",
      createdAt: "2026-12-31T05:00:00.000Z",
    };
    createFamilyNote.mockResolvedValue(saved);

    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const response = await app.request("/api/notes", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-token",
        "X-Family-Id": "fam-2",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        content: "Had a calm nap",
        family_id: "fam-forged",
        baby_id: "baby-forged",
        created_by: "user-forged",
      }),
    });

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ note: saved });
    expect(createFamilyNote).toHaveBeenCalledWith(
      {
        supabase: client,
        familyId: "fam-2",
        babyId: "baby-2a",
        userId: "verified-user",
      },
      { content: "Had a calm nap" },
    );
  });

  it("rejects empty note content with 400 after authentication", async () => {
    const client = makeFakeUserClient();
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const response = await app.request("/api/notes", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content: "   " }),
    });

    expect(response.status).toBe(400);
    expect(createFamilyNote).not.toHaveBeenCalled();
  });

  it("sanitizes database error logs and keeps client error responses generic", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const sensitiveError = Object.assign(
      new Error("Sensitive note DB detail secret-token"),
      { code: "42501", details: "Private row data" },
    );
    getFamilyNotes.mockRejectedValue(sensitiveError);
    createFamilyNote.mockRejectedValue(sensitiveError);

    const client = makeFakeUserClient();
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const listResponse = await app.request("/api/notes", {
      headers: { Authorization: "Bearer valid-token" },
    });
    expect(listResponse.status).toBe(500);
    await expect(listResponse.json()).resolves.toEqual({
      error: "Unable to fetch family notes.",
    });

    const createResponse = await app.request("/api/notes", {
      method: "POST",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content: "Safe note" }),
    });
    expect(createResponse.status).toBe(500);
    await expect(createResponse.json()).resolves.toEqual({
      error: "Unable to save your note.",
    });

    expect(errorLog).toHaveBeenNthCalledWith(
      1,
      "Family notes database operation failed.",
      { operation: "list", diagnostic: "42501" },
    );
    expect(errorLog).toHaveBeenNthCalledWith(
      2,
      "Family notes database operation failed.",
      { operation: "create", diagnostic: "42501" },
    );
    const serializedLogs = JSON.stringify(errorLog.mock.calls);
    expect(serializedLogs).not.toContain("Sensitive note DB detail");
    expect(serializedLogs).not.toContain("Private row data");
    expect(serializedLogs).not.toContain("secret-token");
    errorLog.mockRestore();
  });
});
