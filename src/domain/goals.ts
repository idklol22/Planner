import type { AppData, CategoryGoal, GoalGroup, Task } from "./model";
import { newerStamp } from "./stamp";

const live = (g: CategoryGoal) => !g.deletedAt;
const liveGroup = (g: GoalGroup) => !g.deletedAt;
const byOrder = (a: CategoryGoal, b: CategoryGoal) => a.order - b.order;
const byGroupOrder = (a: GoalGroup, b: GoalGroup) => a.order - b.order;

/** A goal is on the main (standalone) goals list only when it has no group link.
 *  Pre-GG-01 goals carry no `groupId`, so they stay exactly where they were. */
export function isStandaloneGoal(g: CategoryGoal): boolean {
  return !g.groupId;
}

/** Groups of one category, live ones only, in display order. */
export function groupsForCategory(groups: GoalGroup[] | undefined, categoryId: string | null): GoalGroup[] {
  if (!categoryId || !groups) return [];
  return groups.filter((g) => liveGroup(g) && g.categoryId === categoryId).sort(byGroupOrder);
}

export function goalGroupById(groups: GoalGroup[] | undefined, id: string | null | undefined): GoalGroup | null {
  if (!id || !groups) return null;
  const group = groups.find((g) => g.id === id && liveGroup(g));
  return group ?? null;
}

/** Open (not yet achieved) standalone goals of a category, in order. Goals
 *  inside a group are excluded: they live only in their group. */
export function openGoals(goals: CategoryGoal[], categoryId: string | null): CategoryGoal[] {
  if (!categoryId) return [];
  return goals
    .filter((g) => live(g) && g.categoryId === categoryId && !g.achievedAt && isStandaloneGoal(g))
    .sort(byOrder);
}

/** Achieved standalone goals of a category, most recently achieved first. */
export function achievedGoals(goals: CategoryGoal[], categoryId: string | null): CategoryGoal[] {
  if (!categoryId) return [];
  return goals
    .filter((g) => live(g) && g.categoryId === categoryId && !!g.achievedAt && isStandaloneGoal(g))
    .sort((a, b) => (b.achievedAt ?? "").localeCompare(a.achievedAt ?? ""));
}

/** Open goals inside one group, in order. */
export function openGoalsInGroup(goals: CategoryGoal[], groupId: string): CategoryGoal[] {
  if (!groupId) return [];
  return goals.filter((g) => live(g) && g.groupId === groupId && !g.achievedAt).sort(byOrder);
}

/** Achieved goals inside one group, most recently achieved first. */
export function achievedGoalsInGroup(goals: CategoryGoal[], groupId: string): CategoryGoal[] {
  if (!groupId) return [];
  return goals
    .filter((g) => live(g) && g.groupId === groupId && !!g.achievedAt)
    .sort((a, b) => (b.achievedAt ?? "").localeCompare(a.achievedAt ?? ""));
}

const byTaskOrder = (a: Task, b: Task) =>
  a.date.localeCompare(b.date) || a.order - b.order || a.createdAt.localeCompare(b.createdAt);

/** Tasks linked to a group. These are the very same task objects that appear
 *  on the main day board (linked with `goalGroupId`), so completing one here
 *  completes it there and vice versa. Top-level only: subtask copies stay out.
 *  With `date`, only that day's tasks are listed — the group window shows the
 *  day on screen, never tasks silently belonging to other days (GG-01 review 7). */
export function tasksInGroup(tasks: Task[], groupId: string, date?: string): Task[] {
  if (!groupId) return [];
  return tasks
    .filter(
      (t) =>
        t.goalGroupId === groupId &&
        !t.parentId &&
        !t.deletedAt &&
        !t.archivedAt &&
        (!date || t.date === date),
    )
    .sort(byTaskOrder);
}

/** Linked tasks of a group that are not on `date` (same live, top-level rules
 *  as `tasksInGroup`). The day-scoped heading lists this as a hint, so a task
 *  moved to tomorrow does not seem to have vanished from the heading.
 *  Recurring occurrences are excluded: they are copies of one template, which
 *  stands for its whole series, so a daily repeat must not read as dozens of
 *  tasks "on other days" (the widget materialises a week, the calendar
 *  months). */
