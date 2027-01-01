import { describe, expect, it, vi } from "vitest";
import type { AuthenticatedApiContext } from "../../lib/authenticatedApi";
import type { FamilyNote } from "../../types/notes";
import {
  createFamilyNote,
  deleteFamilyNote,
  getFamilyNotes,
  getPendingLegacyNotes,
  LEGACY_NOTES_STORAGE_KEY,
  migrateLegacyNotesToBackend,
  readMigratedLegacyNoteIds,
  updateFamilyNote,
  type PersistedFamilyNote,
} from "./notesApi";

function makeNote(
  overrides: Partial<PersistedFamilyNote> & Pick<PersistedFamilyNote, "id" | "content" | "createdAt">,
): PersistedFamilyNote {
  return {
    updatedAt: overrides.createdAt,
    completed: false,
    completedAt: null,
    ...overrides,
  };
}

const auth: AuthenticatedApiContext = {
  getAccessToken: () => "jwt-token",
  familyId: "fam-1",
  babyId: "baby-1",
};

function createMemoryStorage(initial: Record<string, string> = {}) {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe("notesApi", () => {
  it("loads and creates notes with authenticated headers", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          notes: [
            makeNote({ id: "n1", content: "Slept calmly", createdAt: "2026-12-01T00:00:00.000Z" }),
          ],
        }),
      )
      .mockResolvedValueOnce(
        Response.json(
          {
            note: makeNote({
              id: "n2",
              content: "Drank milk",
              createdAt: "2026-12-01T01:00:00.000Z",
            }),
          },
          { status: 201 },
        ),
      );

    await expect(getFamilyNotes(auth, { fetcher })).resolves.toHaveLength(1);
    await expect(
      createFamilyNote(auth, "  Drank milk  ", { fetcher }),
    ).resolves.toMatchObject({ id: "n2", content: "Drank milk" });

    const getHeaders = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
    expect(getHeaders.get("Authorization")).toBe("Bearer jwt-token");
    expect(getHeaders.get("X-Family-Id")).toBe("fam-1");
    expect(getHeaders.get("X-Baby-Id")).toBe("baby-1");

    const postHeaders = new Headers(fetcher.mock.calls[1]?.[1]?.headers);
    expect(postHeaders.get("Content-Type")).toBe("application/json");
    expect(postHeaders.get("Authorization")).toBe("Bearer jwt-token");
    expect(postHeaders.get("X-Family-Id")).toBe("fam-1");
    expect(postHeaders.get("X-Baby-Id")).toBe("baby-1");
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({
      content: "Drank milk",
    });
  });

  it("normalizes structured middleware errors on notes failure", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: "FAMILY_ACCESS_DENIED",
            message: "You do not have access to the requested family.",
          },
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );

    await expect(getFamilyNotes(auth, { fetcher })).rejects.toMatchObject({
      status: 403,
      code: "FAMILY_ACCESS_DENIED",
      message: "You do not have access to the requested family.",
    });
  });

  it("updates and deletes notes with authenticated PATCH and DELETE requests", async () => {
    const noteId = "11111111-1111-4111-8111-111111111111";
    const updatedNote = makeNote({
      id: noteId,
      content: "Edited note",
      createdAt: "2026-12-01T00:00:00.000Z",
      updatedAt: "2026-12-01T02:00:00.000Z",
      completed: true,
      completedAt: "2026-12-01T02:00:00.000Z",
    });
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ note: updatedNote }))
      .mockResolvedValueOnce(Response.json({ deletedId: noteId }));

    await expect(
      updateFamilyNote(
        auth,
        noteId,
        { content: "  Edited note  ", completed: true },
        { fetcher },
      ),
    ).resolves.toEqual(updatedNote);

    await expect(
      deleteFamilyNote(auth, noteId, { fetcher }),
    ).resolves.toBe(noteId);

    expect(fetcher.mock.calls[0]?.[0]).toBe(`/api/notes/${noteId}`);
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("PATCH");
    expect(JSON.parse(String(fetcher.mock.calls[0]?.[1]?.body))).toEqual({
      content: "Edited note",
      completed: true,
    });
    const patchHeaders = new Headers(fetcher.mock.calls[0]?.[1]?.headers);
    expect(patchHeaders.get("Authorization")).toBe("Bearer jwt-token");
    expect(patchHeaders.get("X-Family-Id")).toBe("fam-1");
    expect(patchHeaders.get("X-Baby-Id")).toBe("baby-1");

    expect(fetcher.mock.calls[1]?.[0]).toBe(`/api/notes/${noteId}`);
    expect(fetcher.mock.calls[1]?.[1]?.method).toBe("DELETE");
  });

  it("throws normalized errors on failed PATCH and DELETE responses", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          { error: "Note not found or you do not have permission to update it." },
          { status: 404 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: "Note not found or you do not have permission to delete it." },
          { status: 404 },
        ),
      );

    await expect(
      updateFamilyNote(auth, "missing-id", { completed: true }, { fetcher }),
    ).rejects.toMatchObject({
      status: 404,
      message: "Note not found or you do not have permission to update it.",
    });

    await expect(
      deleteFamilyNote(auth, "missing-id", { fetcher }),
    ).rejects.toMatchObject({
      status: 404,
      message: "Note not found or you do not have permission to delete it.",
    });
  });
});

