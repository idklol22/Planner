/** Pure translation between the Planner's local data and hub rows.
 *
 *  Synced: category, task, meal (= local calorie entries). `goal` has no local
 *  model (the daily calorie goal lives in settings without a timestamp), and
 *  habits are not in the hub contract, so both stay local-only.
 *  Fields the hub row does not carry (task.habitId, category.linkedTopicId,
 *  meal slot) are preserved from the local copy when a remote row is applied.
 *  task.goalGroupId (GG-01) is LOCAL-ONLY, like goal groups and the goals in
 *  them (review 8): it is never written to the hub, and a remote row's link is
 *  ignored — a link to a group that does not live on this device is pruned
 *  instead of stranding the task with no way to unlink it. A local link to a
 *  live local group survives a remote task write.
 *  Meal protein is also preserved when a row comes back from a hub that predates
 *  the column: a missing `protein` key means "keep", an explicit null means
 *  "clear". */

import type { AppData, CalorieEntry, Category, Note, Task } from "../domain/model";
import { newerStamp } from "../domain/stamp";
import type {
  CategoryRow,
  HDeadlineRow,
  HMaterialRow,
  HSubjectRow,
  HTopicRow,
  HubOp,
  MealRow,
  MirrorRow,
  MirrorTable,
  PullRow,
  PullTable,
  SyncRow,
  SyncTable,
  TaskRow,
} from "../storage/hub";
import { isMirrorTable } from "../storage/hub";

export function categoryToRow(c: Category): CategoryRow {
  return {
    id: c.id,
    name: c.name,
    color: c.color,
    icon: c.icon ?? null,
    order: c.order,
    linkedSubjectId: c.linkedSubjectId,
    archived: c.archived,
    shared: c.shared !== false,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    deletedAt: c.deletedAt ?? null,
  };
}

export function taskToRow(t: Task): TaskRow {
  return {
    id: t.id,
    title: t.title,
    date: t.date,
    categoryId: t.categoryId,
    parentId: t.parentId,
    seriesId: t.seriesId ?? null,
    order: t.order,
    done: t.done,
    completedAt: t.completedAt ?? null,
    time: t.time ?? null,
    durationMin: t.durationMin ?? null,
    rrule: t.rrule ?? null,
    deadline: t.deadline,
    kind: t.kind,
    note: t.note ? { ...t.note } : null,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    deletedAt: t.deletedAt ?? null,
    archivedAt: t.archivedAt ?? null,
    // goalGroupId deliberately omitted: the group link is local-only (review 8),
    // so the hub never needs a `goal_group_id` column to be deployed first.
  };
}

export function calorieToRow(c: CalorieEntry): MealRow {
  return {
    id: c.id,
    date: c.date,
    slot: "",
    label: c.label ?? "",
    kcal: c.kcal,
    protein: c.protein ?? null,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    deletedAt: c.deletedAt ?? null,
  };
}

/** The hub row for a local record, or null when it is not there. */
export function getLocalRow(data: AppData, table: PullTable, id: string): PullRow | null {
  switch (table) {
    case "category": {
      const c = data.categories.find((x) => x.id === id);
      return c ? categoryToRow(c) : null;
    }
    case "task": {
      const t = data.tasks.find((x) => x.id === id);
      return t ? taskToRow(t) : null;
    }
    case "meal": {
      const c = data.calories.find((x) => x.id === id);
      return c ? calorieToRow(c) : null;
    }
    case "health":
      // Health days live in their own localStorage store, not in AppData.
      return null;
    default:
      return null;
  }
}

/** Every synced record as an op (used to seed the outbox on first connect). */
export function allOps(data: AppData): HubOp[] {
  return [
    ...data.categories.map((c) => ({ table: "category" as const, row: categoryToRow(c) })),
    ...data.tasks.map((t) => ({ table: "task" as const, row: taskToRow(t) })),
    ...data.calories.map((c) => ({ table: "meal" as const, row: calorieToRow(c) })),
  ];
}

/** Ops for every record that is new or is a different object than in `prev`.
 *  Store mutators replace changed records, so reference inequality is enough. */
export function diffOps(prev: AppData, next: AppData): HubOp[] {
  const ops: HubOp[] = [];
  const prevCat = new Map(prev.categories.map((c) => [c.id, c]));
  for (const c of next.categories) {
    if (prevCat.get(c.id) !== c) ops.push({ table: "category", row: categoryToRow(c) });
  }
  const prevTask = new Map(prev.tasks.map((t) => [t.id, t]));
  for (const t of next.tasks) {
    if (prevTask.get(t.id) !== t) ops.push({ table: "task", row: taskToRow(t) });
  }
  const prevCal = new Map(prev.calories.map((c) => [c.id, c]));
  for (const c of next.calories) {
    if (prevCal.get(c.id) !== c) ops.push({ table: "meal", row: calorieToRow(c) });
  }
  return ops;
}

function upsert<T extends { id: string }>(list: T[], item: T): T[] {
  const index = list.findIndex((x) => x.id === item.id);
  if (index === -1) return [...list, item];
  const copy = list.slice();
  copy[index] = item;
  return copy;
}