export function tasksInGroupOnOtherDays(tasks: Task[], groupId: string, date?: string): number {
  if (!date) return 0;
  const single = (t: Task) => !t.seriesId;
  return (
    tasksInGroup(tasks, groupId).filter(single).length -
    tasksInGroup(tasks, groupId, date).filter(single).length
  );
}

/** The hint shown under a day-scoped heading list for `tasksInGroupOnOtherDays`:
 *  names the unit and pluralises the task and the day ("1 more task on another
 *  day", "3 more tasks on other days") so the count cannot read as a mystery. */
export function otherDayTasksHint(count: number): string {
  return `${count} more task${count === 1 ? "" : "s"} on ${
    count === 1 ? "another day" : "other days"
  }`;
}

/** The single source of truth for a group's collapsed state (review 9).
 *  Absent `collapsed` means expanded, matching the schema comment; the UI
 *  persists an explicit value on every toggle, so sync/undo changes apply
 *  immediately with no session-long override shadowing them. */
export function isGoalGroupExpanded(group: GoalGroup): boolean {
  return group.collapsed !== true;
}

/**
 * Clear links that cannot be rendered on this device: the group does not
 * (live) exist here, or it belongs to another subject than the linked record.
 * Groups are local-only, so a task synced from the other device may carry a
 * `goalGroupId` for a group that was never created here (review 8): without
 * this its only unlink control (inside a rendered group) is unreachable.
 * A link to a live group of a different subject is just as stranded: the
 * heading lists only its own subject's records, while the standalone lists
 * exclude anything carrying a group link. Goals in such a group become
 * standalone again instead of stranded.
 * Pure; same object when nothing is orphaned. */
export function pruneOrphanGoalGroupLinks(data: AppData): AppData {
  const taskOrphan = (t: Task) => !!t.goalGroupId && !resolveGoalGroupLink(data, t.categoryId, t.goalGroupId);
  const goalOrphan = (g: CategoryGoal) => !!g.groupId && !resolveGoalGroupLink(data, g.categoryId, g.groupId);
  if (!data.tasks.some(taskOrphan) && !data.goals.some(goalOrphan)) return data;
  return {
    ...data,
    tasks: data.tasks.map((t) => (taskOrphan(t) ? { ...t, goalGroupId: undefined } : t)),
    goals: data.goals.map((g) => (goalOrphan(g) ? { ...g, groupId: undefined } : g)),
  };
}

/** An untouched "New heading" in this category: live, that exact title, and
 *  holding no goals and no linked tasks. `+` reuses it (and puts it in
 *  rename mode) instead of piling up identically-named headings (review 4).
 *  Legacy "New group" titles (pre-review data) are reused too, so an
 *  untouched heading created before the rename is never duplicated. */
export function findUntouchedNewGroup(data: AppData, categoryId: string): GoalGroup | null {
  const candidates = (data.goalGroups ?? []).filter(
    (g) =>
      liveGroup(g) &&
      g.categoryId === categoryId &&
      (g.title === "New heading" || g.title === "New group"),
  );
  for (const g of candidates) {
    const hasGoal = data.goals.some((goal) => live(goal) && goal.groupId === g.id);
    const hasTask = data.tasks.some((t) => !t.deletedAt && t.goalGroupId === g.id);
    if (!hasGoal && !hasTask) return g;
  }
  return null;
}

/** The group link an add may use: the id only when a live group with that id
 *  belongs to `categoryId`, else undefined (standalone). A goal/task added
 *  into a group deleted (or never created) on this device would otherwise be
 *  invisible — grouped goals appear in no standalone list and a deleted
 *  group has no chip — so callers fall back to a visible bucket instead of
 *  stranding the record. Pure. */
export function resolveGoalGroupLink(
  data: AppData,
  categoryId: string | null | undefined,
  groupId: string | null | undefined,
): string | undefined {
  if (!groupId || !categoryId) return undefined;
  const group = goalGroupById(data.goalGroups, groupId);
  return group && group.categoryId === categoryId ? group.id : undefined;
}

/**
 * Keep a task's heading link only while it can be rendered: the heading must
 * be live and belong to the task's own subject. A category change (edit, drag
 * to another day section, or a synced row) would otherwise leave the task
 * listed under a foreign heading and counted in its progress, while its board
 * row sits in another subject. Pure; the same object when the link is fine.
 */
