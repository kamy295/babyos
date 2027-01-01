import "./FamilyNotes.css";
import { useReducer, type FormEvent } from "react";
import { MAX_NOTE_CONTENT_LENGTH, type PersistedFamilyNote } from "./notesApi";
import {
  formatNoteTimestamp,
  INITIAL_FAMILY_NOTES_UI_STATE,
  isNoteEdited,
  partitionFamilyNotes,
  reduceFamilyNotesUI,
  type FamilyNotesUIState,
} from "./familyNotesState";

type FamilyNotesProps = {
  notes: PersistedFamilyNote[];
  isLoading: boolean;
  error: string;
  onRetry: () => void;
  pendingLegacyNotesCount: number;
  isMigratingNotes: boolean;
  onImportLegacyNotes: () => void;
  onCreateNote: (content: string) => Promise<boolean>;
  onUpdateNote: (id: string, content: string) => Promise<boolean>;
  onToggleNote: (id: string, completed: boolean) => Promise<boolean>;
  onDeleteNote: (id: string) => Promise<boolean>;
  initialUIState?: Partial<FamilyNotesUIState>;
};

function FamilyNotes({
  notes,
  isLoading,
  error,
  onRetry,
  pendingLegacyNotesCount,
  isMigratingNotes,
  onImportLegacyNotes,
  onCreateNote,
  onUpdateNote,
  onToggleNote,
  onDeleteNote,
  initialUIState,
}: FamilyNotesProps) {
  const [ui, dispatch] = useReducer(
    reduceFamilyNotesUI,
    initialUIState
      ? { ...INITIAL_FAMILY_NOTES_UI_STATE, ...initialUIState }
      : INITIAL_FAMILY_NOTES_UI_STATE,
  );

  const { activeNotes, completedNotes } = partitionFamilyNotes(notes);
  const trimmedDraft = ui.draft.trim();
  const isDraftNearLimit = ui.draft.length >= MAX_NOTE_CONTENT_LENGTH - 100;

  const handleCreateSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trimmedDraft || ui.isCreating) return;

    dispatch({ type: "create-started" });
    try {
      const applied = await onCreateNote(trimmedDraft);
      dispatch({ type: applied ? "create-succeeded" : "create-stale" });
    } catch (err) {
      dispatch({
        type: "create-failed",
        message:
          err instanceof Error ? err.message : "Unable to save your note.",
      });
    }
  };

  const handleEditSubmit = async (
    event: FormEvent<HTMLFormElement>,
    note: PersistedFamilyNote,
  ) => {
    event.preventDefault();
    const trimmed = ui.editDraft.trim();
    if (!trimmed || trimmed === note.content.trim() || ui.busyNoteId === note.id) {
      return;
    }

    dispatch({ type: "edit-save-started", id: note.id });
    try {
      const applied = await onUpdateNote(note.id, trimmed);
      dispatch({ type: applied ? "edit-save-succeeded" : "edit-save-stale" });
    } catch (err) {
      dispatch({
        type: "edit-save-failed",
        message:
          err instanceof Error ? err.message : "Unable to update your note.",
      });
    }
  };

  const handleToggle = async (note: PersistedFamilyNote) => {
    if (ui.busyNoteId === note.id) return;

    dispatch({ type: "note-action-started", id: note.id });
    try {
      const applied = await onToggleNote(note.id, !note.completed);
      dispatch({
        type: applied ? "note-action-succeeded" : "note-action-stale",
      });
    } catch (err) {
      dispatch({
        type: "note-action-failed",
        id: note.id,
        message:
          err instanceof Error ? err.message : "Unable to update your note.",
      });
    }
  };

  const handleDeleteConfirm = async (noteId: string) => {
    if (ui.busyNoteId === noteId) return;

    dispatch({ type: "note-action-started", id: noteId });
    try {
      const applied = await onDeleteNote(noteId);
      dispatch({
        type: applied ? "note-action-succeeded" : "note-action-stale",
      });
    } catch (err) {
      dispatch({
        type: "note-action-failed",
        id: noteId,
        message:
          err instanceof Error ? err.message : "Unable to delete your note.",
      });
    }
  };

  const renderNoteCard = (note: PersistedFamilyNote) => {
    const isEditing = ui.editingId === note.id;
    const isConfirmingDelete = ui.confirmDeleteId === note.id;
    const isBusy = ui.busyNoteId === note.id;
    const edited = isNoteEdited(note);
    const createdLabel = formatNoteTimestamp(note.createdAt);
    const updatedLabel = formatNoteTimestamp(note.updatedAt);
    const completedLabel = note.completedAt
      ? formatNoteTimestamp(note.completedAt)
      : "";
    const trimmedEdit = ui.editDraft.trim();
    const canSaveEdit =
      Boolean(trimmedEdit) && trimmedEdit !== note.content.trim() && !isBusy;
    const showNoteError =
      ui.actionError && ui.actionErrorNoteId === note.id && !isEditing;

    return (
      <li
        key={note.id}
        className={`family-note-card${note.completed ? " is-completed" : ""}`}
      >
        <div className="family-note-row">
          <input
            type="checkbox"
            className="family-note-checkbox"
            checked={note.completed}
            disabled={isBusy || isEditing}
            aria-label={
              note.completed
                ? "Mark note as active"
                : "Mark note as completed"
            }
            onChange={() => void handleToggle(note)}
          />

          <div className="family-note-body">
            {isEditing ? (
              <form
                className="family-note-edit-form"
                onSubmit={(event) => void handleEditSubmit(event, note)}
              >
                <label
                  htmlFor={`family-note-edit-${note.id}`}
                  className="family-notes-sr-only"
                >
                  Edit family note
                </label>
                <textarea
                  id={`family-note-edit-${note.id}`}
                  className="family-notes-textarea"
                  value={ui.editDraft}
                  onChange={(event) =>
                    dispatch({
                      type: "edit-draft-changed",
                      value: event.target.value,
                    })
                  }
                  maxLength={MAX_NOTE_CONTENT_LENGTH}
                  disabled={isBusy}
                />
                {ui.editError && (
                  <div className="family-notes-alert" role="alert">
                    <p>{ui.editError}</p>
                  </div>
                )}
                <div className="family-note-edit-footer">
                  <span
                    className={`family-notes-char-count${
                      ui.editDraft.length >= MAX_NOTE_CONTENT_LENGTH - 100
                        ? " is-near-limit"
                        : ""
                    }`}
                  >
                    {ui.editDraft.length} / {MAX_NOTE_CONTENT_LENGTH}
                  </span>
                  <div className="family-note-edit-actions">
                    <button
                      type="submit"
                      className="family-note-button family-note-button-primary"
                      disabled={!canSaveEdit}
                    >
                      {isBusy ? "Saving..." : "Save"}
                    </button>
                    <button
                      type="button"
                      className="family-note-button"
                      disabled={isBusy}
                      onClick={() => dispatch({ type: "edit-cancelled" })}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <>
                <p className="family-note-content">{note.content}</p>
                <div className="family-note-meta">
                  {createdLabel && <span>{createdLabel}</span>}
                  {edited && updatedLabel && (
                    <span className="family-note-meta-badge">
                      Edited {updatedLabel}
                    </span>
                  )}
                  {note.completed && completedLabel && (
                    <span className="family-note-meta-badge">
                      Completed {completedLabel}
                    </span>
                  )}
                </div>
              </>
            )}
          </div>

          {!isEditing && (
            <div className="family-note-actions">
              <button
                type="button"
                className="family-note-button"
                disabled={isBusy}
                onClick={() =>
                  dispatch({
                    type: "edit-started",
                    id: note.id,
                    content: note.content,
                  })
                }
              >
                Edit
              </button>
              {isConfirmingDelete ? (
                <div className="family-note-delete-confirm">
                  <button
                    type="button"
                    className="family-note-button family-note-button-danger"
                    disabled={isBusy}
                    onClick={() => void handleDeleteConfirm(note.id)}
                  >
                    {isBusy ? "Deleting..." : "Confirm"}
                  </button>
                  <button
                    type="button"
                    className="family-note-button"
                    disabled={isBusy}
                    onClick={() => dispatch({ type: "delete-cancelled" })}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  className="family-note-button family-note-button-danger"
                  disabled={isBusy}
                  onClick={() =>
                    dispatch({ type: "delete-confirm-requested", id: note.id })
                  }
                >
                  Delete
                </button>
              )}
            </div>
          )}
        </div>

        {showNoteError && (
          <div className="family-notes-alert" role="alert">
            <p>{ui.actionError}</p>
          </div>
        )}
      </li>
    );
  };

  return (
    <section
      id="notes"
      className="nav-section family-notes-section"
      aria-labelledby="family-notes-heading"
    >
      <div className="section-heading">
        <div>
          <h2 id="family-notes-heading">Family Notes</h2>
          <p>Saved notes for your selected baby.</p>
        </div>
      </div>

      {pendingLegacyNotesCount > 0 && (
        <div className="family-notes-banner" role="status">
          <p>
            {pendingLegacyNotesCount} saved local note(s) can be imported to
            your account. Original local notes will be preserved.
          </p>
          <button
            type="button"
            className="action-button"
            onClick={onImportLegacyNotes}
            disabled={isMigratingNotes}
          >
            {isMigratingNotes ? "Importing..." : "Import local notes"}
          </button>
        </div>
      )}

      <form
        className="family-notes-composer"
        onSubmit={(event) => void handleCreateSubmit(event)}
      >
        <label htmlFor="family-note-input">Add a family note</label>
        <textarea
          id="family-note-input"
          className="family-notes-textarea"
          value={ui.draft}
          onChange={(event) =>
            dispatch({ type: "draft-changed", value: event.target.value })
          }
          placeholder="Write a quick note, reminder, or observation for the family..."
          maxLength={MAX_NOTE_CONTENT_LENGTH}
          disabled={ui.isCreating}
        />
        {ui.createError && (
          <div className="family-notes-alert" role="alert">
            <p>{ui.createError}</p>
          </div>
        )}
        <div className="family-notes-composer-footer">
          <span
            className={`family-notes-char-count${
              isDraftNearLimit ? " is-near-limit" : ""
            }`}
          >
            {ui.draft.length} / {MAX_NOTE_CONTENT_LENGTH}
          </span>
          <button
            type="submit"
            className="action-button"
            disabled={!trimmedDraft || ui.isCreating}
          >
            {ui.isCreating ? "Saving..." : "Save note"}
          </button>
        </div>
      </form>

      {error && (
        <div className="family-notes-alert" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="action-button"
            onClick={onRetry}
            disabled={isLoading}
          >
            Retry
          </button>
        </div>
      )}

      {isLoading ? (
        <p className="family-notes-status" role="status">
          Loading notes...
        </p>
      ) : notes.length === 0 ? (
        !error && (
          <p className="family-notes-status">No family notes saved yet.</p>
        )
      ) : (
        <>
          {activeNotes.length > 0 ? (
            <ul className="family-notes-list">
              {activeNotes.map(renderNoteCard)}
            </ul>
          ) : (
            <p className="family-notes-status">All notes are completed.</p>
          )}

          {completedNotes.length > 0 && (
            <div className="family-notes-completed">
              <button
                type="button"
                className="family-notes-completed-toggle"
                aria-expanded={ui.isCompletedExpanded}
                aria-controls="family-notes-completed-list"
                onClick={() => dispatch({ type: "completed-toggled" })}
              >
                <span aria-hidden="true">
                  {ui.isCompletedExpanded ? "▾" : "▸"}
                </span>
                <span>Completed ({completedNotes.length})</span>
              </button>

              {ui.isCompletedExpanded && (
                <ul
                  id="family-notes-completed-list"
                  className="family-notes-list"
                >
                  {completedNotes.map(renderNoteCard)}
                </ul>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default FamilyNotes;
