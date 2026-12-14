import { describe, expect, it } from "vitest";
import { deleteCategory } from "./categories";
import {
  achievedGoals,
  achievedGoalsInGroup,
  deleteGoalGroup,
  findUntouchedNewGroup,
  goalGroupDeleteSnapshot,
  goalGroupProgress,
  groupsForCategory,
  isGoalGroupExpanded,
  moveGoalToGroup,
  moveTaskToGoalGroup,
  openGoals,
  openGoalsInGroup,
  pruneOrphanGoalGroupLinks,
  restoreGoal,
  restoreGoalGroupDelete,
  tasksInGroup,
} from "./goals";
import {
  AppDataSchema,
  defaultData,
  makeCategory,
  makeGoal,
  makeGoalGroup,
  makeTask,
  parseAppData,
  type AppData,
  type CategoryGoal,
  type GoalGroup,
  type Task,
} from "./model";
import { sectionsForDay } from "./tasks";

const NOW = "2026-12-12T10:00:00.000Z";
const DAY = "2026-12-12";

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
    categories: [{ ...makeCategory("Study", 0), id: "c1" }],
    goalGroups: [group("g1", "c1", 0), group("g2", "c1", 1, { deletedAt: NOW }), group("g3", "c2", 0)],
    goals: [
      goal("solo", "c1", 0),
      goal("solo-done", "c1", 1, { achievedAt: "2026-12-01T00:00:00Z" }),
      goal("in-group", "c1", 0, { groupId: "g1" }),
      goal("in-group-done", "c1", 1, { groupId: "g1", achievedAt: "2026-12-02T00:00:00Z" }),
      goal("deleted", "c1", 2, { deletedAt: NOW }),
    ],
    tasks: [
      task("plain"),
      task("grouped", { goalGroupId: "g1" }),
      task("grouped-done", { goalGroupId: "g1", done: true, order: 1 }),
      task("grouped-sub", { goalGroupId: "g1", parentId: "grouped", order: 0 }),
      task("grouped-deleted", { goalGroupId: "g1", deletedAt: NOW, order: 2 }),
      task("grouped-archived", { goalGroupId: "g1", archivedAt: NOW, order: 3 }),
    ],
  };
}

describe("goal groups on the main lists", () => {
  it("grouped goals stay off the standalone open/achieved lists", () => {
    const data = fixture();
    expect(openGoals(data.goals, "c1").map((g) => g.id)).toEqual(["solo"]);
    expect(achievedGoals(data.goals, "c1").map((g) => g.id)).toEqual(["solo-done"]);
  });

  it("grouped goals are listed inside their group instead", () => {
    const data = fixture();
    expect(openGoalsInGroup(data.goals, "g1").map((g) => g.id)).toEqual(["in-group"]);
    expect(achievedGoalsInGroup(data.goals, "g1").map((g) => g.id)).toEqual(["in-group-done"]);
  });

  it("groups are per category, live only, in order", () => {
    const data = fixture();
    expect(groupsForCategory(data.goalGroups, "c1").map((g) => g.id)).toEqual(["g1"]);
    expect(groupsForCategory(data.goalGroups, null)).toEqual([]);
    expect(groupsForCategory(undefined, "c1")).toEqual([]);
  });

  it("grouped tasks are the same objects as on the main day board, completion synced both ways", () => {
    const data = fixture();
    const inGroup = tasksInGroup(data.tasks, "g1");
    expect(inGroup.map((t) => t.id)).toEqual(["grouped", "grouped-done"]);

    const board = sectionsForDay(data.tasks, data.categories, DAY).flatMap((s) => s.tasks);
    for (const t of inGroup) expect(board).toContain(t);

    // Toggling the one shared object (as either surface does) reads back done
    // from both selectors, because both read the same task.
    const toggled: AppData = {
      ...data,
      tasks: data.tasks.map((t) => (t.id === "grouped" ? { ...t, done: true } : t)),
    };
    expect(tasksInGroup(toggled.tasks, "g1").find((t) => t.id === "grouped")?.done).toBe(true);
    expect(
      sectionsForDay(toggled.tasks, toggled.categories, DAY)
        .flatMap((s) => s.tasks)
        .find((t) => t.id === "grouped")?.done,
    ).toBe(true);
  });

  it("progress counts goals and tasks together", () => {
    const data = fixture();
    expect(goalGroupProgress(data, "g1")).toEqual({
      goalsTotal: 2,
      goalsDone: 1,
      tasksTotal: 2,
      tasksDone: 1,
      total: 4,
      done: 2,
    });
  });
});

