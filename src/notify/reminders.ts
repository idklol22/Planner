/** My pending-task reminders: what to say and when to say it.
 *
 *  Reminders fire every `intervalHours` from 08:00 local time and never inside
 *  the quiet window. The clock is always injected, so tests (and whatever
 *  scheduler wraps this later) decide what "now" is. The on/off switch itself
 *  (`settings.reminders`) is the caller's decision; these helpers compute what
 *  a reminder would say and when one would fire. */

import type { Category, Task } from "../domain/model";
import type { ISODate } from "../domain/dates";
import { sectionsForDay } from "../domain/tasks";
import { ALLOWED_INTERVAL_HOURS, DEFAULT_NOTIFY_SETTINGS, parseClock } from "./settings";
import type { NotifyMessage, NotifySettings } from "./settings";

/** The first reminder of a day fires at 08:00 local time. */
export const REMINDER_FIRST_HOUR = 8;

/** Reminder bodies name at most 4 titles; the rest becomes "and N more". */
export const REMINDER_MAX_NAMES = 4;

/** Ceiling on the scheduling search, so a settings value that silences every
 *  fire time of every day cannot loop forever. */
const MAX_STEPS = 512;

/** Titles of the live, not-done, top-level tasks of `date` in the chosen
 *  lists, ordered the way the day view shows them: category order first, task
 *  order within a category, uncategorised tasks last. Picking specific lists
 *  leaves out the tasks of every other list, uncategorised ones included. */
export function pendingForReminder(
  tasks: Task[],
  categories: Category[],
  date: ISODate,
  settings: NotifySettings,
): string[] {
  const chosen = settings.categoryIds === "all" ? null : new Set(settings.categoryIds);
  const titles: string[] = [];
  for (const section of sectionsForDay(tasks, categories, date, { showCompleted: false })) {
    if (chosen && (section.category === null || !chosen.has(section.category.id))) continue;
    for (const task of section.tasks) titles.push(task.title);
  }
  return titles;
}

/** "Pending tasks" / "Pending: A, B, C, D" with at most 4 names, then "and N
 *  more". An empty list is no reminder at all: null. */
export function reminderText(titles: string[]): NotifyMessage | null {
  if (titles.length === 0) return null;
  const shown = titles.slice(0, REMINDER_MAX_NAMES);
  const more = titles.length - shown.length;
  const list = more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(", ");
  return { title: "Pending tasks", body: `Pending: ${list}` };
}

/** True inside the quiet window [quietStart, quietEnd). A window that wraps
 *  past midnight covers both sides of it; equal ends mean no quiet time. A
 *  quiet time that fails to parse is ignored rather than silencing the day. */
export function inQuietWindow(date: Date, settings: NotifySettings): boolean {
  const start = parseClock(settings.quietStart);
  const end = parseClock(settings.quietEnd);
  if (start === null || end === null || start === end) return false;
  const minutes = date.getHours() * 60 + date.getMinutes();
  return start < end ? minutes >= start && minutes < end : minutes >= start || minutes < end;
}

/** The next `count` fire times after `now`: every `intervalHours` from 08:00
 *  local time, skipping the ones that land in the quiet window. Pure: `now`
 *  is a parameter, never the real clock. */
export function nextReminderTimes(now: Date, settings: NotifySettings, count = 3): Date[] {
  const step = (ALLOWED_INTERVAL_HOURS as readonly number[]).includes(settings.intervalHours)
    ? settings.intervalHours
    : DEFAULT_NOTIFY_SETTINGS.intervalHours;
  const out: Date[] = [];
  for (let k = 0; out.length < count && k < MAX_STEPS; k++) {
    // Local wall-clock arithmetic (not +ms) so a DST change never shifts the grid.
    const at = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
      REMINDER_FIRST_HOUR + k * step,
    );
    if (at.getTime() <= now.getTime()) continue; // only future fires
    if (inQuietWindow(at, settings)) continue;
    out.push(at);
  }
  return out;
}
