import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserSupabaseClient } from "../lib/supabaseUser";
import type { AuthenticatedBabyContext } from "../middleware/babyContext";
import {
  createFamilyNote,
  deleteFamilyNote,
  getFamilyNotes,
  searchFamilyNotes,
  updateFamilyNote,
} from "./notes.repository";

const NOTE_ID = "11111111-1111-4111-8111-111111111111";
const NOTE_COLUMNS =
  "id, content, created_at, updated_at, completed, completed_at";

function createMockSupabase() {
  const state = {
    result: { data: [] as unknown, error: null as unknown },
  };

  const queryBuilder = {
    select: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    eq: vi.fn(),
    ilike: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    single: vi.fn(),
    maybeSingle: vi.fn(),
    then: (
      resolve: (value: unknown) => unknown,
      reject: (reason: unknown) => unknown,
    ) => Promise.resolve(state.result).then(resolve, reject),
  };

  const from = vi.fn(() => queryBuilder);
  queryBuilder.select.mockReturnValue(queryBuilder);
  queryBuilder.insert.mockReturnValue(queryBuilder);
  queryBuilder.update.mockReturnValue(queryBuilder);
  queryBuilder.delete.mockReturnValue(queryBuilder);
  queryBuilder.eq.mockReturnValue(queryBuilder);
  queryBuilder.ilike.mockReturnValue(queryBuilder);
  queryBuilder.order.mockReturnValue(queryBuilder);
  queryBuilder.limit.mockReturnValue(queryBuilder);
  queryBuilder.single.mockImplementation(() => Promise.resolve(state.result));
  queryBuilder.maybeSingle.mockImplementation(() =>
    Promise.resolve(state.result),
  );

  return {
    supabase: { from } as unknown as UserSupabaseClient,
    from,
    queryBuilder,
    setResult: (result: { data: unknown; error: unknown }) => {
      state.result = result;
    },
  };
}

function makeContext(
  supabase: UserSupabaseClient,
  overrides: Partial<AuthenticatedBabyContext> = {},
): AuthenticatedBabyContext {
  return {
    supabase,
    familyId: "family-a",
    babyId: "baby-a1",
    userId: "user-1",
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getFamilyNotes", () => {
  it("fetches notes scoped to the authenticated family and baby", async () => {
    const mock = createMockSupabase();
    mock.setResult({
      data: [
        {
          id: NOTE_ID,
          content: "Baby slept well",
          created_at: "2026-11-23T10:00:00.000Z",
          updated_at: "2026-11-23T10:00:00.000Z",
          completed: false,
          completed_at: null,
        },
      ],
      error: null,
    });

    await expect(getFamilyNotes(makeContext(mock.supabase))).resolves.toEqual([
      {
        id: NOTE_ID,
        content: "Baby slept well",
        createdAt: "2026-11-23T10:00:00.000Z",
        updatedAt: "2026-11-23T10:00:00.000Z",
        completed: false,
        completedAt: null,
      },
    ]);

    expect(mock.from).toHaveBeenCalledWith("family_notes");
    expect(mock.queryBuilder.select).toHaveBeenCalledWith(NOTE_COLUMNS);
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      1,
      "family_id",
      "family-a",
    );
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      2,
      "baby_id",
      "baby-a1",
    );
    expect(mock.queryBuilder.order).toHaveBeenCalledWith("created_at", {
      ascending: false,
    });
  });

  it("isolates queries across different families using each caller's client and scope", async () => {
    const mockA = createMockSupabase();
    const mockB = createMockSupabase();
    mockA.setResult({ data: [], error: null });
    mockB.setResult({ data: [], error: null });

    await getFamilyNotes(
      makeContext(mockA.supabase, { familyId: "family-a", babyId: "baby-a1" }),
    );
    await getFamilyNotes(
      makeContext(mockB.supabase, { familyId: "family-b", babyId: "baby-b1" }),
    );

    expect(mockA.queryBuilder.eq).toHaveBeenNthCalledWith(
      1,
      "family_id",
      "family-a",
    );
    expect(mockA.queryBuilder.eq).toHaveBeenNthCalledWith(
      2,
      "baby_id",
      "baby-a1",
    );
    expect(mockB.queryBuilder.eq).toHaveBeenNthCalledWith(
      1,
      "family_id",
      "family-b",
    );
    expect(mockB.queryBuilder.eq).toHaveBeenNthCalledWith(
      2,
      "baby_id",
      "baby-b1",
    );
  });

  it("returns an empty array when no notes exist", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: [], error: null });

    await expect(getFamilyNotes(makeContext(mock.supabase))).resolves.toEqual(
      [],
    );
  });

  it("throws when authenticated context is incomplete", async () => {
    const mock = createMockSupabase();

    await expect(
      getFamilyNotes(makeContext(mock.supabase, { babyId: "" })),
    ).rejects.toThrow(
      "Authenticated family, baby, and user context is required.",
    );

    expect(mock.from).not.toHaveBeenCalled();
  });

  it("throws when Supabase returns an error", async () => {
    const mock = createMockSupabase();
    const error = new Error("Database unavailable");
    mock.setResult({ data: null, error });

    await expect(getFamilyNotes(makeContext(mock.supabase))).rejects.toBe(
      error,
    );
  });
});