export function reconcileGoalGroupLink(data: AppData, task: Task): Task {
  const link = resolveGoalGroupLink(data, task.categoryId, task.goalGroupId);
  if ((task.goalGroupId ?? undefined) === link) return task;
  return { ...task, goalGroupId: link };
}

/**
 * Whether an Undo of an unlink may relink: the task still exists, is live and
 * has not been linked elsewhere since the toast appeared. Undo must never
 * clobber a newer link the user made in the meantime. Pure.
 */
export function canRestoreTaskLink(task: Task | undefined, groupId: string | null | undefined): boolean {
  return !!groupId && !!task && !task.deletedAt && !task.archivedAt && !task.goalGroupId;
}

/**
 * Whether an Undo of a relink may run: the task still carries exactly the link
 * the action created, so a newer move is never clobbered. `expectedGroupId` is
 * null for a move that unlinked. Pure.
 */
export function canUndoTaskLink(task: Task | undefined, expectedGroupId: string | null): boolean {
  return !!task && !task.deletedAt && !task.archivedAt && (task.goalGroupId ?? null) === expectedGroupId;
}

/**
 * Whether a subject can still show a goal: it exists and is not tombstoned.
 * An archived subject counts - its goals are kept for a later restore - but a
 * deleted one has no list anywhere, so restoring or adding a goal into it
 * would make the record invisible for good. Pure.
 */
export function goalSubjectExists(data: AppData, categoryId: string | null | undefined): boolean {
  return !!categoryId && data.categories.some((c) => c.id === categoryId && !c.deletedAt);
}

/** Restore one deleted goal from its pre-delete snapshot (review 6 undo).
 *  Only the deletion (and a dead group link, below) is undone: fields of the
 *  still-stored record are kept, so nothing edited since is clobbered. If the
 *  snapshot's heading was deleted in the meantime, the goal comes back as a
 *  standalone goal of its subject instead of into a group no chip shows.
 *  If the subject itself was deleted, nothing is restored: there is no
 *  visible bucket for it, and a live goal under a dead subject would never
 *  be shown again. The subject's own Undo still restores it from its snapshot. */
export function restoreGoal(data: AppData, goal: CategoryGoal, now: string): AppData {
  const current = data.goals.find((g) => g.id === goal.id);
  if (!goalSubjectExists(data, current?.categoryId ?? goal.categoryId)) return data;
  if (!current) {
    // A heading link only survives when the heading is live AND belongs to
    // the goal's subject (resolveGoalGroupLink) — otherwise the restored
    // goal would sit in a bucket no chip or list ever shows.
    const restored = {
      ...goal,
      groupId: resolveGoalGroupLink(data, goal.categoryId, goal.groupId),
      deletedAt: undefined,
      updatedAt: newerStamp(now, goal.updatedAt),
    };
    return { ...data, goals: [...data.goals, restored] };
  }
  const restored: CategoryGoal = {
    ...current,
    groupId: resolveGoalGroupLink(data, current.categoryId, current.groupId),
    deletedAt: undefined,
    updatedAt: newerStamp(now, current.updatedAt),
  };
  return { ...data, goals: data.goals.map((g) => (g.id === goal.id ? restored : g)) };
}

export interface GoalGroupDeleteSnapshot {
  group: GoalGroup;
  goals: CategoryGoal[];
  tasks: Task[];
}

/** Snapshot of everything a group deletion touches, for its Undo toast:
 *  the group, its live goals, and its linked tasks (plus, for "delete", the
 *  subtasks/archived copies deletion tombstones — mirroring deleteGoalGroup). */
export function goalGroupDeleteSnapshot(data: AppData, groupId: string): GoalGroupDeleteSnapshot | null {
  const group = (data.goalGroups ?? []).find((g) => g.id === groupId && liveGroup(g));
  if (!group) return null;
  const goals = data.goals.filter((g) => !g.deletedAt && g.groupId === groupId);
  // Any live task carrying the link seeds the set — including a subtask that
  // carries it directly — because "keep" unlinks those too and "delete"
  // tombstones them; the snapshot must cover everything either mode touches.
  const topIds = new Set(
    data.tasks.filter((t) => t.goalGroupId === groupId && !t.deletedAt).map((t) => t.id),
  );
  const taskIds = new Set(topIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const t of data.tasks) {
      if (t.parentId && taskIds.has(t.parentId) && !t.deletedAt && !taskIds.has(t.id)) {
        taskIds.add(t.id);
        grew = true;
      }
    }
  }
  return { group, goals, tasks: data.tasks.filter((t) => taskIds.has(t.id)) };
}