describe("moving items in and out of a group", () => {
  it("moves a standalone goal in (appended) and back out to the main list", () => {
    const data = fixture();
    const movedIn = moveGoalToGroup(data, "solo", "g1", NOW);
    expect(movedIn).not.toBe(data);
    const movedGoal = movedIn.goals.find((g) => g.id === "solo")!;
    expect(movedGoal.groupId).toBe("g1");
    expect(movedGoal.order).toBeGreaterThan(
      movedIn.goals.find((g) => g.id === "in-group")!.order,
    );
    expect(openGoals(movedIn.goals, "c1")).toEqual([]);
    expect(openGoalsInGroup(movedIn.goals, "g1").map((g) => g.id)).toContain("solo");

    const movedOut = moveGoalToGroup(movedIn, "solo", null, NOW);
    const out = movedOut.goals.find((g) => g.id === "solo")!;
    expect(out.groupId).toBeUndefined();
    expect(openGoals(movedOut.goals, "c1").map((g) => g.id)).toEqual(["solo"]);
  });

  it("is a no-op for a missing goal, a deleted group, or no change", () => {
    const data = fixture();
    expect(moveGoalToGroup(data, "missing", "g1", NOW)).toBe(data);
    expect(moveGoalToGroup(data, "solo", "g2", NOW)).toBe(data); // deleted group
    expect(moveGoalToGroup(data, "in-group", "g1", NOW)).toBe(data);
  });

  it("links and unlinks a task without removing it from the day board", () => {
    const data = fixture();
    const linked = moveTaskToGoalGroup(data, "plain", "g1", NOW);
    expect(tasksInGroup(linked.tasks, "g1").map((t) => t.id)).toContain("plain");
    const unlinked = moveTaskToGoalGroup(linked, "plain", null, NOW);
    expect(tasksInGroup(unlinked.tasks, "g1").map((t) => t.id)).not.toContain("plain");
    const boardIds = sectionsForDay(unlinked.tasks, unlinked.categories, DAY).flatMap((s) =>
      s.tasks.map((t) => t.id),
    );
    expect(boardIds).toContain("plain");
    expect(moveTaskToGoalGroup(data, "plain", "g2", NOW)).toBe(data);
  });
});

describe("deleting a group", () => {
  it('"keep" tombstones the group and moves its items out', () => {
    const data = fixture();
    const next = deleteGoalGroup(data, "g1", "keep", NOW);
    expect(next.goalGroups?.find((g) => g.id === "g1")?.deletedAt).toBe(NOW);

    // Goals are standalone again, appended after the existing standalone ones.
    expect(openGoals(next.goals, "c1").map((g) => g.id)).toEqual(["solo", "in-group"]);
    expect(achievedGoals(next.goals, "c1").map((g) => g.id)).toContain("in-group-done");
    expect(next.goals.find((g) => g.id === "in-group")?.groupId).toBeUndefined();

    // Tasks are unlinked, not deleted, and still on the board.
    for (const id of ["grouped", "grouped-done"]) {
      const t = next.tasks.find((x) => x.id === id)!;
      expect(t.goalGroupId).toBeUndefined();
      expect(t.deletedAt).toBeUndefined();
    }
    expect(tasksInGroup(next.tasks, "g1")).toEqual([]);
  });

  it('"delete" tombstones the group with its goals and linked tasks (and their subtasks)', () => {
    const data = fixture();
    const next = deleteGoalGroup(data, "g1", "delete", NOW);
    expect(next.goalGroups?.find((g) => g.id === "g1")?.deletedAt).toBe(NOW);
    expect(next.goals.find((g) => g.id === "in-group")?.deletedAt).toBe(NOW);
    expect(next.goals.find((g) => g.id === "solo")?.deletedAt).toBeUndefined();
    for (const id of ["grouped", "grouped-done", "grouped-sub", "grouped-archived"]) {
      expect(next.tasks.find((t) => t.id === id)?.deletedAt).toBe(NOW);
    }
    expect(next.tasks.find((t) => t.id === "plain")?.deletedAt).toBeUndefined();
  });

  it("is a no-op for a missing or already-deleted group", () => {
    const data = fixture();
    expect(deleteGoalGroup(data, "missing", "keep", NOW)).toBe(data);
    expect(deleteGoalGroup(data, "g2", "delete", NOW)).toBe(data);
  });
});

