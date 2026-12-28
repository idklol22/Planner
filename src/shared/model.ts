/** Types and pure helpers for the read-only view of the other person's planner.
 *
 *  These shapes mirror the hub's `/shared` response. They live in the web app
 *  instead of importing server code so the same UI builds for desktop, iOS and
 *  Android. Nothing here mutates the other person's data: notes and hearts are stored separately. */

export const SHARED_PROFILES = ["me", "her"] as const;
export type SharedProfile = (typeof SHARED_PROFILES)[number];

/** What a person sees for a profile. The ids stay "me"/"her" (database, hub,
 *  storage); these labels are fixed per profile, never relative to the device. */
export const PROFILE_LABELS: Record<SharedProfile, string> = { me: "SJ", her: "SA" };
export const profileLabel = (profile: SharedProfile): string => PROFILE_LABELS[profile];

/** The profile not currently being viewed (me <-> her). */
export const otherProfile = (profile: SharedProfile): SharedProfile =>
  profile === "me" ? "her" : "me";

export interface SharedTask {
  id: string;
  title: string;
  date: string;
  categoryId?: string | null;
  parentId?: string | null;
  order?: number;
  done?: boolean;
  heartedBy?: SharedProfile;
  completedAt?: string | null;
  time?: string | null;
  deletedAt?: string | null;
  archivedAt?: string | null;
  [key: string]: unknown;
}

export interface SharedGoal {
  id: string;
  /** Local persistent goals carry `title`; the hub's goal rows carry `metric`. */
  title?: string;
  metric?: string;
  target?: number;
  categoryId?: string | null;
  scopeCategoryId?: string | null;
  achievedAt?: string | null;
  order?: number;
  [key: string]: unknown;
}

export interface SharedCategory {
  id: string;
  name: string;
  color?: string;
  order?: number;
  /** Absent means shared (older hubs); 0/1 and booleans are both accepted. */
  shared?: boolean | number | null;
  [key: string]: unknown;
}

export interface SharedNote {
  id: string;
  author: string;
  target: string;
  text: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
}

export interface SharedViewData {
  tasks: SharedTask[];
  goals: SharedGoal[];
  categories: SharedCategory[];
  notes: SharedNote[];
}

export const emptySharedView = (): SharedViewData => ({
  tasks: [],
  goals: [],
  categories: [],
  notes: [],
});

/** A missing or malformed field is a local problem, never a reason to reject
 *  the whole snapshot. Records without an id are dropped; the pure helpers below
 *  tolerate absent sort keys too. */
export function normalizeSharedView(value: unknown): SharedViewData {
  const raw = value && typeof value === "object" ? (value as Partial<SharedViewData>) : {};
  const records = <T extends { id: string }>(field: unknown): T[] =>
    Array.isArray(field)
      ? (field as unknown[]).filter(
          (item): item is T => Boolean(item) && typeof item === "object" && typeof (item as T).id === "string",
        )
      : [];
  return {
    tasks: records<SharedTask>(raw.tasks),
    goals: records<SharedGoal>(raw.goals),
    categories: records<SharedCategory>(raw.categories),
    notes: records<SharedNote>(raw.notes),
  };
}

/** Only the fields we need, so both the local Category and a hub row qualify. */
export interface ShareableCategory {
  shared?: boolean | number | null;
}

/** Absent `shared` means shared; private categories hide their tasks from the
 *  other person. Accepts the hub's 0/1 encoding as well as booleans. */
export function isSharedCategory(category: ShareableCategory | null | undefined): boolean {
  if (!category) return false;
  return category.shared !== false && category.shared !== 0;
}

/** Hub goal rows use `metric`/`target`; local goals use `title`. Show whichever
 *  the snapshot carries, never a blank line. */
export function sharedGoalLabel(goal: SharedGoal): string {
  const title = typeof goal.title === "string" ? goal.title.trim() : "";
  if (title) return title;
  const metric = typeof goal.metric === "string" ? goal.metric.trim() : "";
  if (!metric) return "Goal";
  return typeof goal.target === "number" && Number.isFinite(goal.target)
    ? `${metric} · ${goal.target}`
    : metric;
}

/** One chip of shared goals (GR-01): a subject name plus its progress. */
export interface SharedGoalChip {
  /** Category id, or "" for goals carrying no (known) subject. */
  categoryId: string;
  name: string;
  done: number;
  total: number;
  goals: SharedGoal[];
}

const orderOf = (category: SharedCategory, fallback: number): number =>
  typeof category.order === "number" && Number.isFinite(category.order) ? category.order : fallback;

/**
 * Group shared goals into one chip per subject, in category order (unknown
 * subjects last, under a plain "Goals" name). Goals keep the order at the
 * call site gave them; `done` counts those with an achieved stamp. Pure.
 */
