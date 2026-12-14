import { describe, expect, it } from "vitest";
import { categoryTaskIds, countCategoryGoalItems, countCategoryTasks, deleteCategory, undoCategoryDelete } from "./categories";
import { newerStamp } from "./stamp";
import {
  defaultData,
  makeCalorieEntry,
  makeCategory,
  makeGoal,
  makeGoalGroup,
  makeHabit,
  makeTask,
  type AppData,
  type Category,
  type Task,
} from "./model";

const NOW = "2026-11-21T12:00:00.000Z";
const OLD = "2026-01-01T00:00:00.000Z";
const DAY = "2026-11-21";

function fixture() {
  const cat = makeCategory("Math", 0);
  const other = makeCategory("Physics", 1);

  // A tree that spans categories: the child and grandchild of an owned task
  // live in a different category but must still go away with the parent.
  const top = { ...makeTask(DAY, "Top", 0), id: "top", categoryId: cat.id };
  const done = { ...makeTask(DAY, "Done", 1), id: "done", categoryId: cat.id, done: true };
  const sub = { ...makeTask(DAY, "Sub", 2), id: "sub", parentId: "top", categoryId: cat.id };
  const cross = {
    ...makeTask(DAY, "Cross", 3),
    id: "cross",
    parentId: "sub",
    categoryId: other.id,
  };
  const grandchild = {
    ...makeTask(DAY, "Grandchild", 4),
    id: "grandchild",
    parentId: "cross",
    categoryId: other.id,
  };
  const template = {
    ...makeTask(DAY, "Template", 5),
    id: "template",
    categoryId: cat.id,
    rrule: "daily",
  };
  const occurrence = {
    ...makeTask(DAY, "Occurrence", 6),
    id: "occurrence",
    categoryId: cat.id,
    seriesId: "template",
  };
  const alreadyDeleted = {
    ...makeTask(DAY, "Already deleted", 7),
    id: "already-deleted",
    categoryId: cat.id,
    deletedAt: OLD,
  };
  const unrelated = { ...makeTask(DAY, "Other", 8), id: "other", categoryId: other.id };

  const tasks: Task[] = [
    top,
    done,
    sub,
    cross,
    grandchild,
    template,
    occurrence,
    alreadyDeleted,
    unrelated,
  ];
  const data: AppData = { ...defaultData(), categories: [cat, other], tasks };
  return {
    cat,
    other,
    top,
    done,
    sub,
    cross,
    grandchild,
    template,
    occurrence,
    alreadyDeleted,
    unrelated,
    data,
    tasks,
    // Every live task that a delete must tombstone (the already-deleted one is excluded).
    tombstonedIds: [
      "top",
      "done",
      "sub",
      "cross",
      "grandchild",
      "template",
      "occurrence",
    ],
  };
}