/** Undo a group deletion: put back only the snapshotted records (with their
 *  pre-delete links), so later edits elsewhere survive. Pure.
 *
 *  For records still present, only the deletion and the group link are
 *  restored — every other field comes from the current record. That matters
 *  in "keep" mode, where the group's tasks stay on the board and its goals
 *  stay live standalone: a tick or rename made between the deletion and the
 *  Undo tap must not be silently reverted by restoring the snapshot copy.
 *
 *  When the group's subject was deleted since, nothing is revived: the group
 *  would live under a subject no view renders. The subject's own Undo restores
 *  the group from its delete snapshot. */
export function restoreGoalGroupDelete(
  data: AppData,
  snapshot: GoalGroupDeleteSnapshot,
  now: string,
): AppData {
  if (!goalSubjectExists(data, snapshot.group.categoryId)) return data;
  const revive = <T extends { id: string; deletedAt?: string; updatedAt?: string }>(
    list: T[],
    item: T,
    link: Partial<T>,
  ): T[] => {
    const current = list.find((x) => x.id === item.id);
    if (!current) {
      const restored = {
        ...item,
        ...link,
        deletedAt: undefined,
        // Never regress a stamp: the snapshot may be newer than `now` when
        // another device's clock was ahead (hub last-write-wins).
        updatedAt: newerStamp(now, item.updatedAt ?? ""),
      } as T & { updatedAt: string };
      return [...list, restored];
    }
    const restored = {
      ...current,
      ...link,
      deletedAt: undefined,
      updatedAt: newerStamp(now, current.updatedAt ?? ""),
    } as T & { updatedAt: string };
    return list.map((x) => (x.id === item.id ? restored : x));
  };
  let next: AppData = {
    ...data,
    goalGroups: revive(data.goalGroups ?? [], snapshot.group, {}),
    goals: data.goals,
    tasks: data.tasks,
  };
  for (const g of snapshot.goals) {
    // The subject comes back with the heading: in "keep" mode the goal may
    // have been moved to another subject's standalone list since the
    // deletion, and re-grouping it under its old heading while keeping the
    // new subject would strand it in a bucket nobody renders.
    next = {
      ...next,
      goals: revive(next.goals, g, { groupId: g.groupId, categoryId: g.categoryId } as Partial<CategoryGoal>),
    };
  }
  for (const t of snapshot.tasks) {
    // A task relinked to another heading since the deletion keeps that newer
    // link: Undo must not steal it back (the Out Undo follows the same rule).
    // A tombstoned task still carries its own link, so "delete items" Undo
    // restores it exactly.
    const current = next.tasks.find((x) => x.id === t.id);
    const link =
      current?.goalGroupId && current.goalGroupId !== t.goalGroupId
        ? current.goalGroupId
        : t.goalGroupId;
    next = { ...next, tasks: revive(next.tasks, t, { goalGroupId: link } as Partial<Task>) };
  }
  // A task moved to another subject between the delete and the Undo must not
  // get its old heading link back (it would be listed under a foreign subject
  // and counted in its progress). Goals above are re-homed with their heading,
  // so their link stays valid; a task's subject is not ours to change.
  return {
    ...next,
    tasks: next.tasks.map((t) => (t.goalGroupId ? reconcileGoalGroupLink(next, t) : t)),
  };
}

export interface GoalGroupProgress {
  goalsTotal: number;
  goalsDone: number;
  tasksTotal: number;
  tasksDone: number;
  /** goals + tasks */
  total: number;
  /** achieved goals + done tasks */
  done: number;
}

/** Compact heading counts for a group: `done/total` plus the split. With
 *  `date`, task counts cover only that day — exactly the tasks the expanded
 *  group lists — so heading progress always matches what is shown (review 7). */
export function goalGroupProgress(data: AppData, groupId: string, date?: string): GoalGroupProgress {
  const goals = data.goals.filter((g) => live(g) && g.groupId === groupId);
  const tasks = tasksInGroup(data.tasks, groupId, date);
  const goalsDone = goals.filter((g) => !!g.achievedAt).length;
  const tasksDone = tasks.filter((t) => t.done).length;
  return {
    goalsTotal: goals.length,
    goalsDone,
    tasksTotal: tasks.length,
    tasksDone,
    total: goals.length + tasks.length,
    done: goalsDone + tasksDone,
  };
}

