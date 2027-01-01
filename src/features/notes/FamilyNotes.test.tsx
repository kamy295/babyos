import { createElement, type ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import FamilyNotes from "./FamilyNotes";
import {
  formatNoteTimestamp,
  INITIAL_FAMILY_NOTES_UI_STATE,
  isNoteEdited,
  partitionFamilyNotes,
  reduceFamilyNotesUI,
} from "./familyNotesState";
import type { PersistedFamilyNote } from "./notesApi";

const ACTIVE_NOTE: PersistedFamilyNote = {
  id: "11111111-1111-4111-8111-111111111111",
  content: "Pick up vitamin D drops",
  createdAt: "2026-12-30T06:00:00.000Z",
  updatedAt: "2026-12-30T06:00:00.000Z",
  completed: false,
  completedAt: null,
};

const EDITED_NOTE: PersistedFamilyNote = {
  id: "22222222-2222-4222-8222-222222222222",
  content: "Schedule 6-month checkup",
  createdAt: "2026-12-30T06:00:00.000Z",
  updatedAt: "2026-12-30T09:30:00.000Z",
  completed: false,
  completedAt: null,
};

const COMPLETED_NOTE: PersistedFamilyNote = {
  id: "33333333-3333-4333-8333-333333333333",
  content: "Sterilize bottles",
  createdAt: "2026-12-29T05:00:00.000Z",
  updatedAt: "2026-12-29T08:15:00.000Z",
  completed: true,
  completedAt: "2026-12-29T08:15:00.000Z",
};

const baseProps: ComponentProps<typeof FamilyNotes> = {
  notes: [],
  isLoading: false,
  error: "",
  onRetry: vi.fn(),
  pendingLegacyNotesCount: 0,
  isMigratingNotes: false,
  onImportLegacyNotes: vi.fn(),
  onCreateNote: vi.fn().mockResolvedValue(true),
  onUpdateNote: vi.fn().mockResolvedValue(true),
  onToggleNote: vi.fn().mockResolvedValue(true),
  onDeleteNote: vi.fn().mockResolvedValue(true),
};

describe("FamilyNotes rendering", () => {
  it("shows loading, load error with Retry, empty state, and character counter", () => {
    const loadingHtml = renderToStaticMarkup(
      createElement(FamilyNotes, { ...baseProps, isLoading: true }),
    );
    expect(loadingHtml).toContain("Loading notes...");
    expect(loadingHtml).toContain("0 / 2000");

    const errorHtml = renderToStaticMarkup(
      createElement(FamilyNotes, {
        ...baseProps,
        error: "Unable to fetch family notes.",
      }),
    );
    expect(errorHtml).toContain("Unable to fetch family notes.");
    expect(errorHtml).toContain("Retry");
    expect(errorHtml).not.toContain("No family notes saved yet.");

    const emptyHtml = renderToStaticMarkup(
      createElement(FamilyNotes, baseProps),
    );
    expect(emptyHtml).toContain("No family notes saved yet.");
  });

  it("renders legacy import banner when pendingLegacyNotesCount > 0", () => {
    const html = renderToStaticMarkup(
      createElement(FamilyNotes, {
        ...baseProps,
        pendingLegacyNotesCount: 3,
      }),
    );

    expect(html).toContain("3 saved local note(s) can be imported");
    expect(html).toContain("Import local notes");
  });

  it("shows active notes with Edited badge only when updatedAt differs from createdAt", () => {
    const html = renderToStaticMarkup(
      createElement(FamilyNotes, {
        ...baseProps,
        notes: [ACTIVE_NOTE, EDITED_NOTE],
      }),
    );

    expect(html).toContain("Pick up vitamin D drops");
    expect(html).toContain("Schedule 6-month checkup");
    expect(html.match(/Edited /g)).toHaveLength(1);
    expect(html).toContain(formatNoteTimestamp(EDITED_NOTE.updatedAt));
  });

  it("collapses Completed (n) by default and renders completed timestamps when expanded", () => {
    const collapsedHtml = renderToStaticMarkup(
      createElement(FamilyNotes, {
        ...baseProps,
        notes: [ACTIVE_NOTE, COMPLETED_NOTE],
      }),
    );

    expect(collapsedHtml).toContain("Pick up vitamin D drops");
    expect(collapsedHtml).toContain("Completed (1)");
    expect(collapsedHtml).toContain('aria-expanded="false"');
    expect(collapsedHtml).not.toContain("Sterilize bottles");

    const expandedHtml = renderToStaticMarkup(
      createElement(FamilyNotes, {
        ...baseProps,
        notes: [ACTIVE_NOTE, COMPLETED_NOTE],
        initialUIState: { isCompletedExpanded: true },
      }),
    );

    expect(expandedHtml).toContain('aria-expanded="true"');
    expect(expandedHtml).toContain("Sterilize bottles");
    expect(expandedHtml).toContain(
      `Completed ${formatNoteTimestamp(COMPLETED_NOTE.completedAt!)}`,
    );
  });

  it("renders inline edit form (Save/Cancel) and preserves edit error", () => {
    const html = renderToStaticMarkup(
      createElement(FamilyNotes, {
        ...baseProps,
        notes: [ACTIVE_NOTE],
        initialUIState: {
          editingId: ACTIVE_NOTE.id,
          editDraft: "Updated vitamin note",
          editError: "Save failed. Please retry.",
        },
      }),
    );

    expect(html).toContain("Updated vitamin note");
    expect(html).toContain("Save");
    expect(html).toContain("Cancel");
    expect(html).toContain("Save failed. Please retry.");
    expect(html).toContain("20 / 2000");
  });

  it("renders inline two-step Delete confirmation (Confirm/Cancel)", () => {
    const html = renderToStaticMarkup(
      createElement(FamilyNotes, {
        ...baseProps,
        notes: [ACTIVE_NOTE],
        initialUIState: { confirmDeleteId: ACTIVE_NOTE.id },
      }),
    );

    expect(html).toContain("Confirm");
    expect(html).toContain("Cancel");
  });
});

describe("familyNotesState helpers and reducer", () => {
  it("detects edits using parsed timestamps so equivalent ISO strings are not marked Edited", () => {
    expect(
      isNoteEdited({
        ...ACTIVE_NOTE,
        createdAt: "2026-12-30T06:00:00.000Z",
        updatedAt: "2026-12-30T06:00:00+00:00",
      }),
    ).toBe(false);
    expect(isNoteEdited(EDITED_NOTE)).toBe(true);
  });

  it("partitions notes into active and completed lists", () => {
    const { activeNotes, completedNotes } = partitionFamilyNotes([
      ACTIVE_NOTE,
      COMPLETED_NOTE,
    ]);
    expect(activeNotes.map((n) => n.id)).toEqual([ACTIVE_NOTE.id]);
    expect(completedNotes.map((n) => n.id)).toEqual([COMPLETED_NOTE.id]);
  });

  it("preserves draft text on create failure and clears on create success", () => {
    let state = INITIAL_FAMILY_NOTES_UI_STATE;
    state = reduceFamilyNotesUI(state, {
      type: "draft-changed",
      value: "Call pediatrician",
    });
    state = reduceFamilyNotesUI(state, { type: "create-started" });
    state = reduceFamilyNotesUI(state, {
      type: "create-failed",
      message: "Network error",
    });

    expect(state.draft).toBe("Call pediatrician");
    expect(state.createError).toBe("Network error");
    expect(state.isCreating).toBe(false);

    state = reduceFamilyNotesUI(state, { type: "create-succeeded" });
    expect(state.draft).toBe("");
    expect(state.createError).toBe("");
  });

  it("preserves edit draft on save failure and resets on cancel or success", () => {
    let state = INITIAL_FAMILY_NOTES_UI_STATE;
    state = reduceFamilyNotesUI(state, {
      type: "edit-started",
      id: ACTIVE_NOTE.id,
      content: ACTIVE_NOTE.content,
    });
    state = reduceFamilyNotesUI(state, {
      type: "edit-draft-changed",
      value: "Updated draft",
    });
    state = reduceFamilyNotesUI(state, {
      type: "edit-save-started",
      id: ACTIVE_NOTE.id,
    });
    state = reduceFamilyNotesUI(state, {
      type: "edit-save-failed",
      message: "Permission denied",
    });

    expect(state.editingId).toBe(ACTIVE_NOTE.id);
    expect(state.editDraft).toBe("Updated draft");
    expect(state.editError).toBe("Permission denied");
    expect(state.busyNoteId).toBeNull();

    state = reduceFamilyNotesUI(state, { type: "edit-cancelled" });
    expect(state.editingId).toBeNull();
    expect(state.editDraft).toBe("");
    expect(state.editError).toBe("");
  });

  it("handles mutual exclusion between edit and delete confirmation and toggles Completed section", () => {
    let state = INITIAL_FAMILY_NOTES_UI_STATE;
    expect(state.isCompletedExpanded).toBe(false);

    state = reduceFamilyNotesUI(state, {
      type: "edit-started",
      id: ACTIVE_NOTE.id,
      content: ACTIVE_NOTE.content,
    });
    state = reduceFamilyNotesUI(state, {
      type: "delete-confirm-requested",
      id: ACTIVE_NOTE.id,
    });
    expect(state.editingId).toBeNull();
    expect(state.confirmDeleteId).toBe(ACTIVE_NOTE.id);

    state = reduceFamilyNotesUI(state, {
      type: "note-action-failed",
      id: ACTIVE_NOTE.id,
      message: "Delete failed",
    });
    expect(state.confirmDeleteId).toBeNull();
    expect(state.actionError).toBe("Delete failed");
    expect(state.actionErrorNoteId).toBe(ACTIVE_NOTE.id);

    state = reduceFamilyNotesUI(state, { type: "completed-toggled" });
    expect(state.isCompletedExpanded).toBe(true);
  });
});