describe("createFamilyNote", () => {
  it("creates a note with verified family, baby, and created_by user ID", async () => {
    const mock = createMockSupabase();
    mock.setResult({
      data: {
        id: NOTE_ID,
        content: "Baby slept well",
        created_at: "2026-11-23T10:00:00.000Z",
        updated_at: "2026-11-23T10:00:00.000Z",
        completed: false,
        completed_at: null,
      },
      error: null,
    });

    await expect(
      createFamilyNote(makeContext(mock.supabase), {
        content: "Baby slept well",
      }),
    ).resolves.toEqual({
      id: NOTE_ID,
      content: "Baby slept well",
      createdAt: "2026-11-23T10:00:00.000Z",
      updatedAt: "2026-11-23T10:00:00.000Z",
      completed: false,
      completedAt: null,
    });

    expect(mock.from).toHaveBeenCalledWith("family_notes");
    expect(mock.queryBuilder.insert).toHaveBeenCalledWith({
      family_id: "family-a",
      baby_id: "baby-a1",
      created_by: "user-1",
      content: "Baby slept well",
    });
    expect(mock.queryBuilder.select).toHaveBeenCalledWith(NOTE_COLUMNS);
    expect(mock.queryBuilder.single).toHaveBeenCalledOnce();
  });

  it("throws when authenticated context is incomplete", async () => {
    const mock = createMockSupabase();

    await expect(
      createFamilyNote(makeContext(mock.supabase, { userId: "" }), {
        content: "Baby slept well",
      }),
    ).rejects.toThrow(
      "Authenticated family, baby, and user context is required.",
    );

    expect(mock.from).not.toHaveBeenCalled();
  });

  it("throws when Supabase returns an error", async () => {
    const mock = createMockSupabase();
    const error = new Error("Insert failed");
    mock.setResult({ data: null, error });

    await expect(
      createFamilyNote(makeContext(mock.supabase), {
        content: "Baby slept well",
      }),
    ).rejects.toBe(error);
  });
});

describe("updateFamilyNote", () => {
  it("updates content only and scopes by family, baby, and note ID", async () => {
    const mock = createMockSupabase();
    mock.setResult({
      data: {
        id: NOTE_ID,
        content: "Updated note",
        created_at: "2026-11-23T10:00:00.000Z",
        updated_at: "2026-11-23T11:00:00.000Z",
        completed: false,
        completed_at: null,
      },
      error: null,
    });

    await expect(
      updateFamilyNote(makeContext(mock.supabase), NOTE_ID, {
        content: "Updated note",
      }),
    ).resolves.toEqual({
      id: NOTE_ID,
      content: "Updated note",
      createdAt: "2026-11-23T10:00:00.000Z",
      updatedAt: "2026-11-23T11:00:00.000Z",
      completed: false,
      completedAt: null,
    });

    expect(mock.from).toHaveBeenCalledWith("family_notes");
    expect(mock.queryBuilder.update).toHaveBeenCalledWith({
      content: "Updated note",
    });
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      1,
      "family_id",
      "family-a",
    );
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      2,
      "baby_id",
      "baby-a1",
    );
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(3, "id", NOTE_ID);
    expect(mock.queryBuilder.select).toHaveBeenCalledWith(NOTE_COLUMNS);
    expect(mock.queryBuilder.maybeSingle).toHaveBeenCalledOnce();
  });

  it("updates completed status only without touching content", async () => {
    const mock = createMockSupabase();
    mock.setResult({
      data: {
        id: NOTE_ID,
        content: "Buy diapers",
        created_at: "2026-11-23T10:00:00.000Z",
        updated_at: "2026-11-23T12:00:00.000Z",
        completed: true,
        completed_at: "2026-11-23T12:00:00.000Z",
      },
      error: null,
    });

    const result = await updateFamilyNote(makeContext(mock.supabase), NOTE_ID, {
      completed: true,
    });

    expect(result).toEqual({
      id: NOTE_ID,
      content: "Buy diapers",
      createdAt: "2026-11-23T10:00:00.000Z",
      updatedAt: "2026-11-23T12:00:00.000Z",
      completed: true,
      completedAt: "2026-11-23T12:00:00.000Z",
    });
    expect(mock.queryBuilder.update).toHaveBeenCalledWith({ completed: true });
  });

  it("returns null when no row matches (missing or filtered out by RLS)", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: null, error: null });

    await expect(
      updateFamilyNote(makeContext(mock.supabase), NOTE_ID, {
        completed: true,
      }),
    ).resolves.toBeNull();
  });

  it("throws when authenticated context is incomplete", async () => {
    const mock = createMockSupabase();

    await expect(
      updateFamilyNote(makeContext(mock.supabase, { familyId: "" }), NOTE_ID, {
        content: "Nope",
      }),
    ).rejects.toThrow(
      "Authenticated family, baby, and user context is required.",
    );
    expect(mock.from).not.toHaveBeenCalled();
  });

  it("throws when Supabase returns an error", async () => {
    const mock = createMockSupabase();
    const error = new Error("Update failed");
    mock.setResult({ data: null, error });

    await expect(
      updateFamilyNote(makeContext(mock.supabase), NOTE_ID, {
        content: "Updated",
      }),
    ).rejects.toBe(error);
  });
});

