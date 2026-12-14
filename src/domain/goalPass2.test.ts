import { describe, expect, it } from "vitest";
import {
  applyGoalOrder,
  canRestoreTaskLink,
  deleteGoalGroup,
  goalGroupDeleteSnapshot,
  pruneOrphanGoalGroupLinks,
  reconcileGoalGroupLink,
  restoreGoalGroupDelete,
  type GoalGroupDeleteSnapshot,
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
const FUTURE = "2099-06-01T12:00:00.000Z";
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
    goalGroups: [group("g1", "c1", 0), group("g2", "c2", 0)],
    goals: [goal("solo", "c1", 0), goal("in-g1", "c1", 0, { groupId: "g1" })],
    tasks: [task("plain"), task("grouped", { goalGroupId: "g1" })],
  };
}

describe("GQ pass 2: a heading link must stay renderable", () => {
  it("keeps a live same-subject link untouched (same object)", () => {
    const data = fixture();
    const linked = data.tasks.find((t) => t.id === "grouped")!;
    expect(reconcileGoalGroupLink(data, linked)).toBe(linked);
  });

  it("drops the link when the task moves to another subject or to the inbox", () => {
    const data = fixture();
    const linked = data.tasks.find((t) => t.id === "grouped")!;

    const moved = reconcileGoalGroupLink(data, { ...linked, categoryId: "c2" });
    expect(moved.categoryId).toBe("c2");
    expect(moved.goalGroupId).toBeUndefined();

    const inbox = reconcileGoalGroupLink(data, { ...linked, categoryId: null });
    expect(inbox.categoryId).toBeNull();
    expect(inbox.goalGroupId).toBeUndefined();
  });

  it("drops a link to a deleted heading", () => {
    const data = fixture();
    const linked = data.tasks.find((t) => t.id === "grouped")!;
    const gone: AppData = {
      ...data,
      goalGroups: (data.goalGroups ?? []).map((g) => (g.id === "g1" ? { ...g, deletedAt: NOW } : g)),
    };
    expect(reconcileGoalGroupLink(gone, linked).goalGroupId).toBeUndefined();
  });

  it("never creates a link from nothing", () => {
    const data = fixture();
    const plain = data.tasks.find((t) => t.id === "plain")!;
    expect(reconcileGoalGroupLink(data, plain)).toBe(plain);
  });
});

describe("GQ pass 2: undoing an unlink never clobbers a newer link", () => {
  const live = task("t1");

  it("allows the relink only for a live, still-unlinked task", () => {
    expect(canRestoreTaskLink(live, "g1")).toBe(true);
    expect(canRestoreTaskLink({ ...live, goalGroupId: "g2" }, "g1")).toBe(false);
    expect(canRestoreTaskLink({ ...live, deletedAt: NOW }, "g1")).toBe(false);
    expect(canRestoreTaskLink({ ...live, archivedAt: NOW }, "g1")).toBe(false);
    expect(canRestoreTaskLink(undefined, "g1")).toBe(false);
    expect(canRestoreTaskLink(live, null)).toBe(false);
  });
});

describe("GQ pass 2: load-time link pruning also repairs cross-subject links", () => {
  it("unlinks records whose live heading belongs to another subject, keeping valid ones", () => {
    const data = fixture();
    const crossed: AppData = {
      ...data,
      // g2 is Home's; both records are Study's.
      tasks: data.tasks.map((t) => (t.id === "plain" ? { ...t, goalGroupId: "g2" } : t)),
      goals: data.goals.map((g) => (g.id === "solo" ? { ...g, groupId: "g2" } : g)),
    };
    const pruned = pruneOrphanGoalGroupLinks(crossed);
    expect(pruned.tasks.find((t) => t.id === "plain")?.goalGroupId).toBeUndefined();
    expect(pruned.goals.find((g) => g.id === "solo")?.groupId).toBeUndefined();
    // The same-subject link survives.
    expect(pruned.tasks.find((t) => t.id === "grouped")?.goalGroupId).toBe("g1");
    expect(pruned.goals.find((g) => g.id === "in-g1")?.groupId).toBe("g1");
  });
});

describe("GQ pass 2: undo stamps never regress", () => {  it("recreates a snapshotted heading/goal with a stamp newer than a future-dated copy", () => {
    const snapshot: GoalGroupDeleteSnapshot = {
      group: { ...group("gone", "c1", 0), updatedAt: FUTURE },
      goals: [{ ...goal("gone-goal", "c1", 0, { groupId: "gone" }), updatedAt: FUTURE }],
      tasks: [],
    };
    const restored = restoreGoalGroupDelete(
      { ...defaultData(), categories: [{ ...makeCategory("Study", 0), id: "c1" }] },
      snapshot,
      NOW,
    );
    const restoredGroup = restored.goalGroups?.find((g) => g.id === "gone")!;
    const restoredGoal = restored.goals.find((g) => g.id === "gone-goal")!;
    expect(Date.parse(restoredGroup.updatedAt)).toBeGreaterThan(Date.parse(FUTURE));
    expect(Date.parse(restoredGoal.updatedAt)).toBeGreaterThan(Date.parse(FUTURE));
  });

  it("does not put a task's old heading link back after it moved to another subject", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;
    const kept = deleteGoalGroup(data, "g1", "keep", NOW);
    // Between delete and Undo the user moved the task to Home.
    const moved: AppData = {
      ...kept,
      tasks: kept.tasks.map((t) => (t.id === "grouped" ? { ...t, categoryId: "c2" } : t)),
    };
    const restored = restoreGoalGroupDelete(moved, snapshot, "2026-12-14T13:00:00.000Z");
    const taskNow = restored.tasks.find((t) => t.id === "grouped")!;
    expect(taskNow.categoryId).toBe("c2");
    expect(taskNow.goalGroupId).toBeUndefined();
  });

  it("reorders a lane without regressing a future-dated stamp", () => {
    const first = { ...goal("a", "c1", 0), updatedAt: FUTURE };
    const second = { ...goal("b", "c1", 1), updatedAt: "2026-01-01T00:00:00.000Z" };
    const other = goal("x", "c2", 5);
    const next = applyGoalOrder([first, second, other], ["b", "a"], NOW);
    expect(next.find((g) => g.id === "b")).toMatchObject({ order: 0, updatedAt: NOW });
    const moved = next.find((g) => g.id === "a")!;
    expect(moved.order).toBe(1);
    expect(Date.parse(moved.updatedAt)).toBeGreaterThan(Date.parse(FUTURE));
    // Rows outside the order (and rows already in place) keep their identity.
    expect(next.find((g) => g.id === "x")).toBe(other);
    expect(applyGoalOrder(next, ["b", "a"], NOW).find((g) => g.id === "b")).toBe(
      next.find((g) => g.id === "b"),
    );
  });
});