/** Where one compact goal chip leads (GR-01): the standalone goals of a
 *  subject (category), or one goal group (heading) inside a subject. */
export type GoalChipTarget =
  | { kind: "standalone"; categoryId: string }
  | { kind: "group"; categoryId: string; groupId: string };

/** One chip on the day view: a subject/heading name plus its progress. Exactly
 *  one chip per subject bucket, however many goals it holds. */
export interface GoalChip {
  target: GoalChipTarget;
  /** `"standalone:<categoryId>"` or the group id. */
  id: string;
  title: string;
  /** Achieved goals + done tasks, over goals + tasks. */
  done: number;
  total: number;
  goalsDone: number;
  goalsTotal: number;
  tasksDone: number;
  tasksTotal: number;
}

/** Standalone-goal progress of one category: achieved over all live standalone. */
export function standaloneGoalProgress(
  data: AppData,
  categoryId: string,
): { done: number; total: number } {
  const goals = data.goals.filter(
    (g) => live(g) && g.categoryId === categoryId && isStandaloneGoal(g),
  );
  return { done: goals.filter((g) => !!g.achievedAt).length, total: goals.length };
}

/**
 * The chips of one category (GR-01), in display order: the subject's own
 * (standalone) chip first — only when it actually holds goals — then one chip
 * per goal group, even an empty one. With `date`, a group's task counts cover
 * only that day, exactly the tasks its sheet lists (the GG-01 rule).
 * Pre-GR-01 data needs no migration: goals without a `groupId` are the
 * standalone chip, and absent `goalGroups` simply means no group chips.
 */
export function goalChipsForCategory(data: AppData, categoryId: string, date?: string): GoalChip[] {
  if (!categoryId) return [];
  const chips: GoalChip[] = [];
  const standalone = standaloneGoalProgress(data, categoryId);
  if (standalone.total > 0) {
    const category = data.categories.find((c) => c.id === categoryId && !c.deletedAt);
    chips.push({
      target: { kind: "standalone", categoryId },
      id: `standalone:${categoryId}`,
      // A blank stored name (corrupt/legacy row) still needs a readable chip.
      title: category?.name?.trim() ? category.name : "Goals",
      done: standalone.done,
      total: standalone.total,
      goalsDone: standalone.done,
      goalsTotal: standalone.total,
      tasksDone: 0,
      tasksTotal: 0,
    });
  }
  for (const group of groupsForCategory(data.goalGroups, categoryId)) {
    const progress = goalGroupProgress(data, group.id, date);
    chips.push({
      target: { kind: "group", categoryId, groupId: group.id },
      id: group.id,
      title: group.title.trim() ? group.title : "Heading",
      done: progress.done,
      total: progress.total,
      goalsDone: progress.goalsDone,
      goalsTotal: progress.goalsTotal,
      tasksDone: progress.tasksDone,
      tasksTotal: progress.tasksTotal,
    });
  }
  return chips;
}

/** New order values for a list (goals, headings) after moving `id` to
 *  `toIndex`. Returns ids in the new order. */
export function reorderedIds<T extends { id: string }>(items: T[], id: string, toIndex: number): string[] {
  const ids = items.map((g) => g.id);
  const from = ids.indexOf(id);
  if (from === -1) return ids;
  ids.splice(from, 1);
  ids.splice(Math.max(0, Math.min(ids.length, toIndex)), 0, id);
  return ids;
}

/**
 * Apply a display order (the ids in their new order) to a goal list: a goal
 * that lands on a different index takes that index as its order and a stamp
 * that never regresses. Goals not listed are untouched, and unchanged goals
 * keep their object identity. Pure.
 */
export function applyGoalOrder(goals: CategoryGoal[], ids: string[], now: string): CategoryGoal[] {
  return goals.map((g) => {
    const index = ids.indexOf(g.id);
    if (index === -1 || index === g.order) return g;
    return { ...g, order: index, updatedAt: newerStamp(now, g.updatedAt) };
  });
}