describe("deleteFamilyNote", () => {
  it("deletes scoped by family, baby, and note ID and returns the deleted ID", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: { id: NOTE_ID }, error: null });

    await expect(
      deleteFamilyNote(makeContext(mock.supabase), NOTE_ID),
    ).resolves.toBe(NOTE_ID);

    expect(mock.from).toHaveBeenCalledWith("family_notes");
    expect(mock.queryBuilder.delete).toHaveBeenCalledOnce();
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      1,
      "family_id",
      "family-a",
    );
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(
      2,
      "baby_id",
      "baby-a1",
    );
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(3, "id", NOTE_ID);
    expect(mock.queryBuilder.select).toHaveBeenCalledWith("id");
    expect(mock.queryBuilder.maybeSingle).toHaveBeenCalledOnce();
  });

  it("returns null when no row matches (missing or filtered out by RLS)", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: null, error: null });

    await expect(
      deleteFamilyNote(makeContext(mock.supabase), NOTE_ID),
    ).resolves.toBeNull();
  });

  it("throws when authenticated context is incomplete", async () => {
    const mock = createMockSupabase();

    await expect(
      deleteFamilyNote(makeContext(mock.supabase, { babyId: "" }), NOTE_ID),
    ).rejects.toThrow(
      "Authenticated family, baby, and user context is required.",
    );
    expect(mock.from).not.toHaveBeenCalled();
  });

  it("throws when Supabase returns an error", async () => {
    const mock = createMockSupabase();
    const error = new Error("Delete failed");
    mock.setResult({ data: null, error });

    await expect(
      deleteFamilyNote(makeContext(mock.supabase), NOTE_ID),
    ).rejects.toBe(error);
  });
});

describe("searchFamilyNotes", () => {
  it("scopes by family and baby, escapes LIKE wildcards, sorts created_at DESC, and omits internal IDs", async () => {
    const mock = createMockSupabase();
    mock.setResult({
      data: [
        {
          content: "50% milk_feed",
          created_at: "2026-11-23T10:00:00.000Z",
          completed: false,
          completed_at: null,
        },
      ],
      error: null,
    });

    await expect(
      searchFamilyNotes(makeContext(mock.supabase), {
        query: "  50%_\\  ",
        limit: 15,
      }),
    ).resolves.toEqual([
      {
        content: "50% milk_feed",
        createdAt: "2026-11-23T10:00:00.000Z",
        completed: false,
        completedAt: null,
      },
    ]);

    const selected = String(mock.queryBuilder.select.mock.calls[0]?.[0]);
    expect(selected).not.toMatch(/\bid\b/);
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(1, "family_id", "family-a");
    expect(mock.queryBuilder.eq).toHaveBeenNthCalledWith(2, "baby_id", "baby-a1");
    expect(mock.queryBuilder.ilike).toHaveBeenCalledWith("content", "%50\\%\\_\\\\%");
    expect(mock.queryBuilder.order).toHaveBeenCalledWith("created_at", {
      ascending: false,
    });
    expect(mock.queryBuilder.limit).toHaveBeenCalledWith(15);
  });

  it("defaults limit to 20 and clamps above 50", async () => {
    const mock = createMockSupabase();
    mock.setResult({ data: [], error: null });

    await searchFamilyNotes(makeContext(mock.supabase));
    expect(mock.queryBuilder.limit).toHaveBeenLastCalledWith(20);
    expect(mock.queryBuilder.ilike).not.toHaveBeenCalled();

    await searchFamilyNotes(makeContext(mock.supabase), { limit: 100 });
    expect(mock.queryBuilder.limit).toHaveBeenLastCalledWith(50);
  });
});
