import { beforeEach, describe, expect, it, vi } from "vitest";
import type { UserSupabaseClient } from "../lib/supabaseUser";
import type { AuthenticatedBabyContext } from "../middleware/babyContext";
import { createFamilyNote, getFamilyNotes } from "./notes.repository";

function createMockSupabase() {
  const state = {
    result: { data: [] as unknown, error: null as unknown },
  };

  const queryBuilder = {
    select: vi.fn(),
    insert: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    single: vi.fn(),
    then: (
      resolve: (value: unknown) => unknown,
      reject: (reason: unknown) => unknown,
    ) => Promise.resolve(state.result).then(resolve, reject),
  };

  const from = vi.fn(() => queryBuilder);
  queryBuilder.select.mockReturnValue(queryBuilder);
  queryBuilder.insert.mockReturnValue(queryBuilder);
  queryBuilder.eq.mockReturnValue(queryBuilder);
  queryBuilder.order.mockReturnValue(queryBuilder);
  queryBuilder.single.mockImplementation(() => Promise.resolve(state.result));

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
          id: "note-1",
          content: "Baby slept well",
          created_at: "2026-11-23T10:00:00.000Z",
        },
      ],
      error: null,
    });

    await expect(getFamilyNotes(makeContext(mock.supabase))).resolves.toEqual([
      {
        id: "note-1",
        content: "Baby slept well",
        createdAt: "2026-11-23T10:00:00.000Z",
      },
    ]);

    expect(mock.from).toHaveBeenCalledWith("family_notes");
    expect(mock.queryBuilder.select).toHaveBeenCalledWith(
      "id, content, created_at",
    );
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
        id: "note-1",
        content: "Baby slept well",
        created_at: "2026-11-23T10:00:00.000Z",
      },
      error: null,
    });

    await expect(
      createFamilyNote(makeContext(mock.supabase), {
        content: "Baby slept well",
      }),
    ).resolves.toEqual({
      id: "note-1",
      content: "Baby slept well",
      createdAt: "2026-11-23T10:00:00.000Z",
    });

    expect(mock.from).toHaveBeenCalledWith("family_notes");
    expect(mock.queryBuilder.insert).toHaveBeenCalledWith({
      family_id: "family-a",
      baby_id: "baby-a1",
      created_by: "user-1",
      content: "Baby slept well",
    });
    expect(mock.queryBuilder.select).toHaveBeenCalledWith(
      "id, content, created_at",
    );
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
