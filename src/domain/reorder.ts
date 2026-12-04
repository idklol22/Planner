/** Pure reordering for the day list: drag and drop and Alt+arrows. */
import type { Task } from "./model";
import { newerStamp } from "./stamp";
import { tasksForDay } from "./tasks";

/** The live top-level tasks of one section on a day, in display order. With
 *  `liveCategoryIds`, Inbox (null) also holds tasks whose category is gone. */
export function groupFor(
  tasks: Task[],
  date: string,
  categoryId: string | null,
  liveCategoryIds?: ReadonlySet<string>,
): Task[] {
  return tasksForDay(tasks, date).filter((t) => {
    if (categoryId !== null) return t.categoryId === categoryId;
    return !t.categoryId || (!!liveCategoryIds && !liveCategoryIds.has(t.categoryId));
  });
}

/**
 * Put a task at `targetIndex` of a section and renumber that section 0..n-1.
 * Only rows whose order or categoryId changed get a new updatedAt; a no-op
 * returns the same array. Subtasks are untouched: the app does not keep their
 * categoryId in step with the parent's.
 */
export function moveTask(
  tasks: Task[],
  taskId: string,
  targetCategoryId: string | null,
  targetIndex: number,
  stamp: string,
  liveCategoryIds?: ReadonlySet<string>,
): Task[] {
  const task = tasks.find((t) => t.id === taskId);
  if (!task || task.parentId || task.deletedAt || task.archivedAt) return tasks;

  const group = groupFor(tasks, task.date, targetCategoryId, liveCategoryIds);
  const from = group.findIndex((t) => t.id === taskId);
  const others = group.filter((t) => t.id !== taskId);
  const to = Math.max(0, Math.min(targetIndex, others.length));
  if (from === to) return tasks;

  // A move inside Inbox keeps a stale (archived) category id as it is.
  const categoryId = from >= 0 ? task.categoryId : targetCategoryId;
  others.splice(to, 0, task);

  const changed = new Map<string, Task>();
  others.forEach((t, order) => {
    const nextCategory = t.id === taskId ? categoryId : t.categoryId;
    if (t.order === order && t.categoryId === nextCategory) return;
    changed.set(t.id, { ...t, order, categoryId: nextCategory, updatedAt: newerStamp(stamp, t.updatedAt) });
  });
  return changed.size ? tasks.map((t) => changed.get(t.id) ?? t) : tasks;
}

/**
 * Translate a position among the visible rows (the moved one excluded) into an
 * index in the full section, which may also hold hidden completed tasks.
 */
export function dropIndex(
  groupIds: readonly string[],
  movedId: string,
  visibleIds: readonly string[],
  visibleIndex: number,
): number {
  const group = groupIds.filter((id) => id !== movedId);
  const visible = visibleIds.filter((id) => id !== movedId);
  if (visibleIndex <= 0 && !visible.length) return 0;
  if (visibleIndex < visible.length) return Math.max(0, group.indexOf(visible[Math.max(0, visibleIndex)]));
  return visible.length ? group.indexOf(visible[visible.length - 1]) + 1 : group.length;
}

export interface VisibleGroup {
  categoryId: string | null;
  ids: string[];
}

/** One keyboard step up (-1) or down (1), crossing sections at the edges. */
export function stepTarget(
  groups: readonly VisibleGroup[],
  id: string,
  direction: -1 | 1,
): { categoryId: string | null; visibleIndex: number } | null {
  const g = groups.findIndex((group) => group.ids.includes(id));
  if (g < 0) return null;
  const at = groups[g].ids.indexOf(id) + direction;
  if (at >= 0 && at < groups[g].ids.length) return { categoryId: groups[g].categoryId, visibleIndex: at };
  const next = groups[g + direction];
  if (!next) return null;
  return { categoryId: next.categoryId, visibleIndex: direction < 0 ? next.ids.length : 0 };
}
