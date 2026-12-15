import { describe, expect, it } from "vitest";
import {
  deleteGoalGroup,
  goalGroupDeleteSnapshot,
  goalGroupProgress,
  moveGoalToSubject,
  moveTaskToGoalGroup,
  openGoals,
  openGoalsInGroup,
  resolveGoalGroupLink,
  restoreGoal,
  restoreGoalGroupDelete,
  tasksInGroup,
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

const NOW = "2026-12-14T10:00:00.000Z";
const LATER = "2026-12-14T12:00:00.000Z";
const DAY = "2026-12-14";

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
    goalGroups: [group("g1", "c1", 0), group("g2", "c1", 1), group("g3", "c2", 0)],
    goals: [
      goal("solo", "c1", 0),
      goal("in-group", "c1", 0, { groupId: "g1" }),
      goal("in-group-done", "c1", 1, { groupId: "g1", achievedAt: "2026-12-02T00:00:00Z" }),
    ],
    tasks: [
      task("grouped", { goalGroupId: "g1" }),
      task("grouped-sub", { goalGroupId: "g1", parentId: "grouped", order: 0 }),
      task("plain", { order: 1 }),
      task("other-cat", { categoryId: "c2", order: 2 }),
    ],
  };
}

describe("GQ pass 1: undo restores links/deletion, not stale copies", () => {
  it("undoing a keep-delete preserves edits made to its tasks and goals afterwards", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;
    const kept = deleteGoalGroup(data, "g1", "keep", NOW);

    // The kept items stay live and editable: tick the task, rename + achieve
    // the goal, all before the Undo tap.
    const edited: AppData = {
      ...kept,
      tasks: kept.tasks.map((t) =>
        t.id === "grouped" ? { ...t, done: true, title: "renamed task", updatedAt: LATER } : t,
      ),
      goals: kept.goals.map((g) =>
        g.id === "in-group"
          ? { ...g, title: "renamed goal", achievedAt: LATER, updatedAt: LATER }
          : g,
      ),
    };

    const restored = restoreGoalGroupDelete(edited, snapshot, "2026-12-14T13:00:00.000Z");
    // Links and life come back…
    expect(restored.goalGroups?.find((g) => g.id === "g1")?.deletedAt).toBeUndefined();
    expect(restored.goals.find((g) => g.id === "in-group")?.groupId).toBe("g1");
    expect(restored.tasks.find((t) => t.id === "grouped")?.goalGroupId).toBe("g1");
    // …but the edits made in between survive.
    const taskNow = restored.tasks.find((t) => t.id === "grouped")!;
    expect(taskNow.done).toBe(true);
    expect(taskNow.title).toBe("renamed task");
    const goalNow = restored.goals.find((g) => g.id === "in-group")!;
    expect(goalNow.title).toBe("renamed goal");
    expect(goalNow.achievedAt).toBe(LATER);
    expect(goalGroupProgress(restored, "g1", DAY).done).toBe(3); // 2 goals + 1 task
  });

  it("restoring a goal whose heading was deleted meanwhile makes it standalone, not invisible", () => {
    const data = fixture();
    const victim = data.goals.find((g) => g.id === "in-group")!;
    const goalDeleted: AppData = {
      ...data,
      goals: data.goals.map((g) => (g.id === victim.id ? { ...g, deletedAt: NOW } : g)),
    };
    const groupGone = deleteGoalGroup(goalDeleted, "g1", "keep", NOW);
    expect(groupGone.goalGroups?.find((g) => g.id === "g1")?.deletedAt).toBe(NOW);

    const restored = restoreGoal(groupGone, victim, LATER);
    const back = restored.goals.find((g) => g.id === victim.id)!;
    expect(back.deletedAt).toBeUndefined();
    expect(back.groupId).toBeUndefined();
    // Visible again on the subject's own list instead of stranded in a dead heading.
    expect(openGoals(restored.goals, "c1").map((g) => g.id)).toContain("in-group");
  });

  it("restoring a goal into a still-live heading keeps its group", () => {
    const data = fixture();
    const victim = data.goals.find((g) => g.id === "in-group")!;
    const goalDeleted: AppData = {
      ...data,
      goals: data.goals.map((g) => (g.id === victim.id ? { ...g, deletedAt: NOW } : g)),
    };
    const restored = restoreGoal(goalDeleted, victim, LATER);
    expect(restored.goals.find((g) => g.id === victim.id)?.groupId).toBe("g1");
    expect(restored.goals.find((g) => g.id === victim.id)?.deletedAt).toBeUndefined();
  });
});

describe("GQ pass 1: delete-items and its snapshot cover subtasks carrying the link", () => {
  it("snapshots and tombstones a subtask that carries goalGroupId itself", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;
    expect(snapshot.tasks.map((t) => t.id)).toContain("grouped-sub");

    const deleted = deleteGoalGroup(data, "g1", "delete", NOW);
    expect(deleted.tasks.find((t) => t.id === "grouped-sub")?.deletedAt).toBe(NOW);

    const restored = restoreGoalGroupDelete(deleted, snapshot, LATER);
    const sub = restored.tasks.find((t) => t.id === "grouped-sub")!;
    expect(sub.deletedAt).toBeUndefined();
    expect(sub.goalGroupId).toBe("g1");
  });

  it("undoing a keep-delete relinks a directly-linked subtask too", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;
    const kept = deleteGoalGroup(data, "g1", "keep", NOW);
    expect(kept.tasks.find((t) => t.id === "grouped-sub")?.goalGroupId).toBeUndefined();
    const restored = restoreGoalGroupDelete(kept, snapshot, LATER);
    expect(restored.tasks.find((t) => t.id === "grouped-sub")?.goalGroupId).toBe("g1");
  });
});