describe("legacy notes migration safety", () => {
  const legacyNotes: FamilyNote[] = [
    { id: 1, content: "Existing server note", category: "General", createdAt: "2026-11-01T00:00:00.000Z" },
    { id: 2, content: "First local note", category: "Sleep", createdAt: "2026-11-02T00:00:00.000Z" },
    { id: 3, content: "Second local note", category: "Feeding", createdAt: "2026-11-03T00:00:00.000Z" },
    { id: 4, content: "   ", category: "General", createdAt: "2026-11-04T00:00:00.000Z" },
  ];

  it("filters out blank, already-migrated, and duplicate-content legacy notes", () => {
    const pending = getPendingLegacyNotes(
      legacyNotes,
      [makeNote({ id: "s1", content: "Existing server note", createdAt: "2026-11-01T00:00:00.000Z" })],
      [2],
    );

    expect(pending.map((note) => note.id)).toEqual([3]);
  });

  it("preserves original localStorage notes and avoids duplicates on retry after partial failure", async () => {
    const originalSerialized = JSON.stringify(legacyNotes);
    const storage = createMemoryStorage({
      [LEGACY_NOTES_STORAGE_KEY]: originalSerialized,
    });

    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json(
          {
            note: makeNote({
              id: "srv-2",
              content: "First local note",
              createdAt: "2026-12-01T02:00:00.000Z",
            }),
          },
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: "AUTH_UNAVAILABLE", message: "Service unavailable" } },
          { status: 503 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          {
            note: makeNote({
              id: "srv-3",
              content: "Second local note",
              createdAt: "2026-12-01T03:00:00.000Z",
            }),
          },
          { status: 201 },
        ),
      );

    const firstAttempt = await migrateLegacyNotesToBackend(
      auth,
      legacyNotes,
      [makeNote({ id: "srv-1", content: "Existing server note", createdAt: "2026-11-01T00:00:00.000Z" })],
      storage,
      { fetcher },
    );

    expect(firstAttempt.migratedCount).toBe(1);
    expect(firstAttempt.failedCount).toBe(1);
    expect(storage.getItem(LEGACY_NOTES_STORAGE_KEY)).toBe(originalSerialized);
    expect(readMigratedLegacyNoteIds(storage, "fam-1", "baby-1")).toEqual([1, 2]);

    const retryAttempt = await migrateLegacyNotesToBackend(
      auth,
      legacyNotes,
      firstAttempt.notes,
      storage,
      { fetcher },
    );

    expect(retryAttempt.migratedCount).toBe(1);
    expect(retryAttempt.failedCount).toBe(0);
    expect(storage.getItem(LEGACY_NOTES_STORAGE_KEY)).toBe(originalSerialized);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
