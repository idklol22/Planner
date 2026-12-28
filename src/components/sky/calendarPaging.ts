import { addDays, addMonths, monthGrid, weekDates, type ISODate } from "../../domain/dates";
import type { Task } from "../../domain/model";

export type DayCount = { done: number; total: number };

/** Count top-level tasks once for all three panels. Hidden completed rows still count. */
export function calendarCounts(tasks: Task[]) {
  const counts = new Map<ISODate, DayCount>();
  for (const task of tasks) {
    if (task.deletedAt || task.archivedAt || task.parentId) continue;
    const entry = counts.get(task.date) ?? { done: 0, total: 0 };
    entry.total++;
    if (task.done) entry.done++;
    counts.set(task.date, entry);
  }
  return counts;
}

export function adjacentPage(date: ISODate, week: boolean, step: number) {
  return week ? addDays(date, step * 7) : addMonths(date, step);
}

export function calendarPages(date: ISODate, week: boolean) {
  return [-1, 0, 1].map(step => {
    const anchor = adjacentPage(date, week, step);
    return { anchor, days: week ? weekDates(anchor) : monthGrid(anchor) };
  });
}

export function swipeStep(dx: number, dy: number, width: number, elapsed: number) {
  const distance = Math.abs(dx);
  if (distance <= Math.abs(dy) || distance < 22) return 0;
  if (distance < Math.min(width * .18, 68) && distance / Math.max(1, elapsed) < .45) return 0;
  return dx < 0 ? 1 : -1;
}
