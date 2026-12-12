import type { AppData, CategoryGoal, GoalGroup, Task } from "./model";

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
 *  completes it there and vice versa. Top-level only: subtask copies stay out. */
export function tasksInGroup(tasks: Task[], groupId: string): Task[] {
  if (!groupId) return [];
  return tasks
    .filter(
      (t) => t.goalGroupId === groupId && !t.parentId && !t.deletedAt && !t.archivedAt,
    )
    .sort(byTaskOrder);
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

/** Compact heading counts for a group: `done/total` plus the split. */
export function goalGroupProgress(data: AppData, groupId: string): GoalGroupProgress {
  const goals = data.goals.filter((g) => live(g) && g.groupId === groupId);
  const tasks = tasksInGroup(data.tasks, groupId);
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

/** New order values for a category's open goals after moving `id` to `toIndex`. Returns ids in the new order. */
export function reorderedIds(open: CategoryGoal[], id: string, toIndex: number): string[] {
  const ids = open.map((g) => g.id);
  const from = ids.indexOf(id);
  if (from === -1) return ids;
  ids.splice(from, 1);
  ids.splice(Math.max(0, Math.min(ids.length, toIndex)), 0, id);
  return ids;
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
  const goal = data.goals.find((g) => g.id === goalId && !g.deletedAt);
  if (!goal) return data;
  if ((goal.groupId ?? null) === groupId) return data;
  if (groupId && !goalGroupById(data.goalGroups, groupId)) return data;
  const siblings = groupId
    ? data.goals.filter((g) => !g.deletedAt && g.groupId === groupId)
    : data.goals.filter((g) => !g.deletedAt && g.categoryId === goal.categoryId && isStandaloneGoal(g) && !g.achievedAt === !goal.achievedAt);
  // Append within the goal's achieved/open lane (open and achieved lists are
  // separate), after every sibling in that lane; for a group, after all its
  // goals in the same lane.
  const order = nextOrder(siblings.map((g) => g.order));
  return {
    ...data,
    goals: data.goals.map((g) =>
      g.id === goalId ? { ...g, groupId: groupId ?? undefined, order, updatedAt: now } : g,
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
  if (groupId && !goalGroupById(data.goalGroups, groupId)) return data;
  return {
    ...data,
    tasks: data.tasks.map((t) =>
      t.id === taskId ? { ...t, goalGroupId: groupId ?? undefined, updatedAt: now } : t,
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
    const taskIds = new Set(
      data.tasks
        .filter((t) => t.goalGroupId === groupId && !t.parentId && !t.deletedAt)
        .map((t) => t.id),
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
    return {
      ...data,
      goalGroups: groups.map((g) => (g.id === groupId ? { ...g, deletedAt: now, updatedAt: now } : g)),
      goals: data.goals.map((g) =>
        !g.deletedAt && g.groupId === groupId ? { ...g, deletedAt: now, updatedAt: now } : g,
      ),
      tasks: data.tasks.map((t) => (taskIds.has(t.id) ? { ...t, deletedAt: now, updatedAt: now } : t)),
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
    goalGroups: groups.map((g) => (g.id === groupId ? { ...g, deletedAt: now, updatedAt: now } : g)),
    goals: data.goals.map((g) => {
      const order = movedOrder.get(g.id);
      return order === undefined ? g : { ...g, groupId: undefined, order, updatedAt: now };
    }),
    tasks: data.tasks.map((t) =>
      !t.deletedAt && t.goalGroupId === groupId ? { ...t, goalGroupId: undefined, updatedAt: now } : t,
    ),
  };
}