describe("GQ pass 1: task-to-heading links are visible-only", () => {
  it("refuses to link a subtask (headings list top-level tasks only)", () => {
    const data = fixture();
    expect(moveTaskToGoalGroup(data, "grouped-sub", "g2", NOW)).toBe(data);
  });

  it("refuses to link a task into a heading of another subject, but unlinking always works", () => {
    const data = fixture();
    expect(moveTaskToGoalGroup(data, "plain", "g3", NOW)).toBe(data); // g3 is Home's
    expect(moveTaskToGoalGroup(data, "other-cat", "g1", NOW)).toBe(data); // task is Home's
    const unlinked = moveTaskToGoalGroup(data, "grouped", null, NOW);
    expect(unlinked).not.toBe(data);
    expect(tasksInGroup(unlinked.tasks, "g1").map((t) => t.id)).not.toContain("grouped");
  });

  it("still links a same-subject top-level task", () => {
    const data = fixture();
    const linked = moveTaskToGoalGroup(data, "plain", "g1", NOW);
    expect(tasksInGroup(linked.tasks, "g1").map((t) => t.id)).toContain("plain");
  });
});

describe("GQ pass 1 follow-up: undo fidelity corners", () => {
  it("undoing a keep-delete re-homes a goal that was moved to another subject meanwhile", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;
    const kept = deleteGoalGroup(data, "g1", "keep", NOW);
    const moved = moveGoalToSubject(kept, "in-group", "c2", null, LATER);
    expect(moved.goals.find((g) => g.id === "in-group")).toMatchObject({ categoryId: "c2", groupId: undefined });

    const restored = restoreGoalGroupDelete(moved, snapshot, "2026-12-14T13:00:00.000Z");
    const back = restored.goals.find((g) => g.id === "in-group")!;
    // Heading and its subject come back together — a group link under the
    // new subject would strand the goal in a bucket no list renders.
    expect(back).toMatchObject({ categoryId: "c1", groupId: "g1" });
    expect(openGoalsInGroup(restored.goals, "g1").map((g) => g.id)).toContain("in-group");
    expect(openGoals(restored.goals, "c2").map((g) => g.id)).not.toContain("in-group");
  });

  it("restoring a goal whose heading belongs to another subject makes it standalone there", () => {
    const data = fixture();
    // Corrupt/migrated shape: the goal's subject is c2 but its heading is c1's.
    const corrupt: AppData = {
      ...data,
      goals: data.goals.map((g) => (g.id === "in-group" ? { ...g, categoryId: "c2", deletedAt: NOW } : g)),
    };
    const victim = corrupt.goals.find((g) => g.id === "in-group")!;
    const restored = restoreGoal(corrupt, victim, LATER);
    const back = restored.goals.find((g) => g.id === "in-group")!;
    expect(back).toMatchObject({ categoryId: "c2", groupId: undefined, deletedAt: undefined });
    expect(openGoals(restored.goals, "c2").map((g) => g.id)).toContain("in-group");
  });
});

describe("GQ pass 1 follow-up: write stamps never regress", () => {
  it("move stamps beat the record's existing stamp even with an older `now`", () => {
    const data = fixture();
    const goalBefore = data.goals.find((g) => g.id === "solo")!;
    const taskBefore = data.tasks.find((t) => t.id === "plain")!;

    const movedGoal = moveGoalToSubject(data, "solo", "c2", null, NOW);
    expect(movedGoal.goals.find((g) => g.id === "solo")!.updatedAt > goalBefore.updatedAt).toBe(true);

    const linked = moveTaskToGoalGroup(data, "plain", "g1", NOW);
    expect(linked.tasks.find((t) => t.id === "plain")!.updatedAt > taskBefore.updatedAt).toBe(true);
  });

  it("heading deletion stamps tombstones/unlinks past any future-dated hub stamp", () => {
    const data = fixture();
    const taskBefore = data.tasks.find((t) => t.id === "grouped")!;

    const deleted = deleteGoalGroup(data, "g1", "delete", NOW);
    const gone = deleted.tasks.find((t) => t.id === "grouped")!;
    expect(gone.deletedAt).toBe(NOW);
    expect(gone.updatedAt > taskBefore.updatedAt).toBe(true);

    const kept = deleteGoalGroup(data, "g1", "keep", NOW);
    const unlinked = kept.tasks.find((t) => t.id === "grouped")!;
    expect(unlinked.goalGroupId).toBeUndefined();
    expect(unlinked.updatedAt > taskBefore.updatedAt).toBe(true);
  });
});

describe("GQ pass 1: adds resolve their heading link against live groups", () => {
  it("keeps a live same-subject link, drops dead/mismatched/absent ones", () => {
    const data = fixture();
    expect(resolveGoalGroupLink(data, "c1", "g1")).toBe("g1");
    expect(resolveGoalGroupLink(data, "c2", "g1")).toBeUndefined(); // g1 is Study's
    expect(resolveGoalGroupLink(data, "c1", "missing")).toBeUndefined();
    expect(resolveGoalGroupLink(data, "c1", null)).toBeUndefined();
    expect(resolveGoalGroupLink(data, null, "g1")).toBeUndefined();
    const groupGone = {
      ...data,
      goalGroups: (data.goalGroups ?? []).map((g) => (g.id === "g1" ? { ...g, deletedAt: NOW } : g)),
    };
    expect(resolveGoalGroupLink(groupGone, "c1", "g1")).toBeUndefined();
  });
});