describe("review 7: grouped tasks are scoped to the day on screen", () => {
  it("tasksInGroup with a date lists only that day's tasks", () => {
    const data = fixture();
    const otherDay: AppData = {
      ...data,
      tasks: [...data.tasks, task("grouped-other-day", { goalGroupId: "g1", date: "2026-12-13", order: 9 })],
    };
    expect(tasksInGroup(otherDay.tasks, "g1").map((t) => t.id)).toContain("grouped-other-day");
    expect(tasksInGroup(otherDay.tasks, "g1", DAY).map((t) => t.id)).not.toContain("grouped-other-day");
    expect(tasksInGroup(otherDay.tasks, "g1", "2026-12-13").map((t) => t.id)).toEqual(["grouped-other-day"]);
  });

  it("goalGroupProgress with a date counts only that day's tasks, matching the list", () => {
    const data = fixture();
    const otherDay: AppData = {
      ...data,
      tasks: [
        ...data.tasks,
        task("grouped-other-day-done", { goalGroupId: "g1", date: "2026-12-13", done: true, order: 9 }),
      ],
    };
    expect(goalGroupProgress(otherDay, "g1", DAY)).toEqual({
      goalsTotal: 2,
      goalsDone: 1,
      tasksTotal: 2,
      tasksDone: 1,
      total: 4,
      done: 2,
    });
    expect(goalGroupProgress(otherDay, "g1", "2026-12-13").tasksTotal).toBe(1);
    expect(goalGroupProgress(otherDay, "g1").tasksTotal).toBe(3);
  });
});

describe("review 9: collapsed state has one source of truth", () => {
  it("absent collapsed means expanded; only an explicit true collapses", () => {
    expect(isGoalGroupExpanded(group("gx", "c1", 0, { collapsed: undefined }))).toBe(true);
    expect(isGoalGroupExpanded(group("gx", "c1", 0, { collapsed: false }))).toBe(true);
    expect(isGoalGroupExpanded(group("gx", "c1", 0, { collapsed: true }))).toBe(false);
  });

  it("collapsed persists across a reload (parse round-trip)", () => {
    const data: AppData = {
      ...fixture(),
      goalGroups: [group("g1", "c1", 0, { collapsed: true }), group("g9", "c1", 1, { collapsed: false })],
    };
    const parsed = parseAppData(JSON.parse(JSON.stringify(data)));
    const byId = new Map((parsed.goalGroups ?? []).map((g) => [g.id, g]));
    expect(isGoalGroupExpanded(byId.get("g1")!)).toBe(false);
    expect(isGoalGroupExpanded(byId.get("g9")!)).toBe(true);
    // And the persisted flag is what a reload renders, with no override needed.
    expect(byId.get("g1")?.collapsed).toBe(true);
  });
});

describe("review 8: orphan links are pruned", () => {
  it("pruneOrphanGoalGroupLinks unlinks tasks and standalone-ifies goals whose group is missing", () => {
    const data: AppData = {
      ...fixture(),
      tasks: [
        ...fixture().tasks,
        task("orphan-task", { goalGroupId: "nope", order: 8 }),
        task("linked-task", { goalGroupId: "g1", order: 9 }),
      ],
      goals: [...fixture().goals, goal("orphan-goal", "c1", 7, { groupId: "nope" })],
    };
    const pruned = pruneOrphanGoalGroupLinks(data);
    expect(pruned.tasks.find((t) => t.id === "orphan-task")?.goalGroupId).toBeUndefined();
    expect(pruned.tasks.find((t) => t.id === "linked-task")?.goalGroupId).toBe("g1");
    expect(pruned.goals.find((g) => g.id === "orphan-goal")?.groupId).toBeUndefined();
    expect(openGoals(pruned.goals, "c1").map((g) => g.id)).toContain("orphan-goal");
    // No orphans -> same object (no needless re-render/sync churn).
    expect(pruneOrphanGoalGroupLinks(pruned)).toBe(pruned);
  });
});

describe("review 4: untouched New group reuse", () => {
  it("findUntouchedNewGroup finds an empty New group and rejects a used one", () => {
    const empty: AppData = {
      ...fixture(),
      goalGroups: [...(fixture().goalGroups ?? []), group("fresh", "c1", 5, { title: "New group" })],
    };
    expect(findUntouchedNewGroup(empty, "c1")?.id).toBe("fresh");

    const withGoal: AppData = {
      ...empty,
      goals: [...empty.goals, goal("fresh-goal", "c1", 9, { groupId: "fresh" })],
    };
    expect(findUntouchedNewGroup(withGoal, "c1")).toBeNull();

    // Wrong category / renamed groups never match.
    expect(findUntouchedNewGroup(empty, "c2")).toBeNull();
  });

  it("also reuses an untouched New heading (legacy New group kept for old data)", () => {
    const data: AppData = {
      ...fixture(),
      goalGroups: [...(fixture().goalGroups ?? []), group("fresh2", "c1", 6, { title: "New heading" })],
    };
    expect(findUntouchedNewGroup(data, "c1")?.id).toBe("fresh2");
  });
});

