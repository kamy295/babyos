import type { User } from "@supabase/supabase-js";
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserSupabaseClient } from "../lib/supabaseUser";

const {
  createFamilyNote,
  deleteFamilyNote,
  getFamilyNotes,
  updateFamilyNote,
} = vi.hoisted(() => ({
  createFamilyNote: vi.fn(),
  deleteFamilyNote: vi.fn(),
  getFamilyNotes: vi.fn(),
  updateFamilyNote: vi.fn(),
}));

vi.mock("../repositories/notes.repository.js", () => ({
  createFamilyNote,
  deleteFamilyNote,
  getFamilyNotes,
  updateFamilyNote,
}));

import { createNotesRoutes } from "./notes";

const VALID_NOTE_ID = "11111111-1111-4111-8111-111111111111";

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
      id: VALID_NOTE_ID,
      content: "Had a calm nap",
      createdAt: "2026-12-31T05:00:00.000Z",
      updatedAt: "2026-12-31T05:00:00.000Z",
      completed: false,
      completedAt: null,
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

  it("updates a note with PATCH /api/notes/:id and returns updated record", async () => {
    const updated = {
      id: VALID_NOTE_ID,
      content: "Updated nap note",
      createdAt: "2026-12-31T05:00:00.000Z",
      updatedAt: "2026-12-31T06:00:00.000Z",
      completed: true,
      completedAt: "2026-12-31T06:00:00.000Z",
    };
    updateFamilyNote.mockResolvedValue(updated);
    const client = makeFakeUserClient();
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const response = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content: "  Updated nap note  ", completed: true }),
    });

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ note: updated });
    expect(updateFamilyNote).toHaveBeenCalledWith(
      {
        supabase: client,
        familyId: "fam-1",
        babyId: "baby-1",
        userId: "user-1",
      },
      VALID_NOTE_ID,
      { content: "Updated nap note", completed: true },
    );
  });

  it("rejects invalid UUID, empty payload, blank/overlong content, and forged fields on PATCH", async () => {
    const client = makeFakeUserClient();
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const invalidUuid = await app.request("/api/notes/123", {
      method: "PATCH",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ completed: true }),
    });
    expect(invalidUuid.status).toBe(400);

    const emptyBody = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    expect(emptyBody.status).toBe(400);

    const blankContent = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content: "   " }),
    });
    expect(blankContent.status).toBe(400);

    const overlongContent = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ content: "a".repeat(2001) }),
    });
    expect(overlongContent.status).toBe(400);

    const forgedField = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ completed: true, updated_at: "2020-01-01T00:00:00Z" }),
    });
    expect(forgedField.status).toBe(400);
    expect(updateFamilyNote).not.toHaveBeenCalled();
  });

  it("returns 404 when PATCH target is missing or filtered out by RLS", async () => {
    updateFamilyNote.mockResolvedValue(null);
    const client = makeFakeUserClient();
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const response = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ completed: true }),
    });

    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({
      error: "Note not found or you do not have permission to update it.",
    });
  });

  it("deletes a note with DELETE /api/notes/:id and handles invalid UUID, 404, and 401", async () => {
    deleteFamilyNote.mockResolvedValueOnce(VALID_NOTE_ID).mockResolvedValueOnce(null);
    const client = makeFakeUserClient();
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const unauth = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "DELETE",
    });
    expect(unauth.status).toBe(401);

    const invalidUuid = await app.request("/api/notes/not-a-uuid", {
      method: "DELETE",
      headers: { Authorization: "Bearer valid-token" },
    });
    expect(invalidUuid.status).toBe(400);

    const ok = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "DELETE",
      headers: { Authorization: "Bearer valid-token" },
    });
    expect(ok.status).toBe(200);
    await expect(ok.json()).resolves.toEqual({ deletedId: VALID_NOTE_ID });
    expect(deleteFamilyNote).toHaveBeenCalledWith(
      {
        supabase: client,
        familyId: "fam-1",
        babyId: "baby-1",
        userId: "user-1",
      },
      VALID_NOTE_ID,
    );

    const notFound = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "DELETE",
      headers: { Authorization: "Bearer valid-token" },
    });
    expect(notFound.status).toBe(404);
    await expect(notFound.json()).resolves.toEqual({
      error: "Note not found or you do not have permission to delete it.",
    });
  });

  it("sanitizes database error logs on PATCH and DELETE failures", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const sensitiveError = Object.assign(
      new Error("Sensitive mutation DB error"),
      { code: "23514" },
    );
    updateFamilyNote.mockRejectedValue(sensitiveError);
    deleteFamilyNote.mockRejectedValue(sensitiveError);

    const client = makeFakeUserClient();
    const app = new Hono().route(
      "/api/notes",
      createNotesRoutes({ createUserClient: () => client }),
    );

    const patchRes = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "PATCH",
      headers: {
        Authorization: "Bearer valid-token",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ completed: true }),
    });
    expect(patchRes.status).toBe(500);
    await expect(patchRes.json()).resolves.toEqual({
      error: "Unable to update your note.",
    });

    const deleteRes = await app.request(`/api/notes/${VALID_NOTE_ID}`, {
      method: "DELETE",
      headers: { Authorization: "Bearer valid-token" },
    });
    expect(deleteRes.status).toBe(500);
    await expect(deleteRes.json()).resolves.toEqual({
      error: "Unable to delete your note.",
    });

    expect(errorLog).toHaveBeenNthCalledWith(
      1,
      "Family notes database operation failed.",
      { operation: "update", diagnostic: "23514" },
    );
    expect(errorLog).toHaveBeenNthCalledWith(
      2,
      "Family notes database operation failed.",
      { operation: "delete", diagnostic: "23514" },
    );
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain(
      "Sensitive mutation DB error",
    );
    errorLog.mockRestore();
  });
});
