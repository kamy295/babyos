import "./App.css";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  type FamilyNote,
  type FamilyEvent,
  type NoteCategory,
} from "./types/notes";
import Timeline from "./features/timeline/Timeline";
import {
  createUnpaginatedEventsLoader,
  paginateTimelineEventsClientSide,
  type TimelinePagination,
} from "./features/timeline/timelineApi";
import { useAuthenticatedApiContext } from "./features/auth/useAuthenticatedApi";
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
} from "./features/notes/notesApi";
import FamilyNotes from "./features/notes/FamilyNotes";
import {
  getTimelineFallbackPage,
  INITIAL_TIMELINE_VIEW_STATE,
  reduceTimelineView,
} from "./features/timeline/timelineState";
import QuickCapture from "./features/capture/QuickCapture";
import TaskManager from "./features/tasks/TaskManager";
import { type Task, type TaskFilter } from "./types/tasks";
import {
  createTask as createPersistedTask,
  deleteTask as deletePersistedTask,
  getTasks,
  importLegacyTaskBatch,
  updateTask as updatePersistedTask,
} from "./features/tasks/taskApi";
import {
  mergeLegacyTasks,
  getLegacyTaskSourceId,
  migrateLegacyTasks,
  readLegacyTasks,
} from "./features/tasks/taskMigration";
import AskBabyOS from "./features/ask/AskBabyOS";
import SleepTracker from "./features/sleep/SleepTracker";
import { createSleepEventsLoader } from "./features/sleep/sleepEventsApi";
import {
  processQuickCapture,
  saveQuickCapture,
  updateQuickCaptureDraftEvent,
  type QuickCaptureDraftField,
  type QuickCaptureDraftFieldValue,
  type QuickCaptureDraftEvent,
} from "./features/capture/quickCaptureApi";
import ToastContainer from "./components/notifications/ToastContainer";
import { useNotification } from "./components/notifications/useNotification";
import EditEventDrawer, {
  type EventUpdates,
} from "./features/timeline/EditEventDrawer";
import {
  deleteEventRequest,
  updateEventRequest,
} from "./features/timeline/eventMutationApi";
import {
  createSleepEvent,
  completeSleepEvent,
} from "./features/sleep/sleepApi";
import {
  getTodaySleepDuration,
  mapSleepEventsToSessions,
} from "./features/sleep/sleepUtils";

import {
  createScopeKey,
  isMatchingScope,
  shouldApplyScopedResult,
  shouldShowProductionUnavailableFeatures,
} from "./lib/scopedState";

const STORAGE_KEY = LEGACY_NOTES_STORAGE_KEY;
type Theme = "light" | "dark";

const THEME_STORAGE_KEY = "babyos:theme";
const SHOW_DEV_ONLY_FEATURES = shouldShowProductionUnavailableFeatures();
const EMPTY_PERSISTED_NOTES: PersistedFamilyNote[] = [];
const EMPTY_FAMILY_EVENTS: FamilyEvent[] = [];
const EMPTY_API_EVENTS: ApiEvent[] = [];
const EMPTY_TASKS: Task[] = [];

type ApiEvent = {
  id: string;
  source_note_id: string;
  is_tracker_session: boolean;
  content: string;
  category: NoteCategory;
  event_date: string | null;
  end_date: string | null;
  start_time: string | null;
  end_time: string | null;
  quantity: number | null;
  unit: string | null;
  duration_minutes: number | null;
  media_url?: string | null;
  recorded_at: string;
  created_at: string;
};

function mapApiEvent(event: ApiEvent): FamilyEvent {
  return {
    id: event.id,
    sourceNoteId: event.source_note_id,
    isTrackerSession: event.is_tracker_session,
    content: event.content,
    category: event.category,
    eventDate: event.event_date,
    endDate: event.end_date,
    startTime: event.start_time,
    endTime: event.end_time,
    quantity: event.quantity,
    unit: event.unit,
    durationMinutes: event.duration_minutes,
    mediaUrl: event.media_url ?? null,
    recordedAt: event.recorded_at,
    createdAt: event.created_at,
  };
}

function isFamilyNote(value: unknown): value is FamilyNote {
  if (typeof value !== "object" || value === null) {
    return false;
  }

  const note = value as Record<string, unknown>;

  return (
    typeof note.id === "number" &&
    typeof note.content === "string" &&
    typeof note.category === "string" &&
    ["General", "Sleep", "Feeding", "Activity", "Health", "Milestone"].includes(
      note.category,
    ) &&
    typeof note.createdAt === "string"
  );
}

function loadSavedNotes(): FamilyNote[] {
  try {
    const storedNotes = localStorage.getItem(STORAGE_KEY);

    if (!storedNotes) return [];

    const parsedNotes: unknown = JSON.parse(storedNotes);

    if (!Array.isArray(parsedNotes)) return [];

    return parsedNotes.filter(isFamilyNote);
  } catch {
    return [];
  }
}

function formatSleepDuration(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;

  if (hours === 0 && minutes === 0) return "0m";
  if (hours === 0) return `${minutes}m`;
  if (minutes === 0) return `${hours}h`;

  return `${hours}h ${minutes}m`;
}

