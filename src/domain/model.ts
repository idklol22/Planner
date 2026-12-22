import { z } from "zod";
import { uid } from "./ids";

// ── Schemas ────────────────────────────────────────────────────────────────
export const NoteImageSchema = z.object({
  id: z.string(),
  name: z.string(),
  dataUrl: z.string(),
});

export const HandoffSchema = z.object({
  status: z.enum(["not-done", "ready", "sent", "failed"]),
  sentAt: z.string().optional(),
  fileName: z.string().optional(),
  error: z.string().optional(),
  /** `finished` flag of the last note sent, so a state flip can be re-sent. */
  finished: z.boolean().optional(),
  /** Hash of the title, date and body last sent, so an unchanged note is never re-sent. */
  hash: z.string().optional(),
  /** Hub mode: the queued `harness.note` command and its last known status. */
  commandId: z.string().optional(),
  commandStatus: z.enum(["queued", "claimed", "done", "failed"]).optional(),
});

export const NoteSchema = z.object({
  id: z.string(),
  taskId: z.string(),
  /** Markdown export of `blocks` (kept in sync by the task page). */
  content: z.string(),
  /** BlockNote document JSON (task page). */
  blocks: z.array(z.unknown()).optional(),
  images: z.array(NoteImageSchema),
  handoff: HandoffSchema,
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const TASK_KINDS = [
  "general",
  "class",
  "study",
  "revisit",
  "practice",
  "research",
  "meeting",
] as const;
export const TaskKindSchema = z.enum(TASK_KINDS);

export const CategorySchema = z.object({
  id: z.string(),
  name: z.string(),
  color: z.string(),
  icon: z.string().optional(),
  order: z.number(),
  linkedSubjectId: z.string().nullable(),
  /** Optional topic inside the linked LearnHarness subject. */
  linkedTopicId: z.string().nullable().optional(),
  /** Free "About this subject" notes. Local-only, like goals and headings. */
  notes: z.string().optional(),
  archived: z.boolean(),
  /** Shared with the other profile by default; absent on older saved data.
   *  The hub stores the flag as 0/1, so accept both encodings and normalise to
   *  a boolean before it reaches the app or the outbox. */
  shared: z
    .union([z.boolean(), z.literal(0), z.literal(1)])
    .transform((value) => value === true || value === 1)
    .optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Soft-delete tombstone for a deleted category (kept locally so sync emits an op). */
  deletedAt: z.string().optional(),
});

export const TaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  date: z.string(),
  categoryId: z.string().nullable(),
  parentId: z.string().nullable(),
  /** Set on a materialised occurrence of a recurring template task. */
  seriesId: z.string().nullable().optional(),
  /** Set when the task was created by accepting a habit's ghost on that day. */
  habitId: z.string().nullable().optional(),
  /** Goal-group link (GG-01): set when created inside a goal group. The task is
   *  still a normal top-level task (it shows on the main day board); this only
   *  records the group it also belongs to. Absent/null = ungrouped (older data). */
  goalGroupId: z.string().nullable().optional(),
  order: z.number(),
  done: z.boolean(),
  completedAt: z.string().optional(),
  time: z.string().optional(),
  durationMin: z.number().optional(),
  rrule: z.string().optional(),
  deadline: z.boolean(),
  kind: TaskKindSchema,
  note: NoteSchema.nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().optional(),
  /** Set when the task (or a recurring occurrence) is archived; absent = live. */
  archivedAt: z.string().optional(),
});

export const HabitSchema = z.object({
  id: z.string(),
  title: z.string(),
  categoryId: z.string().nullable(),
  /** First day the habit applies (YYYY-MM-DD). */
  startDate: z.string(),
  /** Last day it applies, or null = forever. */
  endDate: z.string().nullable(),
  /** 0 = Sunday. Missing or empty = every day. */
  weekdays: z.array(z.number().int().min(0).max(6)).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().optional(),
});

export const CalorieEntrySchema = z.object({
  id: z.string(),
  date: z.string(),
  kcal: z.number(),
  /** Grams of protein logged with this entry (a protein-only entry has kcal 0). */
  protein: z.number().min(0).optional(),
  label: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().optional(),
});

