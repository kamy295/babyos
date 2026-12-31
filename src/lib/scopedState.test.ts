import { describe, expect, it } from "vitest";
import {
  createScopeKey,
  getScopedArray,
  isMatchingScope,
  shouldApplyScopedResult,
  shouldShowProductionUnavailableFeatures,
} from "./scopedState";

describe("scopedState", () => {
  it("builds distinct scope keys for family and baby combinations", () => {
    expect(createScopeKey("fam-1", "baby-1")).toBe("fam-1:baby-1");
    expect(createScopeKey("fam-1", "baby-2")).not.toBe(
      createScopeKey("fam-1", "baby-1"),
    );
    expect(createScopeKey("fam-2", "baby-1")).not.toBe(
      createScopeKey("fam-1", "baby-1"),
    );
  });

  it("hides previous-scope data immediately on family or baby switch", () => {
    const empty: Array<{ id: string }> = [];
    const familyAData = {
      scopeKey: createScopeKey("fam-1", "baby-1"),
      items: [{ id: "note-a" }],
    };

    expect(
      getScopedArray(familyAData, createScopeKey("fam-1", "baby-1"), empty),
    ).toEqual([{ id: "note-a" }]);

    // Same family, different baby -> immediately empty before any effect runs
    expect(
      getScopedArray(familyAData, createScopeKey("fam-1", "baby-2"), empty),
    ).toBe(empty);

    // Different family, same baby id -> immediately empty
    expect(
      getScopedArray(familyAData, createScopeKey("fam-2", "baby-1"), empty),
    ).toBe(empty);
  });

  it("matches only records belonging to the active scope", () => {
    const record = { scopeKey: "fam-1:baby-1", status: "success" as const };
    expect(isMatchingScope(record, "fam-1:baby-1")).toBe(true);
    expect(isMatchingScope(record, "fam-2:baby-1")).toBe(false);
    expect(isMatchingScope(null, "fam-1:baby-1")).toBe(false);
  });

  it("rejects stale or aborted async responses from an earlier scope", () => {
    expect(shouldApplyScopedResult("fam-1:baby-1", "fam-1:baby-1", false)).toBe(
      true,
    );
    expect(shouldApplyScopedResult("fam-1:baby-1", "fam-1:baby-2", false)).toBe(
      false,
    );
    expect(shouldApplyScopedResult("fam-1:baby-1", "fam-2:baby-1", false)).toBe(
      false,
    );
    expect(shouldApplyScopedResult("fam-1:baby-1", "fam-1:baby-1", true)).toBe(
      false,
    );
  });

  it("hides Quick Capture, Ask BabyOS, and Tasks in production builds", () => {
    expect(shouldShowProductionUnavailableFeatures(true)).toBe(false);
    expect(shouldShowProductionUnavailableFeatures(false)).toBe(true);
  });

  it("blocks stale task mutation results after a family or baby switch", async () => {
    let activeScopeKey = createScopeKey("fam-1", "baby-1");
    let tasksState: { scopeKey: string; tasks: Array<{ id: string }> } = {
      scopeKey: activeScopeKey,
      tasks: [{ id: "task-fam-1" }],
    };
    const notifications: string[] = [];

    const applyTaskMutationResult = (
      requestScopeKey: string,
      updater: (previous: Array<{ id: string }>) => Array<{ id: string }>,
      message: string,
    ) => {
      if (!shouldApplyScopedResult(requestScopeKey, activeScopeKey)) {
        return;
      }
      if (!isMatchingScope(tasksState, requestScopeKey)) {
        return;
      }
      tasksState = {
        scopeKey: requestScopeKey,
        tasks: updater(tasksState.tasks),
      };
      notifications.push(message);
    };

    // Start mutation in family 1 / baby 1, then switch to family 2 / baby 2 before it settles.
    const capturedScope = activeScopeKey;
    activeScopeKey = createScopeKey("fam-2", "baby-2");
    tasksState = { scopeKey: activeScopeKey, tasks: [{ id: "task-fam-2" }] };

    // Stale add, toggle/edit, delete, and error must all be ignored for family 2.
    applyTaskMutationResult(
      capturedScope,
      (prev) => [{ id: "stale-added" }, ...prev],
      "Task created successfully",
    );
    applyTaskMutationResult(
      capturedScope,
      (prev) => prev.filter((item) => item.id !== "task-fam-2"),
      "Task deleted successfully",
    );

    expect(tasksState).toEqual({
      scopeKey: "fam-2:baby-2",
      tasks: [{ id: "task-fam-2" }],
    });
    expect(notifications).toEqual([]);

    // Same-scope mutation updates the active family normally.
    applyTaskMutationResult(
      activeScopeKey,
      (prev) => [{ id: "new-fam-2" }, ...prev],
      "Task created successfully",
    );
    expect(tasksState).toEqual({
      scopeKey: "fam-2:baby-2",
      tasks: [{ id: "new-fam-2" }, { id: "task-fam-2" }],
    });
    expect(notifications).toEqual(["Task created successfully"]);
  });
});
