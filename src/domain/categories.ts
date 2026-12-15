import type { AppData } from "./model";
import { newerStamp } from "./stamp";

/**
 * Every live task that goes away when a category is deleted: tasks owned by
 * the category plus all live descendants reachable through `parentId` (a
 * child may live in a different category). Already-deleted tasks are never
 * included, so they are never re-tombstoned. Pure.
 */
export function categoryTaskIds(data: AppData, id: string): Set<string> {
  const byParent = new Map<string | null, typeof data.tasks>();
  for (const task of data.tasks) {
    if (task.deletedAt) continue;
    const siblings = byParent.get(task.parentId);
    if (siblings) siblings.push(task);
    else byParent.set(task.parentId, [task]);
  }

  const ids = new Set<string>();
  const visit = (task: (typeof data.tasks)[number]) => {
    if (ids.has(task.id)) return;
    ids.add(task.id);
    for (const child of byParent.get(task.id) ?? []) visit(child);
  };
  // Owned = every live task carrying the category id, at any depth. Walk each
  // one's live descendants so cross-category children and deeper subtasks go too.
  for (const task of data.tasks) {
    if (!task.deletedAt && task.categoryId === id) visit(task);
  }
  return ids;
}

/** Live tasks (open or done, top-level or subtask) that a delete tombstones. */
export function countCategoryTasks(data: AppData, id: string): number {
  return categoryTaskIds(data, id).size;
}

/** Live goals and headings that a category delete also tombstones, so the
 *  confirmation can say what goes with the subject. Pure. */
export function countCategoryGoalItems(
  data: AppData,
  id: string,
): { goals: number; headings: number } {
  return {
    goals: data.goals.filter((g) => g.categoryId === id && !g.deletedAt).length,
    headings: (data.goalGroups ?? []).filter((g) => g.categoryId === id && !g.deletedAt).length,
  };
}

/**
 * Soft-delete a category and clean up every reference to it. Pure: returns a
 * NEW AppData, or the very same object when the category is missing/already
 * deleted. The tombstoned category stays in `categories` so diffOps emits a
 * category op for the hub. Recurring templates follow the rule too: deleting
 * a template stops future materialised occurrences from being created.
 */
export function deleteCategory(data: AppData, id: string, now: string): AppData {
  const category = data.categories.find((c) => c.id === id);
  if (!category || category.deletedAt) return data;

  const taskIds = categoryTaskIds(data, id);
  // Tombstones never carry an older stamp than the record they replace: the
  // hub is last-write-wins, so a plain `now` under a future-dated hub row
  // would be rejected and the subject/tasks would resurrect on the next pull.
  return {
    ...data,
    categories: data.categories.map((c) =>
      c.id === id ? { ...c, deletedAt: now, updatedAt: newerStamp(now, c.updatedAt) } : c,
    ),
    tasks: data.tasks.map((t) =>
      taskIds.has(t.id) ? { ...t, deletedAt: now, updatedAt: newerStamp(now, t.updatedAt) } : t,
    ),
    goals: data.goals.map((g) =>
      g.categoryId === id ? { ...g, deletedAt: now, updatedAt: newerStamp(now, g.updatedAt) } : g,
    ),
    goalGroups: (data.goalGroups ?? []).map((g) =>
      g.categoryId === id && !g.deletedAt
        ? { ...g, deletedAt: now, updatedAt: newerStamp(now, g.updatedAt) }
        : g,
    ),
    habits: data.habits.map((h) =>
      h.categoryId === id ? { ...h, categoryId: null, updatedAt: newerStamp(now, h.updatedAt) } : h,
    ),
    settings:
      data.settings.letcodeCategoryId === id
        ? { ...data.settings, letcodeCategoryId: undefined }
        : data.settings,
  };
}

/**
 * Undo the `deleteCategory` call that turned `before` into `after`: put back
 * only the records it changed, so later edits and synced rows survive.
 * A record is restored only while it is still the exact record the delete
 * left behind: an Undo of another action (a task or goal revived from its own
 * toast) or a synced row replaces it, and this older Undo must not clobber
 * that newer change. Restored records get a new `updatedAt` so the hub keeps
 * the restore, not the deletion.
 */
export function undoCategoryDelete(
  current: AppData,
  before: AppData,
  after: AppData,
  now: string,
): AppData {
  function revive<T extends { id: string; updatedAt: string }>(list: T[], old: T[], deleted: T[]): T[] {
    const kept = new Set(deleted);
    const touched = new Map(old.filter((item) => !kept.has(item)).map((item) => [item.id, item]));
    return list.map((item) => {
      // Still in the post-delete state this Undo owns? Anything else (revived,
      // edited or overwritten since) is newer than the deletion and stays.
      if (!kept.has(item)) return item;
      const original = touched.get(item.id);
      return original ? { ...original, updatedAt: newerStamp(now, item.updatedAt) } : item;
    });
  }

  return {
    ...current,
    categories: revive(current.categories, before.categories, after.categories),
    tasks: revive(current.tasks, before.tasks, after.tasks),
    goals: revive(current.goals, before.goals, after.goals),
    goalGroups: revive(current.goalGroups ?? [], before.goalGroups ?? [], after.goalGroups ?? []),
    habits: revive(current.habits, before.habits, after.habits),
    settings:
      before.settings.letcodeCategoryId !== after.settings.letcodeCategoryId
        ? { ...current.settings, letcodeCategoryId: before.settings.letcodeCategoryId }
        : current.settings,
  };
}