/** A persistent goal pinned to a category. Not tied to a date. Local-only (not synced) for now. */
export const CategoryGoalSchema = z.object({
  id: z.string(),
  categoryId: z.string(),
  title: z.string(),
  /** Goal-group link (GG-01): set when the goal lives inside a group, in which
   *  case it does NOT appear on the main (standalone) goals list. Absent/null =
   *  standalone goal (all pre-GG-01 data). */
  groupId: z.string().nullable().optional(),
  /** Set when achieved; absent = still open. */
  achievedAt: z.string().optional(),
  order: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().optional(),
});

/** A compact heading/window inside one category's goals area (GG-01). Inside it
 *  the user keeps goals (hidden from the main goals list) and tasks (the same
 *  task objects, which also show on the main day board). Local-only, like the
 *  goals themselves. `goalGroups` is optional on AppData so saved data from
 *  before GG-01 loads unchanged. */
export const GoalGroupSchema = z.object({
  id: z.string(),
  categoryId: z.string(),
  title: z.string(),
  order: z.number(),
  /** True = shown as one compact heading row (title + progress). Absent
   *  means expanded (see `isGoalGroupExpanded`); the UI persists an explicit
   *  value whenever the user toggles it, and that persisted flag is the only
   *  source of truth (no session override). New groups set it explicitly. */
  collapsed: z.boolean().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
  deletedAt: z.string().optional(),
});

export const SettingsSchema = z.object({
  /** Absolute path to a folder LearnHarness imports from. Empty = app-data/handoff. */
  handoffFolder: z.string(),
  /** User-managed list of LearnHarness subjects a task can be linked to. */
  learnharnessSubjects: z.array(z.string()),
  dailyCalorieGoal: z.number(),
  /** Grams of protein per day; absent means no protein goal. */
  dailyProteinGoal: z.number().min(0).optional(),
  /** Category that receives tasks created from LetCode `practice.solved` events. */
  letcodeCategoryId: z.string().optional(),
});

export const AppDataSchema = z.object({
  version: z.literal(4),
  tasks: z.array(TaskSchema),
  categories: z.array(CategorySchema),
  habits: z.array(HabitSchema),
  calories: z.array(CalorieEntrySchema),
  goals: z.array(CategoryGoalSchema),
  /** Absent on data saved before GG-01; treated as [] everywhere. */
  goalGroups: z.array(GoalGroupSchema).optional(),
  settings: SettingsSchema,
});

const V3Schema = z.object({
  version: z.literal(3),
  tasks: z.array(TaskSchema),
  categories: z.array(CategorySchema),
  habits: z.array(HabitSchema),
  calories: z.array(CalorieEntrySchema),
  settings: SettingsSchema,
});

// ── Types (single source of truth: inferred from schemas) ──────────────────
export type NoteImage = z.infer<typeof NoteImageSchema>;
export type HandoffState = z.infer<typeof HandoffSchema>;
export type HandoffStatus = HandoffState["status"];
export type Note = z.infer<typeof NoteSchema>;
export type Task = z.infer<typeof TaskSchema>;
export type Category = z.infer<typeof CategorySchema>;
export type TaskKind = z.infer<typeof TaskKindSchema>;
export type Habit = z.infer<typeof HabitSchema>;
export type CalorieEntry = z.infer<typeof CalorieEntrySchema>;
export type CategoryGoal = z.infer<typeof CategoryGoalSchema>;
export type GoalGroup = z.infer<typeof GoalGroupSchema>;
export type Settings = z.infer<typeof SettingsSchema>;
export type AppData = z.infer<typeof AppDataSchema>;

// ── Factories ──────────────────────────────────────────────────────────────
export function makeNote(taskId: string): Note {
  const now = new Date().toISOString();
  return {
    id: uid("note"),
    taskId,
    content: "",
    images: [],
    handoff: { status: "not-done" },
    createdAt: now,
    updatedAt: now,
  };
}

export function makeTask(date: string, title: string, order: number): Task {
  const now = new Date().toISOString();
  return {
    id: uid("task"),
    title,
    date,
    categoryId: null,
    parentId: null,
    seriesId: null,
    order,
    done: false,
    deadline: false,
    kind: "general",
    note: null,
    createdAt: now,
    updatedAt: now,
  };
}

export { CATEGORY_COLORS } from "./palette";
import { CATEGORY_COLORS } from "./palette";