export function sharedGoalChips(goals: SharedGoal[], categories: SharedCategory[]): SharedGoalChip[] {
  const byId = new Map<string, { category: SharedCategory; index: number; goals: SharedGoal[] }>();
  categories.forEach((category, index) => {
    byId.set(category.id, { category, index, goals: [] });
  });
  const loose: SharedGoal[] = [];
  // Deleted goals never chip up, whatever snapshot they arrived in (the hub
  // already filters its rows; a widget-sourced snapshot may not).
  for (const goal of goals.filter((g) => !g.deletedAt)) {
    const categoryId = goal.categoryId ?? goal.scopeCategoryId ?? null;
    const bucket = categoryId ? byId.get(categoryId) : undefined;
    if (bucket) bucket.goals.push(goal);
    else loose.push(goal);
  }
  const chips = [...byId.values()]
    .filter((bucket) => bucket.goals.length > 0)
    // Category order wins when the snapshot carries one; array position is
    // only the fallback for rows without a numeric order.
    .sort((a, b) => orderOf(a.category, a.index) - orderOf(b.category, b.index) || a.index - b.index)
    .map(({ category, goals: grouped }) => ({
      categoryId: category.id,
      name: category.name?.trim() ? category.name : "Goals",
      done: grouped.filter((g) => !!g.achievedAt).length,
      total: grouped.length,
      goals: grouped,
    }));
  if (loose.length > 0) {
    chips.push({
      categoryId: "",
      name: "Goals",
      done: loose.filter((g) => !!g.achievedAt).length,
      total: loose.length,
      goals: loose,
    });
  }
  return chips;
}

/** Live top-level tasks on one date, in the order they were authored.
 *  Subtasks are shown inside their parent in the day view, so counting them
 *  here would double-count the day. Never sorts the caller's array: `.filter`
 *  already made a copy. */
export function tasksForSharedDate(tasks: SharedTask[], date: string): SharedTask[] {
  return tasks
    .filter(
      (task) => !task.deletedAt && !task.archivedAt && !task.parentId && task.date === date,
    )
    .sort(
      (a, b) =>
        (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)),
    );
}

export interface SharedTaskSection {
  category: SharedCategory | null;
  tasks: SharedTask[];
}

/** Group the day's tasks by category, keeping the category order and putting
 *  uncategorised tasks last. A task whose `categoryId` is not in `categories`
 *  (a hidden or deleted category) is treated as uncategorised, never as a new
 *  section. Empty sections are omitted but remain addressable through the
 *  category chips in the UI. */
export function groupSharedTasks(
  tasks: SharedTask[],
  categories: SharedCategory[],
): SharedTaskSection[] {
  const byId = new Map<
    string,
    { category: SharedCategory; index: number; tasks: SharedTask[] }
  >();
  categories.forEach((category, index) => {
    byId.set(category.id, { category, index, tasks: [] });
  });
  const loose = { category: null, index: categories.length, tasks: [] as SharedTask[] };
  for (const task of tasks) {
    const section = (task.categoryId ? byId.get(task.categoryId) : undefined) ?? loose;
    section.tasks.push(task);
  }
  return [...byId.values(), loose]
    .filter((section) => section.tasks.length > 0)
    .sort((a, b) => a.index - b.index)
    .map(({ category, tasks: grouped }) => ({ category, tasks: grouped }));
}

/** Notes addressed to the profile being viewed, oldest first so a newly added
 *  note appears at the bottom next to the input. A snapshot that is missing a
 *  timestamp is still renderable: it sorts first instead of throwing. */
export function sharedNotesFor(notes: SharedNote[], target: SharedProfile): SharedNote[] {
  return notes
    .filter((note) => !note.deletedAt && note.target === target)
    .sort((a, b) => String(a.updatedAt ?? "").localeCompare(String(b.updatedAt ?? "")));
}

/** Display label for a note author. The hub stores the author's profile id;
 *  anything unrecognised is shown as-is rather than guessed. */
export function noteAuthorLabel(author: string): string {
  return author === "me" || author === "her" ? profileLabel(author) : author;
}

/** Notes addressed to `own`, newest first, deleted ones hidden. */
export function notesForMe(notes: SharedNote[], own: SharedProfile): SharedNote[] {
  return sharedNotesFor(notes, own).reverse();
}

/** Short "8 Dec, 14:05" stamp; empty when the date is unusable. */
export function formatNoteStamp(iso: string | undefined): string {
  const d = new Date(iso ?? "");
  if (Number.isNaN(d.getTime())) return "";
  const month = d.toLocaleString("en-GB", { month: "short" });
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getDate()} ${month}, ${hh}:${mm}`;
}