describe("review 6: undo snapshots for goal and group deletion", () => {
  it("restoreGoal brings back only the deleted goal", () => {
    const data = fixture();
    const solo = data.goals.find((g) => g.id === "solo")!;
    const deleted = deleteGoalGroup(data, "g1", "keep", NOW); // unrelated change
    void deleted;
    const afterDelete: AppData = {
      ...data,
      goals: data.goals.map((g) => (g.id === "solo" ? { ...g, deletedAt: NOW } : g)),
    };
    const restored = restoreGoal(afterDelete, solo, "2026-12-12T11:00:00.000Z");
    const back = restored.goals.find((g) => g.id === "solo")!;
    expect(back.deletedAt).toBeUndefined();
    expect(back.title).toBe("solo");
    expect(openGoals(restored.goals, "c1").map((g) => g.id)).toEqual(["solo"]);
  });

  it("goalGroupDeleteSnapshot + restoreGoalGroupDelete undo a delete-items deletion", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;
    expect(snapshot.group.id).toBe("g1");
    expect(snapshot.goals.map((g) => g.id).sort()).toEqual(["in-group", "in-group-done"]);
    expect(snapshot.tasks.map((t) => t.id)).toContain("grouped-sub");

    const deleted = deleteGoalGroup(data, "g1", "delete", NOW);
    expect(deleted.goals.find((g) => g.id === "in-group")?.deletedAt).toBe(NOW);

    const restored = restoreGoalGroupDelete(deleted, snapshot, "2026-12-12T11:00:00.000Z");
    expect(restored.goalGroups?.find((g) => g.id === "g1")?.deletedAt).toBeUndefined();
    expect(restored.goals.find((g) => g.id === "in-group")?.deletedAt).toBeUndefined();
    expect(restored.goals.find((g) => g.id === "in-group")?.groupId).toBe("g1");
    for (const id of ["grouped", "grouped-done", "grouped-sub", "grouped-archived"]) {
      expect(restored.tasks.find((t) => t.id === id)?.deletedAt).toBeUndefined();
    }
    // Untouched records stay untouched.
    expect(restored.tasks.find((t) => t.id === "plain")?.deletedAt).toBeUndefined();
    expect(restored.goals.find((g) => g.id === "solo")?.deletedAt).toBeUndefined();
  });

  it("undoing a keep-items deletion relinks tasks and re-groups goals", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;
    const kept = deleteGoalGroup(data, "g1", "keep", NOW);
    expect(kept.tasks.find((t) => t.id === "grouped")?.goalGroupId).toBeUndefined();
    const restored = restoreGoalGroupDelete(kept, snapshot, "2026-12-12T11:00:00.000Z");
    expect(restored.tasks.find((t) => t.id === "grouped")?.goalGroupId).toBe("g1");
    expect(restored.goals.find((g) => g.id === "in-group")?.groupId).toBe("g1");
  });
});

describe("backward compatibility", () => {
  it("pre-GG-01 v4 data (no goalGroups, no group links) loads unchanged", () => {
    const { goalGroups: _goalGroups, goals, tasks, ...rest } = fixture();
    const legacyGoals = goals.map(({ groupId: _g, ...g }) => g);
    const legacyTasks = tasks.map(({ goalGroupId: _t, ...t }) => t);
    const legacy = { ...rest, goals: legacyGoals, tasks: legacyTasks };
    expect("goalGroups" in legacy).toBe(false);

    const parsed = parseAppData(JSON.parse(JSON.stringify(legacy)));
    expect(parsed.goalGroups ?? []).toEqual([]);
    expect(parsed.goals).toHaveLength(legacyGoals.length);
    // Every legacy goal is standalone, so the main list is exactly as before.
    expect(openGoals(parsed.goals, "c1").map((g) => g.id)).toEqual(["solo", "in-group"]);
    expect(AppDataSchema.safeParse(legacy).success).toBe(true);
  });

  it("a damaged group record costs only that record", () => {
    const data = fixture();
    const damaged = {
      ...data,
      goalGroups: [...(data.goalGroups ?? []), { id: "bad", title: 42 }],
    };
    const parsed = parseAppData(JSON.parse(JSON.stringify(damaged)));
    expect(parsed.goalGroups?.map((g) => g.id)).toEqual(["g1", "g2", "g3"]);
  });

  it("deleting a category tombstones its groups too", () => {
    const data = fixture();
    const next = deleteCategory(data, "c1", NOW);
    expect(next.goalGroups?.find((g) => g.id === "g1")?.deletedAt).toBe(NOW);
    expect(next.goalGroups?.find((g) => g.id === "g3")?.deletedAt).toBeUndefined();
  });
});