export function makeCategory(name: string, order: number, color?: string): Category {
  const now = new Date().toISOString();
  return {
    id: uid("cat"),
    name,
    color: color ?? CATEGORY_COLORS[order % CATEGORY_COLORS.length],
    order,
    linkedSubjectId: null,
    linkedTopicId: null,
    archived: false,
    shared: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeHabit(
  title: string,
  categoryId: string | null,
  startDate: string,
  endDate: string | null = null,
  weekdays?: number[],
): Habit {
  const now = new Date().toISOString();
  return {
    id: uid("habit"),
    title,
    categoryId,
    startDate,
    endDate,
    weekdays: weekdays && weekdays.length > 0 && weekdays.length < 7 ? weekdays : undefined,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeGoal(
  categoryId: string,
  title: string,
  order: number,
  groupId?: string | null,
): CategoryGoal {
  const now = new Date().toISOString();
  return {
    id: uid("goal"),
    categoryId,
    title,
    ...(groupId ? { groupId } : {}),
    order,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeGoalGroup(categoryId: string, title: string, order: number): GoalGroup {
  const now = new Date().toISOString();
  return {
    id: uid("goalgroup"),
    categoryId,
    title,
    order,
    collapsed: false,
    createdAt: now,
    updatedAt: now,
  };
}

export function makeCalorieEntry(
  date: string,
  kcal: number,
  label?: string,
  protein?: number,
): CalorieEntry {
  const now = new Date().toISOString();
  return {
    id: uid("cal"),
    date,
    kcal,
    ...(protein !== undefined && Number.isFinite(protein) && protein >= 0 ? { protein } : {}),
    label: label?.trim() || undefined,
    createdAt: now,
    updatedAt: now,
  };
}

export function defaultData(): AppData {
  return {
    version: 4,
    tasks: [],
    categories: [],
    habits: [],
    calories: [],
    goals: [],
    goalGroups: [],
    settings: {
      handoffFolder: "",
      learnharnessSubjects: [],
      dailyCalorieGoal: 2000,
    },
  };
}

// ── Migrations ─────────────────────────────────────────────────────────────
const LegacyHabitSchema = z.object({
  id: z.string(),
  title: z.string(),
  cadence: z.enum(["daily", "weekly"]).optional(),
  completedDates: z.array(z.string()).optional(),
  createdAt: z.string(),
});
const LegacyCalorieSchema = z.object({
  id: z.string(),
  date: z.string(),
  slot: z.string().optional(),
  label: z.string().optional(),
  kcal: z.number(),
  createdAt: z.string(),
});

const V2Schema = z.object({
  version: z.literal(2),
  tasks: z.array(TaskSchema),
  categories: z.array(CategorySchema),
  habits: z.array(LegacyHabitSchema),
  calories: z.array(LegacyCalorieSchema),
  settings: SettingsSchema,
});

/** v3 to v4: persistent category goals (starts empty). */
export function migrateV3(value: unknown): AppData | null {
  const parsed = V3Schema.safeParse(value);
  if (!parsed.success) return null;
  return AppDataSchema.parse({ ...parsed.data, version: 4, goals: [], goalGroups: [] });
}

function fromLegacyHabit(h: z.infer<typeof LegacyHabitSchema>): Habit {
  const start = h.createdAt.slice(0, 10);
  // A weekly habit has no weekday in v2; anchor it to the weekday it was created on.
  return {
    id: h.id,
    title: h.title,
    categoryId: null,
    startDate: start,
    endDate: null,
    weekdays: h.cadence === "weekly" ? [new Date(`${start}T12:00:00`).getDay()] : undefined,
    createdAt: h.createdAt,
    updatedAt: h.createdAt,
  };
}

function fromLegacyCalorie(c: z.infer<typeof LegacyCalorieSchema>): CalorieEntry {
  return {
    id: c.id,
    date: c.date,
    kcal: c.kcal,
    label: [c.slot, c.label].filter(Boolean).join(": ") || undefined,
    createdAt: c.createdAt,
    updatedAt: c.createdAt,
  };
}

/** v2 → v3: habits become scheduled ghost suggestions, calories gain sync stamps. */
export function migrateV2(value: unknown): AppData | null {
  const parsed = V2Schema.safeParse(value);
  if (!parsed.success) return null;
  const v2 = parsed.data;
  return migrateV3({
    ...v2,
    version: 3,
    habits: v2.habits.map(fromLegacyHabit),
    calories: v2.calories.map(fromLegacyCalorie),
  });
}

const V1TaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  date: z.string(),
  headingId: z.string().nullable().optional(),
  order: z.number(),
  done: z.boolean(),
  linkedSubjectId: z.string().nullable().optional(),
  note: NoteSchema.partial({ updatedAt: true }).nullable().optional(),
  createdAt: z.string(),
  completedAt: z.string().optional(),
});
const V1Schema = z.object({
  version: z.literal(1),
  tasks: z.array(V1TaskSchema),
  headings: z.array(z.object({ id: z.string(), title: z.string() }).passthrough()),
  habits: z.array(LegacyHabitSchema),
  calories: z.array(LegacyCalorieSchema),
  settings: SettingsSchema,
});

/** v1 → v3. Each distinct heading title becomes a category; tasks keep their mapping. */
export function migrateV1(value: unknown): AppData | null {
  const parsed = V1Schema.safeParse(value);
  if (!parsed.success) return null;
  const v1 = parsed.data;
  const categories: Category[] = [];
  const byTitle = new Map<string, Category>();
  const byHeading = new Map<string, Category>();
  for (const heading of v1.headings) {
    const title = heading.title.trim() || "Untitled";
    const key = title.toLowerCase();
    let cat = byTitle.get(key);
    if (!cat) {
      cat = makeCategory(title, categories.length);
      categories.push(cat);
      byTitle.set(key, cat);
    }
    byHeading.set(heading.id, cat);
  }
  const tasks: Task[] = v1.tasks.map((t) => {
    const cat = t.headingId ? (byHeading.get(t.headingId) ?? null) : null;
    if (cat && t.linkedSubjectId && !cat.linkedSubjectId) cat.linkedSubjectId = t.linkedSubjectId;
    return {
      id: t.id,
      title: t.title,
      date: t.date,
      categoryId: cat?.id ?? null,
      parentId: null,
      seriesId: null,
      order: t.order,
      done: t.done,
      completedAt: t.completedAt,
      deadline: false,
      kind: "general" as const,
      note: t.note ? { ...t.note, updatedAt: t.note.updatedAt ?? t.note.createdAt } : null,
      createdAt: t.createdAt,
      updatedAt: t.completedAt ?? t.createdAt,
    };
  });
  return migrateV2({
    version: 2,
    tasks,
    categories,
    habits: v1.habits,
    calories: v1.calories,
    settings: v1.settings,
  });
}

// ── Tolerant loading ───────────────────────────────────────────────────────
// A damaged record must cost only that record. The rejected values are handed
// back verbatim so the storage layer can quarantine them instead of losing them.

export type DroppedKind = "task" | "category" | "habit" | "calorie" | "goal" | "goalGroup" | "heading";

export interface DroppedRecord {
  kind: DroppedKind;
  /** Index inside the stored array (-1 when the whole field was unusable). */
  index: number;
  id?: string;
  /** Exact JSON text of the rejected value, preserved untouched. */
  raw: string;
}

export interface AppDataInspection {
  data: AppData;
  dropped: DroppedRecord[];
  /** Settings fields that fell back to their default individually. */
  repairedSettings: string[];
  /** True when nothing in the stored value looked like planner data at all. */
  unrecognized: boolean;
}

const asObject = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const stringifyRejected = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? "null";
  } catch {
    return String(value);
  }
};

function salvageList<T>(
  schema: z.ZodType<T>,
  raw: unknown,
  kind: DroppedKind,
  dropped: DroppedRecord[],
): T[] {
  if (!Array.isArray(raw)) {
    dropped.push({ kind, index: -1, raw: stringifyRejected(raw) });
    return [];
  }
  const out: T[] = [];
  raw.forEach((item, index) => {
    const result = schema.safeParse(item);
    if (result.success) {
      out.push(result.data);
      return;
    }
    const id = asObject(item)?.id;
    dropped.push({ kind, index, ...(typeof id === "string" ? { id } : {}), raw: stringifyRejected(item) });
  });
  return out;
}

function salvageSettings(raw: unknown, repaired: string[]): Settings {
  const source = asObject(raw);
  const fallback = defaultData().settings;
  if (!source) {
    // A present-but-wrong settings object is damage, not an older file.
    if (raw !== undefined) repaired.push(...Object.keys(SettingsSchema.shape));
    return fallback;
  }
  const out: Record<string, unknown> = {};
  for (const [key, schema] of Object.entries(SettingsSchema.shape)) {
    const value = source[key];
    const result = schema.safeParse(value);
    if (result.success) {
      out[key] = result.data;
    } else {
      // An absent field is normal for an older file; a present but invalid one
      // is repaired on its own without touching the other settings.
      if (value !== undefined) repaired.push(key);
      out[key] = fallback[key as keyof Settings];
    }
  }
  return SettingsSchema.parse(out);
}

function inspectV4(v: Record<string, unknown>, dropped: DroppedRecord[], repaired: string[]): AppData {
  return {
    version: 4,
    tasks: salvageList(TaskSchema, v.tasks, "task", dropped),
    categories: salvageList(CategorySchema, v.categories, "category", dropped),
    habits: salvageList(HabitSchema, v.habits, "habit", dropped),
    calories: salvageList(CalorieEntrySchema, v.calories, "calorie", dropped),
    goals: salvageList(CategoryGoalSchema, v.goals, "goal", dropped),
    // Absent on pre-GG-01 saves: that is "no groups", not damage to quarantine.
    goalGroups:
      v.goalGroups === undefined ? [] : salvageList(GoalGroupSchema, v.goalGroups, "goalGroup", dropped),
    settings: salvageSettings(v.settings, repaired),
  };
}

/** v3 has the same record shapes as v4 minus `goals`. */
function inspectV3(v: Record<string, unknown>, dropped: DroppedRecord[], repaired: string[]): AppData {
  return {
    version: 4,
    tasks: salvageList(TaskSchema, v.tasks, "task", dropped),
    categories: salvageList(CategorySchema, v.categories, "category", dropped),
    habits: salvageList(HabitSchema, v.habits, "habit", dropped),
    calories: salvageList(CalorieEntrySchema, v.calories, "calorie", dropped),
    goals: [],
    goalGroups: [],
    settings: salvageSettings(v.settings, repaired),
  };
}

function inspectV2(v: Record<string, unknown>, dropped: DroppedRecord[], repaired: string[]): AppData {
  return {
    version: 4,
    tasks: salvageList(TaskSchema, v.tasks, "task", dropped),
    categories: salvageList(CategorySchema, v.categories, "category", dropped),
    habits: salvageList(LegacyHabitSchema, v.habits, "habit", dropped).map(fromLegacyHabit),
    calories: salvageList(LegacyCalorieSchema, v.calories, "calorie", dropped).map(fromLegacyCalorie),
    goals: [],
    goalGroups: [],
    settings: salvageSettings(v.settings, repaired),
  };
}

const V1HeadingSchema = z.object({ id: z.string(), title: z.string() }).passthrough();

function inspectV1(v: Record<string, unknown>, dropped: DroppedRecord[], repaired: string[]): AppData | null {
  const migrated = migrateV1({
    version: 1,
    headings: salvageList(V1HeadingSchema, v.headings, "heading", dropped),
    tasks: salvageList(V1TaskSchema, v.tasks, "task", dropped),
    habits: salvageList(LegacyHabitSchema, v.habits, "habit", dropped),
    calories: salvageList(LegacyCalorieSchema, v.calories, "calorie", dropped),
    settings: salvageSettings(v.settings, repaired),
  });
  return migrated;
}

/** Inspect persisted data without ever throwing away the good records next to
 *  a bad one. Older versions are migrated record by record too. */
export function inspectAppData(value: unknown): AppDataInspection {
  const current = AppDataSchema.safeParse(value);
  if (current.success) {
    return { data: current.data, dropped: [], repairedSettings: [], unrecognized: false };
  }
  const v = asObject(value);
  const dropped: DroppedRecord[] = [];
  const repaired: string[] = [];
  let data: AppData | null = null;
  if (v) {
    switch (v.version) {
      case 4:
        data = inspectV4(v, dropped, repaired);
        break;
      case 3:
        data = inspectV3(v, dropped, repaired);
        break;
      case 2:
        data = inspectV2(v, dropped, repaired);
        break;
      case 1:
        data = inspectV1(v, dropped, repaired);
        break;
      default:
        break;
    }
  }
  if (data && AppDataSchema.safeParse(data).success) {
    return { data, dropped, repairedSettings: repaired, unrecognized: false };
  }
  return { data: defaultData(), dropped: [], repairedSettings: [], unrecognized: true };
}

/** Parse persisted data; migrate older versions and salvage every valid record. */
export function parseAppData(value: unknown): AppData {
  return inspectAppData(value).data;
}
