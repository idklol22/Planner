/** Pure builders for the home-screen widget snapshot.
 *
 *  The native bridges read one JSON string. The current Android/iOS widgets
 *  still render `tasks`, while the shared view adds `categories` (done/total)
 *  and `notes`. Both are included in every snapshot so neither bridge has to
 *  change: the self view keeps its task rows, the other view supplies the
 *  counts and note texts the shared widget shows.
 *
 *  The shape below is the canonical bridge contract (see docs/SHARING.md):
 *  `date`, `profile`, `heading`, `tasks`, `categories`, `notes`. `profile`
 *  marks whose data the payload holds: both snapshots share one bridge key, so
 *  a native "Shared day" widget must ignore `profile: "self"`. `theme` is an
 *  optional native extension that these builders omit, so both platforms fall
 *  back to their bundled palette. Native parsers tolerate extra keys, so adding
 *  a field here is safe; removing or renaming one is not.
 */

import { todayISO } from "../domain/dates";
import { activeCategories } from "../domain/tasks";
import type { AppData } from "../domain/model";
import {
  groupSharedTasks,
  profileLabel,
  sharedNotesFor,
  tasksForSharedDate,
  type SharedProfile,
  type SharedViewData,
} from "./model";

/** A row for the legacy task-list parser. Empty `time` means "no time". */
export interface WidgetTaskRow {
  /** The app task id; lets the Android widget toggle it from the home screen. */
  id: string;
  title: string;
  time: string;
  done: boolean;
}

export interface WidgetCategoryCount {
  name: string;
  done: number;
  total: number;
}

/** Which device's data this payload holds. Both snapshots travel through the
 *  same bridge key, so the shared widget must reject `"self"` payloads. */
export type WidgetProfile = "self" | "other";

export interface WidgetSnapshot {
  date: string;
  profile: WidgetProfile;
  heading: string;
  /** Kept for the existing task-row widget parser. */
  tasks: WidgetTaskRow[];
  categories: WidgetCategoryCount[];
  notes: string[];
}

/** Native bridges reject a payload over 32 KB. Stay strictly below that cap. */
export const WIDGET_SNAPSHOT_MAX_CHARS = 32_000;
const SAFE_CHARS = WIDGET_SNAPSHOT_MAX_CHARS - 1;

/** The native bridges reject by bytes, while a JS string counts UTF-16 units.
 *  Measure both so emoji-heavy text cannot pass the char cap but break bytes. */
const encoder = typeof TextEncoder === "undefined" ? null : new TextEncoder();
function payloadSize(json: string): number {
  return encoder ? Math.max(json.length, encoder.encode(json).length) : json.length;
}

interface TextField {
  text(): string;
  set(value: string): void;
}

/** Every mutable string in the snapshot, in one deterministic order. */
function snapshotTexts(snapshot: WidgetSnapshot): TextField[] {
  const fields: TextField[] = [];
  snapshot.tasks.forEach((row) => {
    fields.push({ text: () => row.title, set: (value) => (row.title = value) });
    fields.push({ text: () => row.time, set: (value) => (row.time = value) });
  });
  snapshot.categories.forEach((row) => {
    fields.push({ text: () => row.name, set: (value) => (row.name = value) });
  });
  snapshot.notes.forEach((_, index) => {
    fields.push({
      text: () => snapshot.notes[index],
      set: (value) => {
        snapshot.notes[index] = value;
      },
    });
  });
  return fields;
}

/** Fit a snapshot under the bridge limit without changing its shape. Trim the
 *  longest text fields by exactly the JSON excess; only if all text is gone do
 *  we drop trailing rows (notes, then tasks, then categories). Every canonical
 *  key stays present, the input is never mutated, and the result is stable. */
export function fitWidgetSnapshot(
  snapshot: WidgetSnapshot,
  limit: number = SAFE_CHARS,
): WidgetSnapshot {
  if (payloadSize(JSON.stringify(snapshot)) <= limit) return snapshot;
  const fitted: WidgetSnapshot = {
    date: snapshot.date,
    profile: snapshot.profile,
    heading: snapshot.heading,
    tasks: snapshot.tasks.map((row) => ({ ...row })),
    categories: snapshot.categories.map((row) => ({ ...row })),
    notes: [...snapshot.notes],
  };
  let json = JSON.stringify(fitted);
  while (payloadSize(json) > limit) {
    const fields = snapshotTexts(fitted)
      .filter((field) => field.text().length > 0)
      .sort((a, b) => b.text().length - a.text().length);
    let remaining = payloadSize(json) - limit;
    for (const field of fields) {
      if (remaining <= 0) break;
      const length = field.text().length;
      let cut = Math.min(length, remaining);
      const end = length - cut;
      // A UTF-16 cut between the two halves of a surrogate pair would leave a
      // lone surrogate in the snapshot (JSON escapes it as `\uD83D`, which
      // *grows* the payload). Drop the whole code point instead so trimming
      // stays monotonic and the native widget never renders a broken glyph.
      if (
        end > 0 &&
        end < length &&
        field.text().charCodeAt(end - 1) >= 0xd800 &&
        field.text().charCodeAt(end - 1) <= 0xdbff &&
        field.text().charCodeAt(end) >= 0xdc00 &&
        field.text().charCodeAt(end) <= 0xdfff
      ) {
        cut += 1;
      }
      field.set(field.text().slice(0, length - cut));
      remaining -= cut;
    }
    if (remaining > 0) {
      // Fixed JSON overhead, not text, is now the problem.
      if (fitted.notes.length) fitted.notes.pop();
      else if (fitted.tasks.length) fitted.tasks.pop();
      else if (fitted.categories.length) fitted.categories.pop();
      else break;
    }
    json = JSON.stringify(fitted);
  }
  return fitted;
}

/** JSON string guaranteed to be under the native bridge limit. */
export function widgetSnapshotJSON(
  snapshot: WidgetSnapshot,
  limit: number = SAFE_CHARS,
): string {
  return JSON.stringify(fitWidgetSnapshot(snapshot, limit));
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
    profile: "self",
    heading: "Today",
    tasks: live.slice(0, 20).map((task) => ({
      id: task.id,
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
    profile: "other",
    heading: `${profileLabel(profile)}'s day`,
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