/**
 * Apply a display order (the ids in their new order) to a category's headings,
 * with the same rules as `applyGoalOrder`: a heading that lands on a different
 * index takes that index as its order and a stamp that never regresses;
 * unlisted headings are untouched and unchanged ones keep their identity.
 * Pure.
 */
export function applyGoalGroupOrder(groups: GoalGroup[], ids: string[], now: string): GoalGroup[] {
  return groups.map((g) => {
    const index = ids.indexOf(g.id);
    if (index === -1 || index === g.order) return g;
    return { ...g, order: index, updatedAt: newerStamp(now, g.updatedAt) };
  });
}

const nextOrder = (orders: number[]): number => orders.reduce((m, o) => Math.max(m, o + 1), 0);

/**
 * Move a goal into a group (`groupId` set) or back out to the main list
 * (`null`). Pure: returns a NEW AppData, or the same object when nothing
 * changes (missing/deleted goal, missing/deleted group, already there).
 * The moved goal is appended after its new siblings so ordering is stable.
 */
export function moveGoalToGroup(
  data: AppData,
  goalId: string,
  groupId: string | null,
  now: string,
): AppData {
  if (groupId) {
    const group = goalGroupById(data.goalGroups, groupId);
    if (!group) return data;
    return moveGoalToSubject(data, goalId, group.categoryId, groupId, now);
  }
  const goal = data.goals.find((g) => g.id === goalId && !g.deletedAt);
  if (!goal) return data;
  return moveGoalToSubject(data, goalId, goal.categoryId, null, now);
}

/**
 * Move a goal to another bucket (GR-01): the standalone goals of any subject
 * (`groupId: null`), or a heading (goal group) of any subject. The goal keeps
 * its achieved/open state and is appended after its new siblings in that lane.
 * Pure: returns a NEW AppData, or the same object when nothing changes
 * (missing/deleted goal, missing/deleted subject or group, a group that does
 * not belong to the named subject, or already in that bucket).
 * Existing callers keep using `moveGoalToGroup`, which delegates here.
 */
export function moveGoalToSubject(
  data: AppData,
  goalId: string,
  categoryId: string,
  groupId: string | null,
  now: string,
): AppData {
  const goal = data.goals.find((g) => g.id === goalId && !g.deletedAt);
  if (!goal || !categoryId) return data;
  if (!data.categories.some((c) => c.id === categoryId && !c.deletedAt)) return data;
  if (groupId) {
    const group = goalGroupById(data.goalGroups, groupId);
    if (!group || group.categoryId !== categoryId) return data;
  }
  if (goal.categoryId === categoryId && (goal.groupId ?? null) === groupId) return data;
  const siblings = data.goals.filter(
    (g) =>
      !g.deletedAt &&
      g.categoryId === categoryId &&
      (groupId ? g.groupId === groupId : isStandaloneGoal(g)) &&
      !g.achievedAt === !goal.achievedAt,
  );
  const order = nextOrder(siblings.map((g) => g.order));
  return {
    ...data,
    goals: data.goals.map((g) =>
      g.id === goalId
        ? {
            ...g,
            categoryId,
            groupId: groupId ?? undefined,
            order,
            // Never stamp a write older than the record it replaces: the hub
            // is last-write-wins, so a regressed stamp would silently drop
            // the move (the store's mapTask/mapGoal guard does the same).
            updatedAt: newerStamp(now, g.updatedAt),
          }
        : g,
    ),
  };
}

/**
 * Link (or unlink, with `null`) a task to a goal group. The task keeps its
 * date/category, so unlinking only removes it from the group window — it
 * stays on the main day board either way. Pure; same object when unchanged.
 */
export function moveTaskToGoalGroup(
  data: AppData,
  taskId: string,
  groupId: string | null,
  now: string,
): AppData {
  const task = data.tasks.find((t) => t.id === taskId && !t.deletedAt && !t.archivedAt);
  if (!task) return data;
  if ((task.goalGroupId ?? null) === groupId) return data;
  if (groupId) {
    // Only a top-level task can be listed in a heading (tasksInGroup excludes
    // subtasks), and only in a heading of its own subject — any other link
    // would be invisible or would show the task under a foreign subject.
    // Unlinking (`null`) always works, so a bad pre-existing link is escapable.
    if (task.parentId) return data;
    const group = goalGroupById(data.goalGroups, groupId);
    if (!group || group.categoryId !== task.categoryId) return data;
  }
  return {
    ...data,
    tasks: data.tasks.map((t) =>
      t.id === taskId
        ? { ...t, goalGroupId: groupId ?? undefined, updatedAt: newerStamp(now, t.updatedAt) }
        : t,
    ),
  };
}