function loadSavedTheme(): Theme {
  try {
    return localStorage.getItem(THEME_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

function App() {
  const apiAuth = useAuthenticatedApiContext();
  const activeScopeKey = createScopeKey(apiAuth.familyId, apiAuth.babyId);
  const activeScopeKeyRef = useRef(activeScopeKey);
  useLayoutEffect(() => {
    activeScopeKeyRef.current = activeScopeKey;
  }, [activeScopeKey]);

  const [theme, setTheme] = useState<Theme>(loadSavedTheme);
  const [noteInput, setNoteInput] = useState("");
  const [draftOriginalNote, setDraftOriginalNote] = useState("");
  const [isSavingCapture, setIsSavingCapture] = useState(false);
  const [draftEvents, setDraftEvents] = useState<QuickCaptureDraftEvent[]>([]);
  const [isProcessingCapture, setIsProcessingCapture] = useState(false);
  const [captureError, setCaptureError] = useState("");
  const [legacyNotes] = useState<FamilyNote[]>(loadSavedNotes);
  const [notesState, setNotesState] = useState<{
    scopeKey: string;
    notes: PersistedFamilyNote[];
    status: "loading" | "success" | "error";
    error: string;
  } | null>(null);
  const currentNotesState = isMatchingScope(notesState, activeScopeKey)
    ? notesState
    : null;
  const persistedNotes = currentNotesState?.notes ?? EMPTY_PERSISTED_NOTES;
  const isLoadingNotes =
    !currentNotesState || currentNotesState.status === "loading";
  const notesError =
    currentNotesState?.status === "error" ? currentNotesState.error : "";
  const [isMigratingNotes, setIsMigratingNotes] = useState(false);
  const [notesMigrationVersion, setNotesMigrationVersion] = useState(0);
  const notesAbortRef = useRef<AbortController | null>(null);
  const [timelineView, dispatchTimelineView] = useReducer(
    reduceTimelineView,
    INITIAL_TIMELINE_VIEW_STATE,
  );
  const {
    category: activeFilter,
    page: timelinePage,
    pageSize: timelinePageSize,
    refreshVersion: timelineRefreshVersion,
  } = timelineView;

  const [tasksState, setTasksState] = useState<{
    scopeKey: string;
    tasks: Task[];
    loading: boolean;
    ready: boolean;
    error: string;
  } | null>(null);
  const currentTasksState = isMatchingScope(tasksState, activeScopeKey)
    ? tasksState
    : null;
  const tasks = currentTasksState?.tasks ?? EMPTY_TASKS;
  const isLoadingTasks = !currentTasksState || currentTasksState.loading;
  const areTasksReady = currentTasksState?.ready ?? false;
  const tasksError = currentTasksState?.error ?? "";
  const [isSavingTask, setIsSavingTask] = useState(false);
  const taskMutationInProgress = useRef(false);
  const [taskTitle, setTaskTitle] = useState("");
  const [taskDueDate, setTaskDueDate] = useState("");
  const [activeTaskFilter, setActiveTaskFilter] = useState<TaskFilter>("All");
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editTaskTitle, setEditTaskTitle] = useState("");
  const [editTaskDueDate, setEditTaskDueDate] = useState("");

  const [sleepEventsState, setSleepEventsState] = useState<{
    scopeKey: string;
    events: FamilyEvent[];
    loaded: boolean;
    loading: boolean;
    error: string;
  } | null>(null);
  const currentSleepState = isMatchingScope(sleepEventsState, activeScopeKey)
    ? sleepEventsState
    : null;
  const events = currentSleepState?.events ?? EMPTY_FAMILY_EVENTS;
  const areEventsLoaded = currentSleepState?.loaded ?? false;
  const isLoadingSleepEvents = !currentSleepState || currentSleepState.loading;
  const sleepEventsError = currentSleepState?.error ?? "";
  const sleepEventsLoader = useRef(createSleepEventsLoader<ApiEvent>());
  const sleepEventsAbortRef = useRef<AbortController | null>(null);

  const [timelineState, setTimelineState] = useState<{
    scopeKey: string;
    refreshVersion: number;
    events: ApiEvent[];
    status: "success" | "error";
    message?: string;
  } | null>(null);
  const unpaginatedEventsLoader = useRef(createUnpaginatedEventsLoader());
  const isMatchingTimelineScope = isMatchingScope(
    timelineState,
    activeScopeKey,
  );
  const allTimelineEvents = isMatchingTimelineScope
    ? timelineState.events
    : EMPTY_API_EVENTS;
  const isLoadingTimeline =
    !isMatchingTimelineScope ||
    timelineState.refreshVersion !== timelineRefreshVersion;
  const timelineError =
    isMatchingTimelineScope &&
    timelineState.refreshVersion === timelineRefreshVersion &&
    timelineState.status === "error"
      ? (timelineState.message ?? "Unable to load timeline events.")
      : "";
  const allEventsCount = allTimelineEvents.length;
  const rawTimelinePage = useMemo(
    () =>
      paginateTimelineEventsClientSide(
        allTimelineEvents,
        timelinePage,
        timelinePageSize,
        activeFilter,
      ),
    [allTimelineEvents, timelinePage, timelinePageSize, activeFilter],
  );
  const fallbackTimelinePage = getTimelineFallbackPage(
    timelinePage,
    rawTimelinePage.pagination.totalPages,
    rawTimelinePage.pagination.totalRecords,
    rawTimelinePage.events.length,
  );
  const effectiveTimelinePage =
    fallbackTimelinePage !== null
      ? paginateTimelineEventsClientSide(
          allTimelineEvents,
          fallbackTimelinePage,
          timelinePageSize,
          activeFilter,
        )
      : rawTimelinePage;
  const timelineEvents = useMemo(
    () => effectiveTimelinePage.events.map(mapApiEvent),
    [effectiveTimelinePage.events],
  );
  const timelinePagination: TimelinePagination =
    effectiveTimelinePage.pagination;

  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);
  const [editingEventState, setEditingEventState] = useState<{
    scopeKey: string;
    event: FamilyEvent;
  } | null>(null);
  const editingEvent = isMatchingScope(editingEventState, activeScopeKey)
    ? editingEventState.event
    : null;
  const setEditingEvent = useCallback((event: FamilyEvent | null) => {
    setEditingEventState(
      event ? { scopeKey: activeScopeKeyRef.current, event } : null,
    );
  }, []);
  const [isSavingEvent, setIsSavingEvent] = useState(false);

  const [isSleepActionInProgress, setIsSleepActionInProgress] = useState(false);
  const sleepActionInProgress = useRef(false);

  const sleepSessions = mapSleepEventsToSessions(events);

  const refreshTimeline = useCallback(() => {
    dispatchTimelineView({ type: "refresh" });
  }, []);

  const todaySleepMinutes = getTodaySleepDuration(sleepSessions);
  const { notify } = useNotification();

  const loadTasks = useCallback(async () => {
    if (!SHOW_DEV_ONLY_FEATURES) return;
    const requestScopeKey = activeScopeKey;
    setTasksState((previous) => ({
      scopeKey: requestScopeKey,
      tasks: isMatchingScope(previous, requestScopeKey)
        ? previous.tasks
        : EMPTY_TASKS,
      loading: true,
      ready: false,
      error: "",
    }));
    let serverTasks: Task[] = [];

    try {
      serverTasks = await getTasks();
      const migration = await migrateLegacyTasks(
        localStorage,
        importLegacyTaskBatch,
        getTasks,
      );

      if (migration.status === "imported") {
        serverTasks = migration.tasks;
      }

      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }

      setTasksState({
        scopeKey: requestScopeKey,
        tasks: serverTasks,
        loading: false,
        ready: true,
        error: "",
      });
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }

      let fallbackTasks = serverTasks;
      try {
        fallbackTasks = mergeLegacyTasks(
          serverTasks,
          readLegacyTasks(localStorage),
          getLegacyTaskSourceId(localStorage),
        );
      } catch {
        // Keep any successfully loaded server tasks and preserve unreadable local data.
      }
      setTasksState({
        scopeKey: requestScopeKey,
        tasks: fallbackTasks,
        loading: false,
        ready: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to load or migrate saved tasks.",
      });
    }
  }, [activeScopeKey]);

  const activeSleepSession = sleepSessions.find(
    (session) => session.endTime === null,
  );

  const handleAddNote = async () => {
    const trimmedNote = noteInput.trim();

    if (!trimmedNote || isProcessingCapture) return;

    setIsProcessingCapture(true);
    setCaptureError("");
    setDraftEvents([]);

    try {
      const events = await processQuickCapture(trimmedNote);

      setDraftOriginalNote(trimmedNote);
      setDraftEvents(events.map((event) => ({ ...event, mediaUrl: null })));
      setNoteInput("");
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again.";

      setCaptureError(message);

      notify({
        type: "error",
        title: "AI processing failed",
        message,
      });
    } finally {
      setIsProcessingCapture(false);
    }
  };

  const handleConfirmNote = async () => {
    if (!draftOriginalNote || draftEvents.length === 0 || isSavingCapture) {
      return;
    }

    setIsSavingCapture(true);
    setCaptureError("");

    try {
      await saveQuickCapture(draftOriginalNote, draftEvents);

      await fetchEvents();
      refreshTimeline();

      setDraftEvents([]);
      setDraftOriginalNote("");

      notify({
        type: "success",
        title: "Capture saved successfully",
        message: "Your baby's moments have been added to the timeline.",
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to save your capture. Please try again.";

      setCaptureError(message);

      notify({
        type: "error",
        title: "Unable to save capture",
        message,
      });
    } finally {
      setIsSavingCapture(false);
    }
  };

  const handleDiscardDraft = () => {
    setDraftEvents([]);
    setDraftOriginalNote("");
    setCaptureError("");
  };

  const handleUpdateDraftEvent = (
    index: number,
    field: QuickCaptureDraftField,
    value: QuickCaptureDraftFieldValue,
  ) => {
    setDraftEvents((previousEvents) =>
      updateQuickCaptureDraftEvent(previousEvents, index, field, value),
    );
  };

  const handleDeleteEvent = async (eventId: string) => {
    const requestScopeKey = activeScopeKey;
    setDeletingEventId(eventId);

    try {
      await deleteEventRequest(eventId, apiAuth);
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }

      await fetchEvents();
      refreshTimeline();

      notify({
        type: "success",
        title: "Event deleted successfully",
        message: "Your timeline has been updated.",
      });
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      notify({
        type: "error",
        title: "Unable to delete event",
        message:
          error instanceof Error
            ? error.message
            : "Something went wrong. Please try again.",
      });
    } finally {
      setDeletingEventId(null);
    }
  };

  const handleSaveEvent = async (eventId: string, updates: EventUpdates) => {
    if (isSavingEvent) return;
    const requestScopeKey = activeScopeKey;

    setIsSavingEvent(true);

    try {
      await updateEventRequest(eventId, updates, apiAuth);
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }

      await fetchEvents();
      refreshTimeline();
      setEditingEvent(null);

      notify({
        type: "success",
        title: "Event updated successfully",
        message: "Your timeline has been updated.",
      });
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      notify({
        type: "error",
        title: "Unable to update event",
        message:
          error instanceof Error
            ? error.message
            : "Something went wrong. Please try again.",
      });
    } finally {
      setIsSavingEvent(false);
    }
  };

  const setTasksError = useCallback(
    (error: string, expectedScopeKey = activeScopeKeyRef.current) => {
      if (
        !shouldApplyScopedResult(expectedScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      setTasksState((previous) =>
        isMatchingScope(previous, expectedScopeKey)
          ? { ...previous, error }
          : {
              scopeKey: expectedScopeKey,
              tasks: EMPTY_TASKS,
              loading: false,
              ready: false,
              error,
            },
      );
    },
    [],
  );

  const setTasks = useCallback(
    (updater: (previous: Task[]) => Task[], expectedScopeKey: string) => {
      if (
        !shouldApplyScopedResult(expectedScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      setTasksState((previous) =>
        isMatchingScope(previous, expectedScopeKey)
          ? { ...previous, tasks: updater(previous.tasks) }
          : previous,
      );
    },
    [],
  );

  const beginTaskMutation = (requestScopeKey: string) => {
    if (!areTasksReady || taskMutationInProgress.current) return false;
    taskMutationInProgress.current = true;
    setIsSavingTask(true);
    setTasksError("", requestScopeKey);
    return true;
  };

  const endTaskMutation = () => {
    taskMutationInProgress.current = false;
    setIsSavingTask(false);
  };

  const handleAddTask = async () => {
    const trimmedTitle = taskTitle.trim();
    const requestScopeKey = activeScopeKey;

    if (!trimmedTitle) return;
    if (!beginTaskMutation(requestScopeKey)) return;

    try {
      const createdTask = await createPersistedTask({
        title: trimmedTitle,
        dueDate: taskDueDate || null,
      });
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      setTasks(
        (previousTasks) => [createdTask, ...previousTasks],
        requestScopeKey,
      );
      setTaskTitle("");
      setTaskDueDate("");
      notify({
        type: "success",
        title: "Task created successfully",
        message: "Your new task has been added.",
      });
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      const message =
        error instanceof Error ? error.message : "Unable to save the task.";
      setTasksError(message, requestScopeKey);
      notify({ type: "error", title: "Unable to save task", message });
    } finally {
      endTaskMutation();
    }
  };

  const handleToggleTask = async (id: string) => {
    const task = tasks.find((item) => item.id === id);
    const requestScopeKey = activeScopeKey;

    if (!task || !beginTaskMutation(requestScopeKey)) return;

    const isCompleting = !task.completed;

    try {
      const updatedTask = await updatePersistedTask(id, {
        completed: isCompleting,
      });
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      setTasks(
        (previousTasks) =>
          previousTasks.map((item) => (item.id === id ? updatedTask : item)),
        requestScopeKey,
      );
      notify({
        type: "success",
        title: isCompleting ? "Task completed" : "Task reopened",
        message: isCompleting
          ? `"${task.title}" has been marked as complete.`
          : `"${task.title}" has been moved back to pending.`,
      });
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      const message =
        error instanceof Error ? error.message : "Unable to update the task.";
      setTasksError(message, requestScopeKey);
      notify({ type: "error", title: "Unable to update task", message });
    } finally {
      endTaskMutation();
    }
  };

  const handleEditTask = (task: Task) => {
    setEditingTaskId(task.id);
    setEditTaskTitle(task.title);
    setEditTaskDueDate(task.dueDate);
  };

  const handleSaveTaskEdit = async () => {
    const requestScopeKey = activeScopeKey;
    if (!editTaskTitle.trim() || editingTaskId === null) return;
    if (!beginTaskMutation(requestScopeKey)) return;

    try {
      const targetTaskId = editingTaskId;
      const updatedTask = await updatePersistedTask(targetTaskId, {
        title: editTaskTitle.trim(),
        dueDate: editTaskDueDate || null,
      });
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      setTasks(
        (previousTasks) =>
          previousTasks.map((task) =>
            task.id === targetTaskId ? updatedTask : task,
          ),
        requestScopeKey,
      );
      setEditingTaskId(null);
      setEditTaskTitle("");
      setEditTaskDueDate("");
      notify({
        type: "success",
        title: "Task updated successfully",
        message: "Your task details have been saved.",
      });
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      const message =
        error instanceof Error ? error.message : "Unable to update the task.";
      setTasksError(message, requestScopeKey);
      notify({ type: "error", title: "Unable to update task", message });
    } finally {
      endTaskMutation();
    }
  };

  const handleDeleteTask = async (id: string) => {
    const task = tasks.find((item) => item.id === id);
    const requestScopeKey = activeScopeKey;

    if (!task || !beginTaskMutation(requestScopeKey)) return;

    try {
      await deletePersistedTask(id);
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      setTasks(
        (previousTasks) => previousTasks.filter((item) => item.id !== id),
        requestScopeKey,
      );
      if (editingTaskId === id) setEditingTaskId(null);
      notify({
        type: "success",
        title: "Task deleted successfully",
        message: `"${task.title}" has been removed.`,
      });
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      const message =
        error instanceof Error ? error.message : "Unable to delete the task.";
      setTasksError(message, requestScopeKey);
      notify({ type: "error", title: "Unable to delete task", message });
    } finally {
      endTaskMutation();
    }
  };

  const pendingTasksCount = tasks.filter((task) => !task.completed).length;

  const handleStartSleep = async () => {
    if (sleepActionInProgress.current || activeSleepSession) return;
    const requestScopeKey = activeScopeKey;

    sleepActionInProgress.current = true;
    setIsSleepActionInProgress(true);

    try {
      await createSleepEvent(apiAuth, new Date().toISOString());
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      await fetchEvents();
      refreshTimeline();

      notify({
        type: "success",
        title: "Sleep tracking started",
        message: "Your baby's sleep session has started.",
      });
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      notify({
        type: "error",
        title: "Unable to start sleep tracking",
        message:
          error instanceof Error
            ? error.message
            : "Something went wrong. Please try again.",
      });
    } finally {
      sleepActionInProgress.current = false;
      setIsSleepActionInProgress(false);
    }
  };

  const handleEndSleep = async () => {
    if (sleepActionInProgress.current || !activeSleepSession) return;
    const requestScopeKey = activeScopeKey;

    sleepActionInProgress.current = true;
    setIsSleepActionInProgress(true);

    try {
      await completeSleepEvent(
        apiAuth,
        activeSleepSession,
        new Date().toISOString(),
      );
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }

      await fetchEvents();
      refreshTimeline();

      notify({
        type: "success",
        title: "Sleep session completed",
        message: "Your baby's sleep session has been saved.",
      });
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      notify({
        type: "error",
        title: "Unable to end sleep session",
        message:
          error instanceof Error
            ? error.message
            : "Something went wrong. Please try again.",
      });
    } finally {
      sleepActionInProgress.current = false;
      setIsSleepActionInProgress(false);
    }
  };

  const handleAddSleepSession = async (
    startTime: string,
    endTime: string,
  ): Promise<boolean> => {
    if (sleepActionInProgress.current) return false;
    const requestScopeKey = activeScopeKey;

    sleepActionInProgress.current = true;
    setIsSleepActionInProgress(true);

    try {
      await createSleepEvent(apiAuth, startTime, endTime);
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return false;
      }
      await fetchEvents();
      refreshTimeline();

      notify({
        type: "success",
        title: "Past sleep saved",
        message: "Your sleep history has been updated.",
      });

      return true;
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return false;
      }
      notify({
        type: "error",
        title: "Unable to save past sleep",
        message:
          error instanceof Error
            ? error.message
            : "Something went wrong. Please try again.",
      });

      return false;
    } finally {
      sleepActionInProgress.current = false;
      setIsSleepActionInProgress(false);
    }
  };

  const fetchNotes = useCallback(
    async (options?: { signal?: AbortSignal }) => {
      const requestScopeKey = activeScopeKey;
      notesAbortRef.current?.abort();
      const controller = new AbortController();
      notesAbortRef.current = controller;
      const signal = options?.signal ?? controller.signal;

      setNotesState((previous) => ({
        scopeKey: requestScopeKey,
        notes: isMatchingScope(previous, requestScopeKey)
          ? previous.notes
          : EMPTY_PERSISTED_NOTES,
        status: "loading",
        error: "",
      }));

      try {
        const notes = await getFamilyNotes(apiAuth, { signal });
        if (
          !shouldApplyScopedResult(
            requestScopeKey,
            activeScopeKeyRef.current,
            signal.aborted,
          )
        ) {
          return;
        }
        setNotesState({
          scopeKey: requestScopeKey,
          notes,
          status: "success",
          error: "",
        });
      } catch (error) {
        if (
          !shouldApplyScopedResult(
            requestScopeKey,
            activeScopeKeyRef.current,
            signal.aborted,
          )
        ) {
          return;
        }
        setNotesState({
          scopeKey: requestScopeKey,
          notes: EMPTY_PERSISTED_NOTES,
          status: "error",
          error:
            error instanceof Error
              ? error.message
              : "Unable to fetch family notes.",
        });
      }
    },
    [activeScopeKey, apiAuth],
  );

  useEffect(() => {
    const requestScopeKey = activeScopeKey;
    const controller = new AbortController();

    void getFamilyNotes(apiAuth, { signal: controller.signal })
      .then((notes) => {
        if (
          !shouldApplyScopedResult(
            requestScopeKey,
            activeScopeKeyRef.current,
            controller.signal.aborted,
          )
        ) {
          return;
        }
        setNotesState({
          scopeKey: requestScopeKey,
          notes,
          status: "success",
          error: "",
        });
      })
      .catch((error: unknown) => {
        if (
          !shouldApplyScopedResult(
            requestScopeKey,
            activeScopeKeyRef.current,
            controller.signal.aborted,
          )
        ) {
          return;
        }
        setNotesState({
          scopeKey: requestScopeKey,
          notes: EMPTY_PERSISTED_NOTES,
          status: "error",
          error:
            error instanceof Error
              ? error.message
              : "Unable to fetch family notes.",
        });
      });

    return () => controller.abort();
  }, [activeScopeKey, apiAuth]);

  const migratedLegacyNoteIds =
    typeof window !== "undefined" &&
    apiAuth.familyId &&
    apiAuth.babyId &&
    notesMigrationVersion >= 0
      ? readMigratedLegacyNoteIds(
          window.localStorage,
          apiAuth.familyId,
          apiAuth.babyId,
        )
      : [];
  const pendingLegacyNotes = getPendingLegacyNotes(
    legacyNotes,
    persistedNotes,
    migratedLegacyNoteIds,
  );

  const handleCreateFamilyNote = async (content: string): Promise<boolean> => {
    const requestScopeKey = activeScopeKey;

    try {
      const created = await createFamilyNote(apiAuth, content);
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return false;
      }
      setNotesState((previous) => ({
        scopeKey: requestScopeKey,
        notes: isMatchingScope(previous, requestScopeKey)
          ? [created, ...previous.notes]
          : [created],
        status: "success",
        error: "",
      }));
      notify({
        type: "success",
        title: "Note saved",
        message: "Your family note has been saved.",
      });
      return true;
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return false;
      }
      const message =
        error instanceof Error ? error.message : "Unable to save your note.";
      notify({
        type: "error",
        title: "Unable to save note",
        message,
      });
      throw error instanceof Error ? error : new Error(message);
    }
  };

  const handleUpdateFamilyNote = async (
    noteId: string,
    content: string,
  ): Promise<boolean> => {
    const requestScopeKey = activeScopeKey;

    try {
      const updated = await updateFamilyNote(apiAuth, noteId, { content });
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return false;
      }
      setNotesState((previous) =>
        isMatchingScope(previous, requestScopeKey)
          ? {
              ...previous,
              notes: previous.notes.map((note) =>
                note.id === updated.id ? updated : note,
              ),
            }
          : previous,
      );
      notify({
        type: "success",
        title: "Note updated",
        message: "Your family note has been updated.",
      });
      return true;
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return false;
      }
      const message =
        error instanceof Error ? error.message : "Unable to update your note.";
      notify({
        type: "error",
        title: "Unable to update note",
        message,
      });
      throw error instanceof Error ? error : new Error(message);
    }
  };

  const handleToggleFamilyNote = async (
    noteId: string,
    completed: boolean,
  ): Promise<boolean> => {
    const requestScopeKey = activeScopeKey;

    try {
      const updated = await updateFamilyNote(apiAuth, noteId, { completed });
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return false;
      }
      setNotesState((previous) =>
        isMatchingScope(previous, requestScopeKey)
          ? {
              ...previous,
              notes: previous.notes.map((note) =>
                note.id === updated.id ? updated : note,
              ),
            }
          : previous,
      );
      notify({
        type: "success",
        title: completed ? "Note completed" : "Note reopened",
        message: completed
          ? "Moved to Completed notes."
          : "Moved back to active notes.",
      });
      return true;
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return false;
      }
      const message =
        error instanceof Error ? error.message : "Unable to update your note.";
      notify({
        type: "error",
        title: "Unable to update note",
        message,
      });
      throw error instanceof Error ? error : new Error(message);
    }
  };

  const handleDeleteFamilyNote = async (noteId: string): Promise<boolean> => {
    const requestScopeKey = activeScopeKey;

    try {
      const deletedId = await deleteFamilyNote(apiAuth, noteId);
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return false;
      }
      setNotesState((previous) =>
        isMatchingScope(previous, requestScopeKey)
          ? {
              ...previous,
              notes: previous.notes.filter((note) => note.id !== deletedId),
            }
          : previous,
      );
      notify({
        type: "success",
        title: "Note deleted",
        message: "Your family note has been removed.",
      });
      return true;
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return false;
      }
      const message =
        error instanceof Error ? error.message : "Unable to delete your note.";
      notify({
        type: "error",
        title: "Unable to delete note",
        message,
      });
      throw error instanceof Error ? error : new Error(message);
    }
  };

  const handleImportLegacyNotes = async () => {
    if (isMigratingNotes || pendingLegacyNotes.length === 0) return;

    const requestScopeKey = activeScopeKey;
    setIsMigratingNotes(true);

    try {
      const result = await migrateLegacyNotesToBackend(
        apiAuth,
        legacyNotes,
        persistedNotes,
        localStorage,
      );
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      setNotesMigrationVersion((version) => version + 1);

      if (result.failedCount > 0) {
        setNotesState({
          scopeKey: requestScopeKey,
          notes: result.notes,
          status: "error",
          error: `Imported ${result.migratedCount} local note(s); stopped on an error. Your original local notes are preserved so you can retry.`,
        });
      } else {
        setNotesState({
          scopeKey: requestScopeKey,
          notes: result.notes,
          status: "success",
          error: "",
        });
        notify({
          type: "success",
          title: "Local notes imported",
          message: `Imported ${result.migratedCount} note(s). Original local notes were preserved.`,
        });
      }
    } catch (error) {
      if (
        !shouldApplyScopedResult(requestScopeKey, activeScopeKeyRef.current)
      ) {
        return;
      }
      setNotesState((previous) => ({
        scopeKey: requestScopeKey,
        notes: isMatchingScope(previous, requestScopeKey)
          ? previous.notes
          : EMPTY_PERSISTED_NOTES,
        status: "error",
        error:
          error instanceof Error
            ? error.message
            : "Unable to import local notes. Your original local notes are preserved.",
      }));
    } finally {
      setIsMigratingNotes(false);
    }
  };

  useEffect(() => {
    if (!SHOW_DEV_ONLY_FEATURES) return;
    const timer = window.setTimeout(() => void loadTasks(), 0);
    return () => window.clearTimeout(timer);
  }, [loadTasks]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;

    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch (error) {
      console.error("Failed to save theme preference:", error);
    }
  }, [theme]);

  const fetchEvents = useCallback(
    async (options?: { signal?: AbortSignal }) => {
      const requestScopeKey = activeScopeKey;
      sleepEventsAbortRef.current?.abort();
      const controller = new AbortController();
      sleepEventsAbortRef.current = controller;
      const signal = options?.signal ?? controller.signal;

      setSleepEventsState((previous) => ({
        scopeKey: requestScopeKey,
        events: isMatchingScope(previous, requestScopeKey)
          ? previous.events
          : EMPTY_FAMILY_EVENTS,
        loaded: isMatchingScope(previous, requestScopeKey)
          ? previous.loaded
          : false,
        loading: true,
        error: "",
      }));

      try {
        const result = await sleepEventsLoader.current(apiAuth, signal);
        if (
          result.status === "stale" ||
          !shouldApplyScopedResult(
            requestScopeKey,
            activeScopeKeyRef.current,
            signal.aborted,
          )
        ) {
          return;
        }

        setSleepEventsState({
          scopeKey: requestScopeKey,
          events: result.events.map(mapApiEvent),
          loaded: true,
          loading: false,
          error: "",
        });
      } catch (error) {
        if (
          !shouldApplyScopedResult(
            requestScopeKey,
            activeScopeKeyRef.current,
            signal.aborted,
          )
        ) {
          return;
        }
        setSleepEventsState((previous) => ({
          scopeKey: requestScopeKey,
          events: isMatchingScope(previous, requestScopeKey)
            ? previous.events
            : EMPTY_FAMILY_EVENTS,
          loaded: isMatchingScope(previous, requestScopeKey)
            ? previous.loaded
            : false,
          loading: false,
          error:
            error instanceof Error
              ? error.message
              : "Something went wrong while loading sleep events.",
        }));
      }
    },
    [activeScopeKey, apiAuth],
  );

  useEffect(() => {
    const requestScopeKey = activeScopeKey;
    const controller = new AbortController();
    const loadSleepEvents = sleepEventsLoader.current;

    void loadSleepEvents(apiAuth, controller.signal)
      .then((result) => {
        if (
          result.status === "stale" ||
          !shouldApplyScopedResult(
            requestScopeKey,
            activeScopeKeyRef.current,
            controller.signal.aborted,
          )
        ) {
          return;
        }

        setSleepEventsState({
          scopeKey: requestScopeKey,
          events: result.events.map(mapApiEvent),
          loaded: true,
          loading: false,
          error: "",
        });
      })
      .catch((error: unknown) => {
        if (
          !shouldApplyScopedResult(
            requestScopeKey,
            activeScopeKeyRef.current,
            controller.signal.aborted,
          )
        ) {
          return;
        }
        setSleepEventsState({
          scopeKey: requestScopeKey,
          events: EMPTY_FAMILY_EVENTS,
          loaded: false,
          loading: false,
          error:
            error instanceof Error
              ? error.message
              : "Something went wrong while loading sleep events.",
        });
      });

    return () => controller.abort();
  }, [activeScopeKey, apiAuth]);

  useEffect(() => {
    const requestScopeKey = activeScopeKey;
    const controller = new AbortController();
    const loadAllEvents = unpaginatedEventsLoader.current;

    void loadAllEvents<ApiEvent>(apiAuth, controller.signal)
      .then((result) => {
        if (
          result.status === "stale" ||
          !shouldApplyScopedResult(
            requestScopeKey,
            activeScopeKeyRef.current,
            controller.signal.aborted,
          )
        ) {
          return;
        }

        setTimelineState({
          scopeKey: requestScopeKey,
          refreshVersion: timelineRefreshVersion,
          events: result.events,
          status: "success",
        });
      })
      .catch((error: unknown) => {
        if (
          !shouldApplyScopedResult(
            requestScopeKey,
            activeScopeKeyRef.current,
            controller.signal.aborted,
          )
        ) {
          return;
        }
        setTimelineState({
          scopeKey: requestScopeKey,
          refreshVersion: timelineRefreshVersion,
          events: EMPTY_API_EVENTS,
          status: "error",
          message:
            error instanceof Error
              ? error.message
              : "Something went wrong while loading the timeline.",
        });
      });

    return () => controller.abort();
  }, [activeScopeKey, apiAuth, timelineRefreshVersion]);

  return (
    <main className="app">
      <header className="app-header">
        <div className="brand">
          <img
            src="/babyos-logo-new.webp"
            alt="BabyOS"
            className="brand-logo"
          />
        </div>

        <div className="header-actions">
          <span className="header-label">
            Your little one's world, a little more organised.
          </span>

          <button
            type="button"
            className="theme-toggle"
            onClick={() =>
              setTheme((currentTheme) =>
                currentTheme === "light" ? "dark" : "light",
              )
            }
            aria-label={
              theme === "light" ? "Switch to dark mode" : "Switch to light mode"
            }
            title={
              theme === "light" ? "Switch to dark mode" : "Switch to light mode"
            }
          >
            {theme === "light" ? "🌙" : "☀️"}
          </button>
        </div>
      </header>

      <nav className="app-nav" aria-label="Dashboard navigation">
        <a href="#overview">Overview</a>
        {SHOW_DEV_ONLY_FEATURES && <a href="#quick-capture">Quick Capture</a>}
        <a href="#sleep-tracker">Sleep</a>
        {SHOW_DEV_ONLY_FEATURES && <a href="#ask-babyos">Ask BabyOS</a>}
        <a href="#notes">Notes</a>
        {SHOW_DEV_ONLY_FEATURES && <a href="#tasks">Tasks</a>}
        <a href="#timeline">Timeline</a>
      </nav>

      <section className="welcome">
        <p className="eyebrow">YOUR FAMILY, IN ONE PLACE</p>
        <h1>A little more organised, a little less overwhelmed.</h1>
        <p className="welcome-description">
          Keep track of your little one's everyday moments, tasks and
          milestones.
        </p>
      </section>

      <section className="overview nav-section" id="overview">
        <div className="section-heading">
          <h2>Your overview</h2>
          <span>Today</span>
        </div>

        <div className="overview-grid">
          <article className="overview-card">
            <span className="card-icon">🌙</span>
            <p>Sleep</p>

            <h3>
              {todaySleepMinutes > 0
                ? formatSleepDuration(todaySleepMinutes)
                : "Not tracked yet"}
            </h3>

            <span>
              {activeSleepSession ? "Currently sleeping" : "Total sleep today"}
            </span>
          </article>
          {SHOW_DEV_ONLY_FEATURES && (
            <article className="overview-card">
              <span className="card-icon">✓</span>
              <p>Tasks</p>
              <h3>{pendingTasksCount} pending</h3>
            </article>
          )}

          <article className="overview-card">
            <span className="card-icon">📅</span>
            <p>Timeline</p>
            <h3>{allEventsCount} moments</h3>
          </article>
        </div>
      </section>

      {SHOW_DEV_ONLY_FEATURES && (
        <div id="quick-capture" className="nav-section">
          <QuickCapture
            noteInput={noteInput}
            draftEvents={draftEvents}
            isProcessingCapture={isProcessingCapture}
            captureError={captureError}
            onNoteInputChange={setNoteInput}
            onAddNote={handleAddNote}
            onConfirmNote={handleConfirmNote}
            onDiscardDraft={handleDiscardDraft}
            onUpdateDraftEvent={handleUpdateDraftEvent}
            isSavingCapture={isSavingCapture}
          />
        </div>
      )}

      <div id="sleep-tracker" className="nav-section">
        <SleepTracker
          sleepSessions={sleepSessions}
          onStartSleep={handleStartSleep}
          onEndSleep={handleEndSleep}
          onAddSleepSession={handleAddSleepSession}
          areEventsLoaded={areEventsLoaded}
          isLoadingEvents={isLoadingSleepEvents}
          eventsError={sleepEventsError}
          onRetryLoadEvents={() => void fetchEvents()}
          isSleepActionInProgress={isSleepActionInProgress}
        />
      </div>

      {SHOW_DEV_ONLY_FEATURES && (
        <div id="ask-babyos" className="nav-section">
          <AskBabyOS tasks={tasks} />
        </div>
      )}

      <FamilyNotes
        key={activeScopeKey}
        notes={persistedNotes}
        isLoading={isLoadingNotes}
        error={notesError}
        onRetry={() => void fetchNotes()}
        pendingLegacyNotesCount={pendingLegacyNotes.length}
        isMigratingNotes={isMigratingNotes}
        onImportLegacyNotes={() => void handleImportLegacyNotes()}
        onCreateNote={handleCreateFamilyNote}
        onUpdateNote={handleUpdateFamilyNote}
        onToggleNote={handleToggleFamilyNote}
        onDeleteNote={handleDeleteFamilyNote}
      />

      {SHOW_DEV_ONLY_FEATURES && (
        <div id="tasks" className="nav-section">
          <TaskManager
            tasks={tasks}
            isLoading={isLoadingTasks}
            isSaving={isSavingTask}
            canManageTasks={areTasksReady}
            error={tasksError}
            onRetry={loadTasks}
            taskTitle={taskTitle}
            taskDueDate={taskDueDate}
            activeFilter={activeTaskFilter}
            onTaskTitleChange={setTaskTitle}
            onTaskDueDateChange={setTaskDueDate}
            onAddTask={handleAddTask}
            onFilterChange={setActiveTaskFilter}
            onToggleComplete={handleToggleTask}
            editingTaskId={editingTaskId}
            editTaskTitle={editTaskTitle}
            editTaskDueDate={editTaskDueDate}
            onEditRequest={handleEditTask}
            onEditTitleChange={setEditTaskTitle}
            onEditDueDateChange={setEditTaskDueDate}
            onSaveEdit={handleSaveTaskEdit}
            onCancelEdit={() => setEditingTaskId(null)}
            onDelete={handleDeleteTask}
          />
        </div>
      )}

      <div id="timeline" className="nav-section">
        <Timeline
          events={timelineEvents}
          activeFilter={activeFilter}
          onFilterChange={(category) => {
            dispatchTimelineView({ type: "category-changed", category });
          }}
          pagination={timelinePagination}
          pageSize={timelinePageSize}
          isLoading={isLoadingTimeline}
          error={timelineError}
          onPageChange={(page) => {
            dispatchTimelineView({ type: "page-changed", page });
          }}
          onPageSizeChange={(pageSize) => {
            dispatchTimelineView({ type: "page-size-changed", pageSize });
          }}
          onRetry={refreshTimeline}
          onDeleteEvent={handleDeleteEvent}
          deletingEventId={deletingEventId}
          onEditEvent={setEditingEvent}
        />
      </div>

      <EditEventDrawer
        event={editingEvent}
        isSaving={isSavingEvent}
        onClose={() => setEditingEvent(null)}
        onSave={handleSaveEvent}
      />

      <ToastContainer />
    </main>
  );
}

export default App;
