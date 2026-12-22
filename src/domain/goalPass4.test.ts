import { describe, expect, it } from "vitest";
import { deleteCategory, undoCategoryDelete } from "./categories";
import {
  applyGoalGroupOrder,
  deleteGoalGroup,
  goalGroupDeleteSnapshot,
  goalSubjectExists,
  otherDayTasksHint,
  reorderedIds,
  restoreGoal,
  restoreGoalGroupDelete,
  tasksInGroupOnOtherDays,
} from "./goals";
import { materializeOccurrences } from "./recurrence";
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
const FUTURE = "2099-06-01T12:00:00.000Z";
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
    goalGroups: [group("g1", "c1", 0), group("g2", "c1", 1)],
    goals: [goal("solo", "c1", 0), goal("in-g1", "c1", 0, { groupId: "g1" })],
    tasks: [task("linked", { goalGroupId: "g1" })],
  };
}

describe("GQ pass 4: a goal subject must exist to host goals", () => {
  it("accepts live and archived subjects, rejects missing and deleted ones", () => {
    const data = fixture();
    expect(goalSubjectExists(data, "c1")).toBe(true);
    const archived: AppData = {
      ...data,
      categories: data.categories.map((c) => (c.id === "c1" ? { ...c, archived: true } : c)),
    };
    // Archived subjects keep their goals for a later restore.
    expect(goalSubjectExists(archived, "c1")).toBe(true);
    const deleted: AppData = {
      ...data,
      categories: data.categories.map((c) => (c.id === "c1" ? { ...c, deletedAt: NOW } : c)),
    };
    expect(goalSubjectExists(deleted, "c1")).toBe(false);
    expect(goalSubjectExists(data, "missing")).toBe(false);
    expect(goalSubjectExists(data, null)).toBe(false);
    expect(goalSubjectExists(data, undefined)).toBe(false);
  });
});

describe("GQ pass 4: undoing a goal never revives it into a deleted subject", () => {
  it("leaves a goal deleted when its subject was deleted meanwhile", () => {
    const data = fixture();
    const victim = data.goals.find((g) => g.id === "in-g1")!;
    const goalDeleted: AppData = {
      ...data,
      goals: data.goals.map((g) => (g.id === victim.id ? { ...g, deletedAt: NOW } : g)),
    };
    const subjectDeleted = deleteCategory(goalDeleted, "c1", NOW);
    // No visible bucket exists under a tombstoned subject: a no-op, not an
    // invisible live goal.
    expect(restoreGoal(subjectDeleted, victim, LATER)).toBe(subjectDeleted);
  });

  it("still restores into a live or archived subject", () => {
    const data = fixture();
    const victim = data.goals.find((g) => g.id === "in-g1")!;
    const deleted: AppData = {
      ...data,
      goals: data.goals.map((g) => (g.id === victim.id ? { ...g, deletedAt: NOW } : g)),
    };
    expect(restoreGoal(deleted, victim, LATER).goals.find((g) => g.id === victim.id)?.deletedAt).toBeUndefined();
    const archived: AppData = {
      ...deleted,
      categories: deleted.categories.map((c) => (c.id === "c1" ? { ...c, archived: true } : c)),
    };
    expect(restoreGoal(archived, victim, LATER).goals.find((g) => g.id === victim.id)?.deletedAt).toBeUndefined();
  });

  it("the subject's own Undo still brings back what the goal Undo refused", () => {
    const before = fixture();
    const victim = before.goals.find((g) => g.id === "in-g1")!;
    const after = deleteCategory(before, "c1", NOW);
    const goalUndo = restoreGoal(after, victim, LATER);
    expect(goalUndo).toBe(after);
    const subjectUndo = undoCategoryDelete(goalUndo, before, after, LATER);
    expect(subjectUndo.categories.find((c) => c.id === "c1")?.deletedAt).toBeUndefined();
    expect(subjectUndo.goals.find((g) => g.id === victim.id)?.deletedAt).toBeUndefined();
  });

  it("a heading Undo is a no-op when the heading's subject was deleted", () => {
    const data = fixture();
    const snapshot = goalGroupDeleteSnapshot(data, "g1")!;
    const kept = deleteGoalGroup(data, "g1", "keep", NOW);
    const subjectDeleted = deleteCategory(kept, "c1", NOW);
    expect(restoreGoalGroupDelete(subjectDeleted, snapshot, LATER)).toBe(subjectDeleted);
  });
});

