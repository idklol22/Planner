/** Pure builders for the home-screen widget snapshot.
 *
 *  The native bridges read one JSON string. The current Android/iOS widgets
 *  still render `tasks`, while the shared view adds `categories` (done/total)
 *  and `notes`. Both are included in every snapshot so neither bridge has to
 *  change: the self view keeps its task rows, the other view supplies the
 *  counts and note texts the shared widget shows. */

import { todayISO } from "../domain/dates";
import type { AppData } from "../domain/model";
import {
  groupSharedTasks,
  sharedNotesFor,
  tasksForSharedDate,
  type SharedProfile,
  type SharedViewData,
} from "./model";

export interface WidgetCategoryCount {
  name: string;
  done: number;
  total: number;
}

export interface WidgetSnapshot {
  date: string;
  heading: string;
  /** Kept for the existing task-row widget parser. */
  tasks: Array<{ title: string; time: string; done: boolean }>;
  categories: WidgetCategoryCount[];
  notes: string[];
}

function countFromGroups(groups: Array<{ name: string; tasks: Array<{ done?: boolean }> }>) {
  return groups
    .filter((group) => group.tasks.length > 0)
    .map((group) => ({
      name: group.name,
      done: group.tasks.filter((task) => Boolean(task.done)).length,
      total: group.tasks.length,
    }));
}

/** Today's top-level tasks as they were pushed before profile sharing, plus
 *  the category counts the newer widget reads. */
export function selfWidgetSnapshot(data: AppData, date: string = todayISO()): WidgetSnapshot {
  const live = data.tasks
    .filter(
      (task) =>
        task.date === date && !task.deletedAt && !task.archivedAt && !task.parentId,
    )
    .sort((a, b) => a.order - b.order);
  const categories = new Map(data.categories.map((category) => [category.id, category.name]));
  const groups = new Map<string, { name: string; tasks: typeof live }>();
  for (const task of live) {
    const id = task.categoryId ?? "";
    const name = id ? (categories.get(id) ?? "Inbox") : "Inbox";
    const group = groups.get(id) ?? { name, tasks: [] };
    group.tasks.push(task);
    groups.set(id, group);
  }
  return {
    date,
    heading: "Today",
    tasks: live.slice(0, 5).map((task) => ({
      title: task.title,
      time: task.time ?? "",
      done: task.done,
    })),
    categories: countFromGroups([...groups.values()]),
    notes: [],
  };
}

/** Counts and note texts from the read-only snapshot of the other profile. */
export function sharedWidgetSnapshot(
  view: SharedViewData,
  profile: SharedProfile,
  date: string = todayISO(),
): WidgetSnapshot {
  const dayTasks = tasksForSharedDate(view.tasks, date);
  const sections = groupSharedTasks(dayTasks, view.categories);
  return {
    date,
    heading: "Their day",
    // An empty list keeps older widget parsers from showing yesterday's self
    // tasks while the other profile is on screen.
    tasks: [],
    categories: countFromGroups(
      sections.map((section) => ({
        name: section.category?.name ?? "Inbox",
        tasks: section.tasks,
      })),
    ),
    notes: sharedNotesFor(view.notes, profile).map((note) => note.text),
  };
}
