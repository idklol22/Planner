import { describe, expect, it } from "vitest";
import {
  canUndoTaskLink,
  deleteGoalGroup,
  goalGroupDeleteSnapshot,
  otherDayTasksHint,
  restoreGoalGroupDelete,
  tasksInGroupOnOtherDays,
} from "./goals";
import {
  defaultData,
  makeCategory,
  makeGoal,
  makeGoalGroup,
  makeTask,
  type AppData,
  type CategoryGoal,
  type GoalGroup,
  type Task,
} from "./model";

const NOW = "2026-12-15T10:00:00.000Z";
const LATER = "2026-12-15T11:00:00.000Z";
const DAY = "2026-12-15";

const group = (id: string, cat: string, order: number, extra: Partial<GoalGroup> = {}): GoalGroup => ({
  ...makeGoalGroup(cat, id, order),
  id,
  title: id,
  ...extra,
});

const goal = (id: string, cat: string, order: number, extra: Partial<CategoryGoal> = {}): CategoryGoal => ({
  ...makeGoal(cat, id, order),
  id,
  title: id,
  ...extra,
});

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  ...makeTask(DAY, id, 0),
  id,
  title: id,
  categoryId: "c1",
  ...extra,
});

function fixture(): AppData {
  return {
    ...defaultData(),
    categories: [
      { ...makeCategory("Study", 0), id: "c1" },
      { ...makeCategory("Home", 1), id: "c2" },
    ],
    goalGroups: [group("g1", "c1", 0), group("g2", "c1", 1), group("h1", "c2", 0)],
    goals: [goal("in-g1", "c1", 0, { groupId: "g1" })],
    tasks: [
      task("grouped", { goalGroupId: "g1" }),
      task("grouped-tomorrow", { goalGroupId: "g1", date: "2026-12-16", order: 1 }),
      task("plain", { order: 2 }),
    ],
  };
}

describe("GQ pass 3: other-day tasks stay visible as a hint", () => {
  it("counts only the group's live top-level tasks outside the day on screen", () => {
    const data = fixture();
    expect(tasksInGroupOnOtherDays(data.tasks, "g1", DAY)).toBe(1);
    expect(tasksInGroupOnOtherDays(data.tasks, "g1", "2026-12-16")).toBe(1);
    expect(tasksInGroupOnOtherDays(data.tasks, "g1")).toBe(0);
    expect(tasksInGroupOnOtherDays(data.tasks, "g2", DAY)).toBe(0);
    // Deleted/archived/subtask copies are not part of the group list at all.
    const noisy: AppData = {
      ...data,
      tasks: [
        ...data.tasks,
        task("grouped-deleted", { goalGroupId: "g1", deletedAt: NOW }),
        task("grouped-archived", { goalGroupId: "g1", archivedAt: NOW }),
        task("grouped-sub", { goalGroupId: "g1", parentId: "grouped" }),
      ],
    };
    expect(tasksInGroupOnOtherDays(noisy.tasks, "g1", DAY)).toBe(1);
  });

  it("names the unit and pluralises the task and the day in the hint", () => {
    expect(otherDayTasksHint(1)).toBe("1 more task on another day");
    expect(otherDayTasksHint(2)).toBe("2 more tasks on other days");
    expect(otherDayTasksHint(50)).toBe("50 more tasks on other days");
  });
});

describe("GQ pass 3: undoing a relink never clobbers a newer link", () => {
  const linked = task("t1");
  it("allows Undo only while the action's own link is still current", () => {
    const inG1 = { ...linked, goalGroupId: "g1" };
    expect(canUndoTaskLink(inG1, "g1")).toBe(true);
    expect(canUndoTaskLink(inG1, "g2")).toBe(false);
    expect(canUndoTaskLink(linked, null)).toBe(true);
    expect(canUndoTaskLink({ ...linked, goalGroupId: "g2" }, "g1")).toBe(false);
    expect(canUndoTaskLink({ ...inG1, deletedAt: NOW }, "g1")).toBe(false);
    expect(canUndoTaskLink({ ...inG1, archivedAt: NOW }, "g1")).toBe(false);
    expect(canUndoTaskLink(undefined, "g1")).toBe(false);
  });
});

describe("GQ pass 3: heading-delete Undo restores the link it removed, not a newer one", () => {
  it("keeps a task relinked to another heading after the keep-delete", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;
    const kept = deleteGoalGroup(data, "g1", "keep", NOW);
    expect(kept.tasks.find((t) => t.id === "grouped")?.goalGroupId).toBeUndefined();

    const relinked: AppData = {
      ...kept,
      tasks: kept.tasks.map((t) =>
        t.id === "grouped" ? { ...t, goalGroupId: "g2", updatedAt: LATER } : t,
      ),
    };
    const restored = restoreGoalGroupDelete(relinked, snapshot, LATER);
    expect(restored.tasks.find((t) => t.id === "grouped")?.goalGroupId).toBe("g2");
  });

  it("still restores the old link when nothing newer replaced it (keep and delete)", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;

    const kept = deleteGoalGroup(data, "g1", "keep", NOW);
    const undoKeep = restoreGoalGroupDelete(kept, snapshot, LATER);
    expect(undoKeep.tasks.find((t) => t.id === "grouped")?.goalGroupId).toBe("g1");

    const deleted = deleteGoalGroup(data, "g1", "delete", NOW);
    const undoDelete = restoreGoalGroupDelete(deleted, snapshot, LATER);
    expect(undoDelete.tasks.find((t) => t.id === "grouped")?.goalGroupId).toBe("g1");
    expect(undoDelete.tasks.find((t) => t.id === "grouped")?.deletedAt).toBeUndefined();
  });

  it("does not resurrect a link to a heading that no longer belongs to the task's subject", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;
    const kept = deleteGoalGroup(data, "g1", "keep", NOW);
    const moved: AppData = {
      ...kept,
      tasks: kept.tasks.map((t) => (t.id === "grouped" ? { ...t, categoryId: "c2" } : t)),
    };
    const restored = restoreGoalGroupDelete(moved, snapshot, LATER);
    expect(restored.tasks.find((t) => t.id === "grouped")?.goalGroupId).toBeUndefined();
  });
});