export type GoalGroupDeleteMode = "keep" | "delete";

/**
 * Delete a goal group. Pure; same object when the group is missing/deleted.
 * - "keep": the group is tombstoned and its items move out — goals become
 *   standalone goals of the same category (appended after the existing ones,
 *   in group order), tasks are unlinked from the group but stay on the board.
 * - "delete": the group, its goals and its linked tasks (plus those tasks'
 *   live subtasks, mirroring task deletion) are all tombstoned.
 */
export function deleteGoalGroup(
  data: AppData,
  groupId: string,
  mode: GoalGroupDeleteMode,
  now: string,
): AppData {
  const groups = data.goalGroups ?? [];
  const group = groups.find((g) => g.id === groupId && !g.deletedAt);
  if (!group) return data;

  const members = data.goals
    .filter((g) => !g.deletedAt && g.groupId === groupId)
    .sort(byOrder);
  if (mode === "delete") {
    // Include archived linked tasks too: "delete items" means all of them.
    // Any live task carrying the link seeds the set (a subtask carrying it
    // directly included), matching goalGroupDeleteSnapshot.
    const taskIds = new Set(
      data.tasks.filter((t) => t.goalGroupId === groupId && !t.deletedAt).map((t) => t.id),
    );
    // Tombstone live subtasks of the linked tasks too, like deleteTask does
    // (transitively, so deeper subtasks go whatever their stored order).
    let grew = true;
    while (grew) {
      grew = false;
      for (const t of data.tasks) {
        if (t.parentId && taskIds.has(t.parentId) && !t.deletedAt && !taskIds.has(t.id)) {
          taskIds.add(t.id);
          grew = true;
        }
      }
    }
    // Stamps never regress (newerStamp): a tombstone stamped older than the
    // hub's copy would lose last-write-wins and the task would resurrect.
    return {
      ...data,
      goalGroups: groups.map((g) =>
        g.id === groupId ? { ...g, deletedAt: now, updatedAt: newerStamp(now, g.updatedAt) } : g,
      ),
      goals: data.goals.map((g) =>
        !g.deletedAt && g.groupId === groupId
          ? { ...g, deletedAt: now, updatedAt: newerStamp(now, g.updatedAt) }
          : g,
      ),
      tasks: data.tasks.map((t) =>
        taskIds.has(t.id) ? { ...t, deletedAt: now, updatedAt: newerStamp(now, t.updatedAt) } : t,
      ),
    };
  }

  // "keep": goals move out after the standalone goals of the same category,
  // each lane (open/achieved) appending after its own siblings.
  const standalone = data.goals.filter(
    (g) => !g.deletedAt && g.categoryId === group.categoryId && isStandaloneGoal(g),
  );
  let openNext = nextOrder(
    standalone.filter((g) => !g.achievedAt).map((g) => g.order),
  );
  let doneNext = nextOrder(
    standalone.filter((g) => !!g.achievedAt).map((g) => g.order),
  );
  // Achieved lists sort by achievedAt, not order, but keep orders monotonic
  // anyway so a later un-achieve lands at the end of the open list.
  const movedOrder = new Map<string, number>();
  for (const g of members) {
    if (g.achievedAt) movedOrder.set(g.id, doneNext++);
    else movedOrder.set(g.id, openNext++);
  }
  return {
    ...data,
    goalGroups: groups.map((g) =>
      g.id === groupId ? { ...g, deletedAt: now, updatedAt: newerStamp(now, g.updatedAt) } : g,
    ),
    goals: data.goals.map((g) => {
      const order = movedOrder.get(g.id);
      return order === undefined
        ? g
        : { ...g, groupId: undefined, order, updatedAt: newerStamp(now, g.updatedAt) };
    }),
    tasks: data.tasks.map((t) =>
      !t.deletedAt && t.goalGroupId === groupId
        ? { ...t, goalGroupId: undefined, updatedAt: newerStamp(now, t.updatedAt) }
        : t,
    ),
  };
}