describe("deleteCategory — always deletes its tasks", () => {
  it("tombstones the category and every owned task, descendant, template and occurrence", () => {
    const { cat, other, data, tombstonedIds, unrelated, alreadyDeleted } = fixture();
    const next = deleteCategory(data, cat.id, NOW);

    expect(next).not.toBe(data);
    // The tombstone stamp never regresses: the factory stamp can be newer
    // than the injected `now`.
    expect(next.categories.find((c) => c.id === cat.id)).toMatchObject({
      deletedAt: NOW,
      updatedAt: newerStamp(NOW, cat.updatedAt),
      archived: false,
      name: cat.name,
      color: cat.color,
    });
    expect(next.categories.find((c) => c.id === other.id)).toBe(other);

    for (const id of tombstonedIds) {
      const before = data.tasks.find((t) => t.id === id)!;
      expect(next.tasks.find((t) => t.id === id)).toMatchObject({
        deletedAt: NOW,
        updatedAt: newerStamp(NOW, before.updatedAt),
      });
    }
    // Already-deleted tasks are never re-tombstoned; unrelated tasks are untouched.
    expect(next.tasks.find((t) => t.id === alreadyDeleted.id)).toBe(alreadyDeleted);
    expect(next.tasks.find((t) => t.id === unrelated.id)).toBe(unrelated);
    expect(next.tasks.find((t) => t.id === unrelated.id)?.deletedAt).toBeUndefined();
    expect(next.tasks.map((t) => t.id)).toEqual(data.tasks.map((t) => t.id));
  });

  it("keeps task fields and order intact while stamping the tombstone", () => {
    const { cat, top, cross, data } = fixture();
    const next = deleteCategory(data, cat.id, NOW);

    const nTop = next.tasks.find((t) => t.id === top.id)!;
    expect(nTop).toMatchObject({
      title: top.title,
      date: top.date,
      categoryId: top.categoryId,
      parentId: top.parentId,
      order: top.order,
      done: top.done,
      deletedAt: NOW,
      updatedAt: newerStamp(NOW, top.updatedAt),
    });
    // A cross-category child keeps its own categoryId; it is deleted, not reassigned.
    expect(next.tasks.find((t) => t.id === cross.id)).toMatchObject({
      categoryId: cross.categoryId,
      deletedAt: NOW,
    });
  });

  it("soft-deletes goals, unlinks habits and clears the LetCode setting, never touching calories", () => {
    const { cat, other, data } = fixture();
    const goal = { ...makeGoal(cat.id, "Goal", 0), id: "goal" };
    const otherGoal = { ...makeGoal(other.id, "Other goal", 0), id: "other-goal" };
    const habit = { ...makeHabit("Habit", cat.id, DAY), id: "habit" };
    const otherHabit = { ...makeHabit("Other", other.id, DAY), id: "other-habit" };
    const calories = [makeCalorieEntry(DAY, 550, "lunch")];
    const full: AppData = {
      ...data,
      goals: [goal, otherGoal],
      habits: [habit, otherHabit],
      calories,
      settings: { ...data.settings, letcodeCategoryId: cat.id },
    };

    const next = deleteCategory(full, cat.id, NOW);

    expect(next.goals.find((g) => g.id === goal.id)).toMatchObject({
      deletedAt: NOW,
      updatedAt: newerStamp(NOW, goal.updatedAt),
    });
    expect(next.goals.find((g) => g.id === otherGoal.id)).toBe(otherGoal);
    expect(next.habits.find((h) => h.id === habit.id)).toMatchObject({
      categoryId: null,
      updatedAt: newerStamp(NOW, habit.updatedAt),
      title: habit.title,
    });
    expect(next.habits.find((h) => h.id === habit.id)?.deletedAt).toBeUndefined();
    expect(next.habits.find((h) => h.id === otherHabit.id)).toBe(otherHabit);
    expect(next.settings.letcodeCategoryId).toBeUndefined();
    expect(next.calories).toBe(calories);
    expect(next.settings.dailyCalorieGoal).toBe(full.settings.dailyCalorieGoal);
  });

  it("returns the same object for a missing or already-deleted category", () => {
    const { cat, data } = fixture();
    expect(deleteCategory(data, "missing", NOW)).toBe(data);

    const tombstoned: Category = { ...cat, deletedAt: OLD };
    const already: AppData = { ...data, categories: [tombstoned] };
    expect(deleteCategory(already, cat.id, NOW)).toBe(already);
  });

  it("can delete an archived category and its tasks", () => {
    const { cat, data } = fixture();
    const archived: AppData = {
      ...data,
      categories: data.categories.map((c) => (c.id === cat.id ? { ...c, archived: true } : c)),
    };
    const next = deleteCategory(archived, cat.id, NOW);

    expect(next.categories.find((c) => c.id === cat.id)).toMatchObject({
      archived: true,
      deletedAt: NOW,
      updatedAt: newerStamp(NOW, cat.updatedAt),
    });
    for (const id of fixture().tombstonedIds) {
      expect(next.tasks.find((t) => t.id === id)?.deletedAt).toBe(NOW);
    }
    // No live task is merely uncategorised; the deleted ones keep their ids.
    expect(next.tasks.some((t) => t.categoryId === cat.id && !t.deletedAt)).toBe(false);
    expect(next.tasks.map((t) => t.id)).toEqual(archived.tasks.map((t) => t.id));
  });

  it("stamps tombstones past a future-dated hub row so the delete wins last-write-wins", () => {
    const FUTURE = "2099-01-01T00:00:00.000Z";
    const { cat, data } = fixture();
    const future: AppData = {
      ...data,
      categories: data.categories.map((c) => (c.id === cat.id ? { ...c, updatedAt: FUTURE } : c)),
      tasks: data.tasks.map((t) => (t.categoryId === cat.id ? { ...t, updatedAt: FUTURE } : t)),
      goals: [{ ...makeGoal(cat.id, "Future goal", 0), id: "future-goal", updatedAt: FUTURE }],
      goalGroups: [{ ...makeGoalGroup(cat.id, "Future heading", 0), id: "future-heading", updatedAt: FUTURE }],
    };
    const next = deleteCategory(future, cat.id, NOW);
    const category = next.categories.find((c) => c.id === cat.id)!;
    expect(category.deletedAt).toBe(NOW);
    expect(category.updatedAt > FUTURE).toBe(true);
    for (const before of future.tasks.filter((t) => t.categoryId === cat.id && !t.deletedAt)) {
      const after = next.tasks.find((t) => t.id === before.id)!;
      expect(after.deletedAt).toBe(NOW);
      expect(after.updatedAt > FUTURE).toBe(true);
    }
    expect(Date.parse(next.goals.find((g) => g.id === "future-goal")!.updatedAt)).toBeGreaterThan(
      Date.parse(FUTURE),
    );
    expect(
      Date.parse(next.goalGroups?.find((g) => g.id === "future-heading")!.updatedAt ?? ""),
    ).toBeGreaterThan(Date.parse(FUTURE));
  });
});