describe("GQ pass 4: an older subject Undo keeps records revived since", () => {
  it("does not re-delete a goal or task restored after the subject delete", () => {
    const cat = { ...makeCategory("Math", 0), id: "c1" };
    const mine = { ...makeTask(DAY, "mine", 0), categoryId: cat.id, id: "task", updatedAt: NOW };
    const myGoal = { ...makeGoal(cat.id, "goal", 0), id: "goal", updatedAt: NOW };
    const before: AppData = {
      ...defaultData(),
      categories: [cat],
      tasks: [mine],
      goals: [myGoal],
    };
    const after = deleteCategory(before, cat.id, NOW);
    // Another toast's Undo revived both in the meantime (new objects).
    const revivedTask = { ...after.tasks[0], deletedAt: undefined, updatedAt: LATER };
    const revivedGoal = { ...after.goals[0], deletedAt: undefined, updatedAt: LATER };
    const current: AppData = { ...after, tasks: [revivedTask], goals: [revivedGoal] };

    const undone = undoCategoryDelete(current, before, after, LATER);
    expect(undone.tasks[0]).toBe(revivedTask);
    expect(undone.goals[0]).toBe(revivedGoal);
    // The subject itself is still restored.
    expect(undone.categories[0].deletedAt).toBeUndefined();
  });
});

describe("GQ pass 4: heading order can be changed", () => {
  it("renumbers the moved headings, never regresses a stamp and keeps the rest", () => {
    const a = { ...group("a", "c1", 0), updatedAt: FUTURE };
    const b = { ...group("b", "c1", 1), updatedAt: "2026-12-15T09:00:00.000Z" };
    const other = group("x", "c2", 5);
    const next = applyGoalGroupOrder([a, b, other], ["b", "a"], NOW);
    expect(next.find((g) => g.id === "b")).toMatchObject({ order: 0, updatedAt: NOW });
    const moved = next.find((g) => g.id === "a")!;
    expect(moved.order).toBe(1);
    expect(Date.parse(moved.updatedAt)).toBeGreaterThan(Date.parse(FUTURE));
    expect(next.find((g) => g.id === "x")).toBe(other);
    // Applying the same order again is identity-preserving.
    expect(applyGoalGroupOrder(next, ["b", "a"], NOW).find((g) => g.id === "b")).toBe(
      next.find((g) => g.id === "b"),
    );
  });

  it("reuses the goal reorder helper for headings", () => {
    const groups = [group("a", "c1", 0), group("b", "c1", 1), group("c", "c1", 2)];
    expect(reorderedIds(groups, "c", 0)).toEqual(["c", "a", "b"]);
    expect(reorderedIds(groups, "a", 9)).toEqual(["b", "c", "a"]);
    expect(reorderedIds(groups, "missing", 1)).toEqual(["a", "b", "c"]);
  });
});

describe("GQ pass 4: recurring occurrences inherit the heading link", () => {
  it("copies a live template's goalGroupId onto each occurrence", () => {
    const template: Task = {
      ...makeTask(DAY, "weekly review", 0),
      rrule: "daily",
      goalGroupId: "g1",
    };
    const [occurrence] = materializeOccurrences([template], ["2026-12-16"], NOW);
    expect(occurrence.goalGroupId).toBe("g1");
    expect(occurrence.seriesId).toBe(template.id);
  });

  it("does not invent a link for an unlinked template", () => {
    const template: Task = { ...makeTask(DAY, "plain repeat", 0), rrule: "daily" };
    const [occurrence] = materializeOccurrences([template], ["2026-12-16"], NOW);
    expect("goalGroupId" in occurrence).toBe(false);
  });
});

describe("GQ pass 4: recurring copies do not flood the other-day hint", () => {
  it("counts a repeating linked task once, by its template, not per occurrence", () => {
    const template = task("repeat", { goalGroupId: "g1", rrule: "daily" });
    const copies = ["2026-12-16", "2026-12-17", "2026-12-18"].map((date, i) =>
      task(`copy-${i}`, { goalGroupId: "g1", date, seriesId: template.id }),
    );
    const tasks = [template, ...copies];
    // On the template's own day the series is already represented there.
    expect(tasksInGroupOnOtherDays(tasks, "g1", DAY)).toBe(0);
    // On any other day the template stands for the series: one, not four.
    expect(tasksInGroupOnOtherDays(tasks, "g1", "2026-12-16")).toBe(1);
    // A non-repeating task moved to another day still gets its hint.
    const moved = task("moved", { goalGroupId: "g1", date: "2026-12-19", order: 9 });
    expect(tasksInGroupOnOtherDays([...tasks, moved], "g1", DAY)).toBe(1);
    expect(otherDayTasksHint(1)).toBe("1 more task on another day");
  });
});
