/** Pure builders for the home-screen widget snapshot.
 *
 *  The native bridges read one JSON string. The current Android/iOS widgets
 *  still render `tasks`, while the shared view adds `categories` (done/total)
 *  and `notes`. Both are included in every snapshot so neither bridge has to
 *  change: the self view keeps its task rows, the other view supplies the
 *  counts and note texts the shared widget shows.
 *
 *  The shape below is the canonical bridge contract (see docs/SHARING.md):
 *  `date`, `heading`, `tasks`, `categories`, `notes`. `theme` is an optional
 *  native extension that these builders omit, so both platforms fall back to
 *  their bundled palette. Native parsers tolerate extra keys, so adding a field
 *  here is safe; removing or renaming one is not.
 */

import { todayISO } from "../domain/dates";
import { activeCategories } from "../domain/tasks";
import type { AppData } from "../domain/model";
import {
  groupSharedTasks,
  sharedNotesFor,
  tasksForSharedDate,
  type SharedProfile,
  type SharedViewData,
} from "./model";

/** A row for the legacy task-list parser. Empty `time` means "no time". */
export interface WidgetTaskRow {
  title: string;
  time: string;
  done: boolean;
}

export interface WidgetCategoryCount {
  name: string;
  done: number;
  total: number;
}

export interface WidgetSnapshot {
  date: string;
  heading: string;
  /** Kept for the existing task-row widget parser. */
  tasks: WidgetTaskRow[];
  categories: WidgetCategoryCount[];
  notes: string[];
}

interface CountGroup {
  name: string;
  tasks: Array<{ done?: boolean }>;
}

/** Turn ordered groups into the count rows both platforms render. An empty
 *  group never reaches the bridge, so the widget cannot show a 0/0 progress
 *  bar. */
function countFromGroups(groups: CountGroup[]): WidgetCategoryCount[] {
  return groups
    .filter((group) => group.tasks.length > 0)
    .map((group) => ({
      name: group.name,
      done: group.tasks.filter((task) => Boolean(task.done)).length,
      total: group.tasks.length,
    }));
}

/** Today's top-level tasks as they were pushed before profile sharing, plus
 *  the category counts the newer widget reads.
 *
 *  Counts follow the day view: active categories in `order`, tasks whose
 *  category is missing or not active in "Inbox", last. This keeps both
 *  snapshots in the same order as `groupSharedTasks`. */
export function selfWidgetSnapshot(data: AppData, date: string = todayISO()): WidgetSnapshot {
  const live = data.tasks
    .filter(
      (task) =>
        task.date === date && !task.deletedAt && !task.archivedAt && !task.parentId,
    )
    .sort((a, b) => a.order - b.order);
  const categories = activeCategories(data.categories);
  const byId = new Map(categories.map((category) => [category.id, category]));
  const groups = new Map<string, CountGroup>();
  for (const task of live) {
    const category = task.categoryId ? byId.get(task.categoryId) : undefined;
    // Unknown categories are hidden ones from the day view's perspective;
    // their tasks still belong on the widget, under "Inbox".
    const key = category?.id ?? "";
    const group = groups.get(key) ?? { name: category?.name ?? "Inbox", tasks: [] };
    group.tasks.push(task);
    groups.set(key, group);
  }
  const ordered = categories.map((category) => groups.get(category.id)).filter((g): g is CountGroup => Boolean(g));
  const loose = groups.get("");
  if (loose) ordered.push(loose);
  return {
    date,
    heading: "Today",
    tasks: live.slice(0, 5).map((task) => ({
      title: task.title,
      time: task.time ?? "",
      done: task.done,
    })),
    categories: countFromGroups(ordered),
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
