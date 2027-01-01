import type { PersistedFamilyNote } from "./notesApi";

const IST_DATE_TIME_FORMATTER = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

export function formatNoteTimestamp(value: string): string {
  const timestamp = Date.parse(value);
  if (Number.isNaN(timestamp)) {
    return "";
  }
  return IST_DATE_TIME_FORMATTER.format(new Date(timestamp));
}

export function isNoteEdited(note: PersistedFamilyNote): boolean {
  const createdMs = Date.parse(note.createdAt);
  const updatedMs = Date.parse(note.updatedAt);

  if (!Number.isNaN(createdMs) && !Number.isNaN(updatedMs)) {
    return updatedMs !== createdMs;
  }

  return note.updatedAt !== note.createdAt;
}

export function partitionFamilyNotes(notes: PersistedFamilyNote[]): {
  activeNotes: PersistedFamilyNote[];
  completedNotes: PersistedFamilyNote[];
} {
  const activeNotes: PersistedFamilyNote[] = [];
  const completedNotes: PersistedFamilyNote[] = [];

  for (const note of notes) {
    if (note.completed) {
      completedNotes.push(note);
    } else {
      activeNotes.push(note);
    }
  }

  return { activeNotes, completedNotes };
}

export type FamilyNotesUIState = {
  draft: string;
  isCreating: boolean;
  createError: string;
  editingId: string | null;
  editDraft: string;
  editError: string;
  confirmDeleteId: string | null;
  busyNoteId: string | null;
  actionError: string;
  actionErrorNoteId: string | null;
  isCompletedExpanded: boolean;
};

export const INITIAL_FAMILY_NOTES_UI_STATE: FamilyNotesUIState = {
  draft: "",
  isCreating: false,
  createError: "",
  editingId: null,
  editDraft: "",
  editError: "",
  confirmDeleteId: null,
  busyNoteId: null,
  actionError: "",
  actionErrorNoteId: null,
  isCompletedExpanded: false,
};

export type FamilyNotesUIAction =
  | { type: "draft-changed"; value: string }
  | { type: "create-started" }
  | { type: "create-succeeded" }
  | { type: "create-stale" }
  | { type: "create-failed"; message: string }
  | { type: "edit-started"; id: string; content: string }
  | { type: "edit-draft-changed"; value: string }
  | { type: "edit-cancelled" }
  | { type: "edit-save-started"; id: string }
  | { type: "edit-save-succeeded" }
  | { type: "edit-save-stale" }
  | { type: "edit-save-failed"; message: string }
  | { type: "delete-confirm-requested"; id: string }
  | { type: "delete-cancelled" }
  | { type: "note-action-started"; id: string }
  | { type: "note-action-succeeded" }
  | { type: "note-action-stale" }
  | { type: "note-action-failed"; id: string; message: string }
  | { type: "completed-toggled" };

export function reduceFamilyNotesUI(
  state: FamilyNotesUIState,
  action: FamilyNotesUIAction,
): FamilyNotesUIState {
  switch (action.type) {
    case "draft-changed":
      return {
        ...state,
        draft: action.value,
        createError: state.createError ? "" : state.createError,
      };
    case "create-started":
      return { ...state, isCreating: true, createError: "" };
    case "create-succeeded":
      return { ...state, isCreating: false, draft: "", createError: "" };
    case "create-stale":
      return { ...state, isCreating: false };
    case "create-failed":
      return { ...state, isCreating: false, createError: action.message };
    case "edit-started":
      return {
        ...state,
        editingId: action.id,
        editDraft: action.content,
        editError: "",
        confirmDeleteId:
          state.confirmDeleteId === action.id ? null : state.confirmDeleteId,
        actionError:
          state.actionErrorNoteId === action.id ? "" : state.actionError,
        actionErrorNoteId:
          state.actionErrorNoteId === action.id
            ? null
            : state.actionErrorNoteId,
      };
    case "edit-draft-changed":
      return {
        ...state,
        editDraft: action.value,
        editError: state.editError ? "" : state.editError,
      };
    case "edit-cancelled":
      return { ...state, editingId: null, editDraft: "", editError: "" };
    case "edit-save-started":
      return { ...state, busyNoteId: action.id, editError: "" };
    case "edit-save-succeeded":
      return {
        ...state,
        busyNoteId: null,
        editingId: null,
        editDraft: "",
        editError: "",
      };
    case "edit-save-stale":
      return { ...state, busyNoteId: null };
    case "edit-save-failed":
      return { ...state, busyNoteId: null, editError: action.message };
    case "delete-confirm-requested":
      return {
        ...state,
        confirmDeleteId: action.id,
        editingId: state.editingId === action.id ? null : state.editingId,
        editDraft: state.editingId === action.id ? "" : state.editDraft,
        editError: state.editingId === action.id ? "" : state.editError,
        actionError:
          state.actionErrorNoteId === action.id ? "" : state.actionError,
        actionErrorNoteId:
          state.actionErrorNoteId === action.id
            ? null
            : state.actionErrorNoteId,
      };
    case "delete-cancelled":
      return { ...state, confirmDeleteId: null };
    case "note-action-started":
      return {
        ...state,
        busyNoteId: action.id,
        actionError:
          state.actionErrorNoteId === action.id ? "" : state.actionError,
        actionErrorNoteId:
          state.actionErrorNoteId === action.id
            ? null
            : state.actionErrorNoteId,
      };
    case "note-action-succeeded":
      return {
        ...state,
        busyNoteId: null,
        confirmDeleteId: null,
        actionError: "",
        actionErrorNoteId: null,
      };
    case "note-action-stale":
      return { ...state, busyNoteId: null };
    case "note-action-failed":
      return {
        ...state,
        busyNoteId: null,
        confirmDeleteId: null,
        actionError: action.message,
        actionErrorNoteId: action.id,
      };
    case "completed-toggled":
      return { ...state, isCompletedExpanded: !state.isCompletedExpanded };
  }
}
