import {
  authenticatedFetch,
  toApiRequestError,
  type AuthenticatedApiContext,
} from "../../lib/authenticatedApi";
import type { FamilyNote } from "../../types/notes";

export type PersistedFamilyNote = {
  id: string;
  content: string;
  createdAt: string;
  updatedAt: string;
  completed: boolean;
  completedAt: string | null;
};

export type UpdateFamilyNoteInput = {
  content?: string;
  completed?: boolean;
};

export const LEGACY_NOTES_STORAGE_KEY = "babyos:family-notes";
export const MAX_NOTE_CONTENT_LENGTH = 2000;

function getMigrationMarkerKey(familyId: string, babyId: string): string {
  return `babyos:migrated-note-ids:${familyId}:${babyId}`;
}

export function readMigratedLegacyNoteIds(
  storage: Pick<Storage, "getItem">,
  familyId: string,
  babyId: string,
): number[] {
  try {
    const raw = storage.getItem(getMigrationMarkerKey(familyId, babyId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is number => typeof id === "number");
  } catch {
    return [];
  }
}

function saveMigratedLegacyNoteIds(
  storage: Pick<Storage, "setItem">,
  familyId: string,
  babyId: string,
  ids: number[],
) {
  storage.setItem(
    getMigrationMarkerKey(familyId, babyId),
    JSON.stringify(Array.from(new Set(ids))),
  );
}

export function getPendingLegacyNotes(
  legacyNotes: FamilyNote[],
  existingServerNotes: PersistedFamilyNote[],
  migratedIds: number[],
): FamilyNote[] {
  const migratedSet = new Set(migratedIds);
  const serverContentSet = new Set(
    existingServerNotes.map((note) => note.content.trim()),
  );

  return legacyNotes.filter((note) => {
    const trimmed = note.content.trim();
    if (!trimmed || trimmed.length > MAX_NOTE_CONTENT_LENGTH) {
      return false;
    }
    if (migratedSet.has(note.id)) {
      return false;
    }
    if (serverContentSet.has(trimmed)) {
      return false;
    }
    return true;
  });
}

export async function getFamilyNotes(
  auth: AuthenticatedApiContext,
  options?: { fetcher?: typeof fetch; signal?: AbortSignal },
): Promise<PersistedFamilyNote[]> {
  const response = await authenticatedFetch(
    auth,
    "/api/notes",
    { method: "GET", signal: options?.signal },
    options?.fetcher,
  );

  if (!response.ok) {
    throw await toApiRequestError(response, "Unable to fetch family notes.");
  }

  const data = (await response.json()) as { notes?: PersistedFamilyNote[] };
  if (!Array.isArray(data.notes)) {
    throw new Error("The server returned an invalid notes response.");
  }

  return data.notes;
}

export async function createFamilyNote(
  auth: AuthenticatedApiContext,
  content: string,
  options?: { fetcher?: typeof fetch },
): Promise<PersistedFamilyNote> {
  const response = await authenticatedFetch(
    auth,
    "/api/notes",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: content.trim() }),
    },
    options?.fetcher,
  );

  if (!response.ok) {
    throw await toApiRequestError(response, "Unable to save your note.");
  }

  const data = (await response.json()) as { note?: PersistedFamilyNote };
  if (!data.note?.id) {
    throw new Error("The server did not return the saved note.");
  }

  return data.note;
}

export async function updateFamilyNote(
  auth: AuthenticatedApiContext,
  noteId: string,
  updates: UpdateFamilyNoteInput,
  options?: { fetcher?: typeof fetch },
): Promise<PersistedFamilyNote> {
  const payload: UpdateFamilyNoteInput = {};
  if (updates.content !== undefined) {
    payload.content = updates.content.trim();
  }
  if (updates.completed !== undefined) {
    payload.completed = updates.completed;
  }

  const response = await authenticatedFetch(
    auth,
    `/api/notes/${encodeURIComponent(noteId)}`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
    options?.fetcher,
  );

  if (!response.ok) {
    throw await toApiRequestError(response, "Unable to update your note.");
  }

  const data = (await response.json()) as { note?: PersistedFamilyNote };
  if (!data.note?.id) {
    throw new Error("The server did not return the updated note.");
  }

  return data.note;
}

export async function deleteFamilyNote(
  auth: AuthenticatedApiContext,
  noteId: string,
  options?: { fetcher?: typeof fetch },
): Promise<string> {
  const response = await authenticatedFetch(
    auth,
    `/api/notes/${encodeURIComponent(noteId)}`,
    { method: "DELETE" },
    options?.fetcher,
  );

  if (!response.ok) {
    throw await toApiRequestError(response, "Unable to delete your note.");
  }

  const data = (await response.json()) as { deletedId?: string };
  if (!data.deletedId) {
    throw new Error("The server did not confirm the deleted note.");
  }

  return data.deletedId;
}

export type MigrateLegacyNotesResult = {
  migratedCount: number;
  skippedCount: number;
  failedCount: number;
  notes: PersistedFamilyNote[];
};

export async function migrateLegacyNotesToBackend(
  auth: AuthenticatedApiContext,
  legacyNotes: FamilyNote[],
  existingServerNotes: PersistedFamilyNote[],
  storage: Pick<Storage, "getItem" | "setItem">,
  options?: { fetcher?: typeof fetch },
): Promise<MigrateLegacyNotesResult> {
  const familyId = auth.familyId?.trim();
  const babyId = auth.babyId?.trim();
  if (!familyId || !babyId) {
    throw new Error("Please select a family and baby before importing notes.");
  }

  const migratedIds = readMigratedLegacyNoteIds(storage, familyId, babyId);
  const migratedSet = new Set(migratedIds);
  const serverContentSet = new Set(
    existingServerNotes.map((note) => note.content.trim()),
  );
  const nextNotes = [...existingServerNotes];
  const updatedMigratedIds = [...migratedIds];

  let migratedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;

  for (const legacyNote of legacyNotes) {
    const trimmed = legacyNote.content.trim();
    if (!trimmed || trimmed.length > MAX_NOTE_CONTENT_LENGTH) {
      skippedCount += 1;
      continue;
    }

    if (migratedSet.has(legacyNote.id) || serverContentSet.has(trimmed)) {
      if (!migratedSet.has(legacyNote.id)) {
        updatedMigratedIds.push(legacyNote.id);
        migratedSet.add(legacyNote.id);
      }
      skippedCount += 1;
      continue;
    }

    try {
      const saved = await createFamilyNote(auth, trimmed, {
        fetcher: options?.fetcher,
      });
      nextNotes.unshift(saved);
      serverContentSet.add(trimmed);
      updatedMigratedIds.push(legacyNote.id);
      migratedSet.add(legacyNote.id);
      migratedCount += 1;
      // Persist progress immediately after each successful note so a partial failure
      // never duplicates already-imported notes on retry. Original localStorage notes
      // are never removed.
      saveMigratedLegacyNoteIds(storage, familyId, babyId, updatedMigratedIds);
    } catch {
      failedCount += 1;
      break;
    }
  }

  saveMigratedLegacyNoteIds(storage, familyId, babyId, updatedMigratedIds);

  return {
    migratedCount,
    skippedCount,
    failedCount,
    notes: nextNotes,
  };
}