function stampValue(value: string | null | undefined): number {
  if (typeof value !== "string") return Number.NEGATIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

/** Notes carry their own update stamp: a task toggle must not carry an old
 *  copy of the note over a newer local edit. Missing/unusable stamps count as
 *  oldest, so a missing value never beats a real one. */
export function noteIsNewer(a: Note | null | undefined, b: Note | null | undefined): boolean {
  return stampValue(a?.updatedAt) > stampValue(b?.updatedAt);
}

/** True when a pulled task row must keep the note already on this device. */
export function keepsLocalNote(local: Task | undefined, row: TaskRow): boolean {
  // An explicit delete (or a note-less row from an older hub) must not bring a
  // deleted note back. Every other field still comes from the row.
  if (!local?.note || row.deletedAt) return false;
  const incoming = row.note as unknown as Note | null | undefined;
  return !incoming || noteIsNewer(local.note, incoming);
}

function laterStamp(a: string, b: string | undefined): string {
  if (!b) return a;
  return stampValue(a) >= stampValue(b) ? a : b;
}

/** Merge one remote row into local data. Returns `data` unchanged for tables
 *  that have no local model (goal) or for unknown shapes. `now` is injectable
 *  so a merged task can be given a stamp strictly newer than both copies. */
export function applyRemoteRow(
  data: AppData,
  table: SyncTable,
  row: SyncRow,
  now: string = new Date().toISOString(),
): AppData {
  switch (table) {
    case "category": {
      const r = row as CategoryRow;
      const old = data.categories.find((x) => x.id === r.id);
      const next: Category = {
        id: r.id,
        name: r.name,
        color: r.color,
        icon: r.icon ?? undefined,
        order: r.order,
        linkedSubjectId: r.linkedSubjectId ?? null,
        linkedTopicId: old?.linkedTopicId ?? null,
        archived: Boolean(r.archived) || Boolean(r.deletedAt),
        // A hub that predates the shared flag must not silently make every
        // category private on this device.
        shared: r.shared === undefined || r.shared === null ? old?.shared !== false : Boolean(r.shared),
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
        deletedAt: r.deletedAt ?? undefined,
      };
      return { ...data, categories: upsert(data.categories, next) };
    }
    case "task": {
      const r = row as TaskRow;
      const old = data.tasks.find((x) => x.id === r.id);
      const keepNote = keepsLocalNote(old, r);
      const next: Task = {
        id: r.id,
        title: r.title,
        date: r.date,
        categoryId: r.categoryId,
        parentId: r.parentId,
        seriesId: r.seriesId,
        habitId: old?.habitId ?? null,
        // Local-only group link (review 8): ignore any link on the wire and
        // keep only this device's link, and only while its group lives here.
        // An orphan link (group created on the other device) is pruned.
        goalGroupId:
          old?.goalGroupId &&
          (data.goalGroups ?? []).some((g) => g.id === old.goalGroupId && !g.deletedAt && g.categoryId === r.categoryId)
            ? old.goalGroupId
            : undefined,
        order: r.order,
        done: r.done,
        completedAt: r.completedAt ?? undefined,
        time: r.time ?? undefined,
        durationMin: r.durationMin ?? undefined,
        rrule: r.rrule ?? undefined,
        deadline: r.deadline,
        kind: r.kind,
        // A newer local note survives a remote task write; every other field
        // still comes from the row. The note keeps its own original stamp.
        note: keepNote ? old!.note! : r.note ? (r.note as unknown as Task["note"]) : null,
        createdAt: r.createdAt,
        // The hub is last-write-wins on the row stamp. A merged row must be
        // newer than both inputs or the hub would reject the repaired note.
        updatedAt: keepNote
          ? newerStamp(now, laterStamp(r.updatedAt, old?.updatedAt))
          : r.updatedAt,
        deletedAt: r.deletedAt ?? undefined,
        archivedAt: r.archivedAt ?? undefined,
      };
      return { ...data, tasks: upsert(data.tasks, next) };
    }
    case "meal": {
      const r = row as MealRow;
      const old = data.calories.find((x) => x.id === r.id);
      // A hub that has not been upgraded drops the field entirely on push/pull.
      // Treat that as "no news" instead of wiping the protein logged on this phone.
      const protein = "protein" in r
        ? typeof r.protein === "number" && Number.isFinite(r.protein)
          ? r.protein
          : undefined
        : old?.protein;
      const next: CalorieEntry = {
        id: r.id,
        date: r.date,
        kcal: r.kcal,
        ...(protein !== undefined && protein >= 0 ? { protein } : {}),
        label: r.label || undefined,
        createdAt: r.createdAt ?? r.updatedAt,
        updatedAt: r.updatedAt,
        deletedAt: r.deletedAt ?? undefined,
      };
      if (old) next.createdAt = old.createdAt;
      return { ...data, calories: upsert(data.calories, next) };
    }
    case "health":
      // Pulled health rows are ignored here: the health provider owns them.
      return data;
    default:
      return data;
  }
}

// ── Read-only Harness mirror ────────────────────────────────────────────────

export interface Mirror {
  subjects: HSubjectRow[];
  topics: HTopicRow[];
  materials: HMaterialRow[];
  deadlines: HDeadlineRow[];
}

export const emptyMirror = (): Mirror => ({ subjects: [], topics: [], materials: [], deadlines: [] });

const MIRROR_KEYS: Record<MirrorTable, keyof Mirror> = {
  h_subject: "subjects",
  h_topic: "topics",
  h_material: "materials",
  h_deadline: "deadlines",
};

export function getMirrorRow(mirror: Mirror, table: MirrorTable, id: string): MirrorRow | null {
  const list = mirror[MIRROR_KEYS[table]] as MirrorRow[];
  return list.find((x) => x.id === id) ?? null;
}

/** Upsert a mirror row; tombstoned rows are removed. */
export function applyMirrorRow(mirror: Mirror, table: MirrorTable, row: MirrorRow): Mirror {
  const key = MIRROR_KEYS[table];
  const list = (mirror[key] as MirrorRow[]).filter((x) => x.id !== row.id);
  if (!row.deletedAt) list.push(row);
  return { ...mirror, [key]: list } as Mirror;
}

export { isMirrorTable };