describe("categoryTaskIds / countCategoryTasks", () => {
  it("counts and collects every task the delete would tombstone", () => {
    const { cat, other, data, tombstonedIds } = fixture();
    const ids = categoryTaskIds(data, cat.id);

    expect([...ids].sort()).toEqual([...tombstonedIds].sort());
    expect(ids.size).toBe(tombstonedIds.length);
    expect(countCategoryTasks(data, cat.id)).toBe(tombstonedIds.length);
    // `other` owns cross, grandchild and unrelated: three live tasks. The
    // cross-category child/grandchild are also reached from `sub` above.
    expect(countCategoryTasks(data, other.id)).toBe(3);
  });

  it("excludes already-deleted tasks and is stable with the tombstone set", () => {
    const { cat, data } = fixture();
    expect(categoryTaskIds(data, cat.id).has("already-deleted")).toBe(false);
    expect(countCategoryTasks(data, cat.id)).toBe(7);

    const next = deleteCategory(data, cat.id, NOW);
    // The count still describes what would be tombstoned: no live owned tasks remain.
    expect(countCategoryTasks(next, cat.id)).toBe(0);
    expect(categoryTaskIds(next, cat.id).size).toBe(0);
  });

  it("returns zero for a missing category", () => {
    const { data } = fixture();
    expect(categoryTaskIds(data, "missing").size).toBe(0);
    expect(countCategoryTasks(data, "missing")).toBe(0);
  });

  it("owns a live task whose parent lives in another category, plus its descendants", () => {
    const { cat, other, data } = fixture();
    const foreignParent = {
      ...makeTask(DAY, "Foreign parent", 9),
      id: "foreign-parent",
      categoryId: other.id,
    };
    const ownedChild = {
      ...makeTask(DAY, "Owned child", 10),
      id: "owned-child",
      parentId: "foreign-parent",
      categoryId: cat.id,
    };
    const grandchild = {
      ...makeTask(DAY, "Owned grandchild", 11),
      id: "owned-grandchild",
      parentId: "owned-child",
      categoryId: other.id,
    };
    const full: AppData = {
      ...data,
      tasks: [...data.tasks, foreignParent, ownedChild, grandchild],
    };

    const ids = categoryTaskIds(full, cat.id);
    // The foreign parent is not owned and not a descendant of an owned task.
    expect(ids.has("foreign-parent")).toBe(false);
    expect(ids.has("owned-child")).toBe(true);
    expect(ids.has("owned-grandchild")).toBe(true);

    const next = deleteCategory(full, cat.id, NOW);
    expect(next.tasks.find((t) => t.id === "foreign-parent")).toBe(foreignParent);
    expect(next.tasks.find((t) => t.id === "owned-child")).toMatchObject({ deletedAt: NOW });
    expect(next.tasks.find((t) => t.id === "owned-grandchild")).toMatchObject({ deletedAt: NOW });
  });

  it("counts the live goals and headings a delete also tombstones", () => {
    const { cat, other, data } = fixture();
    const full: AppData = {
      ...data,
      goals: [
        { ...makeGoal(cat.id, "One", 0), id: "goal-one" },
        { ...makeGoal(cat.id, "Gone", 0), id: "goal-gone", deletedAt: NOW },
        { ...makeGoal(other.id, "Other", 0), id: "goal-other" },
      ],
      goalGroups: [
        { ...makeGoalGroup(cat.id, "H1", 0), id: "heading-one" },
        { ...makeGoalGroup(cat.id, "H2", 1), id: "heading-gone", deletedAt: NOW },
        { ...makeGoalGroup(other.id, "H3", 0), id: "heading-other" },
      ],
    };
    expect(countCategoryGoalItems(full, cat.id)).toEqual({ goals: 1, headings: 1 });
    expect(countCategoryGoalItems(full, "missing")).toEqual({ goals: 0, headings: 0 });
    // Deleting the subject takes them all out of the counts.
    const next = deleteCategory(full, cat.id, NOW);
    expect(countCategoryGoalItems(next, cat.id)).toEqual({ goals: 0, headings: 0 });
  });
});

describe("undoCategoryDelete", () => {
  it("restores only what the delete touched, newer than the delete, and keeps later changes", () => {
    const cat = makeCategory("Math", 0);
    const mine = { ...makeTask(DAY, "mine", 0), categoryId: cat.id, updatedAt: OLD };
    const other = { ...makeTask(DAY, "other", 1), updatedAt: OLD };
    const before: AppData = { ...defaultData(), categories: [cat], tasks: [mine, other] };
    const after = deleteCategory(before, cat.id, NOW);
    const added = makeTask(DAY, "added afterwards", 2);
    const current: AppData = { ...after, tasks: [...after.tasks, added] };

    // Same clock reading as the delete: the restore must still be strictly newer.
    const undone = undoCategoryDelete(current, before, after, NOW);

    const restored = undone.tasks.find((t) => t.id === mine.id)!;
    expect(restored.deletedAt).toBeUndefined();
    expect(Date.parse(restored.updatedAt)).toBeGreaterThan(Date.parse(NOW));
    expect(undone.categories[0].deletedAt).toBeUndefined();
    expect(Date.parse(undone.categories[0].updatedAt)).toBeGreaterThan(Date.parse(NOW));
    expect(undone.tasks.find((t) => t.id === other.id)).toBe(other);
    expect(undone.tasks.find((t) => t.id === added.id)).toBe(added);
  });
});
