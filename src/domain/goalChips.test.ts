import { describe, expect, it } from "vitest";
import {
  goalChipsForCategory,
  moveGoalToSubject,
  openGoals,
  standaloneGoalProgress,
} from "./goals";
import {
  AppDataSchema,
  defaultData,
  makeCategory,
  makeGoal,
  makeGoalGroup,
  makeTask,
  parseAppData,
  type AppData,
  type CategoryGoal,
  type GoalGroup,
  type Task,
} from "./model";

const NOW = "2026-12-14T10:00:00.000Z";
const DAY = "2026-12-14";

const group = (id: string, cat: string, order: number, extra: Partial<GoalGroup> = {}): GoalGroup => ({
  ...makeGoalGroup(cat, id, order),
  id,
  title: id,
  ...extra,
});

const goal = (id: string, cat: string, order: number, extra: Partial<CategoryGoal> = {}): CategoryGoal => ({
  ...makeGoal(cat, id, order),
  id,
  title: id,
  ...extra,
});

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  ...makeTask(DAY, id, 0),
  id,
  title: id,
  categoryId: "c1",
  ...extra,
});

function fixture(): AppData {
  return {
    ...defaultData(),
    categories: [
      { ...makeCategory("Study", 0), id: "c1" },
      { ...makeCategory("Home", 1), id: "c2" },
    ],
    goalGroups: [group("g1", "c1", 0), group("g2", "c1", 1), group("g3", "c2", 0)],
    goals: [
      goal("solo-a", "c1", 0),
      goal("solo-b", "c1", 1),
      goal("solo-done", "c1", 2, { achievedAt: "2026-12-01T00:00:00Z" }),
      goal("solo-deleted", "c1", 3, { deletedAt: NOW }),
      goal("in-g1", "c1", 0, { groupId: "g1" }),
      goal("in-g1-done", "c1", 1, { groupId: "g1", achievedAt: "2026-12-02T00:00:00Z" }),
      goal("home-solo", "c2", 0),
    ],
    tasks: [
      task("g1-task", { goalGroupId: "g1" }),
      task("g1-task-done", { goalGroupId: "g1", done: true, order: 1 }),
      task("g1-other-day", { goalGroupId: "g1", date: "2026-12-15", order: 2 }),
    ],
  };
}

describe("goal chips (GR-01)", () => {
  it("is one chip per subject bucket, with name + done/total progress", () => {
    const data = fixture();
    const chips = goalChipsForCategory(data, "c1", DAY);
    expect(chips.map((c) => [c.id, c.title, c.done, c.total])).toEqual([
      ["standalone:c1", "Study", 1, 3],
      ["g1", "g1", 2, 4],
      ["g2", "g2", 0, 0],
    ]);
    expect(chips[0].target).toEqual({ kind: "standalone", categoryId: "c1" });
    expect(chips[1].target).toEqual({ kind: "group", categoryId: "c1", groupId: "g1" });
    // Grouped goals never leak into the standalone chip's counts.
    expect(chips[0].goalsTotal).toBe(3);
    expect(standaloneGoalProgress(data, "c1")).toEqual({ done: 1, total: 3 });
  });

  it("scopes a group's task counts to the day on screen", () => {
    const data = fixture();
    const chip = goalChipsForCategory(data, "c1", DAY).find((c) => c.id === "g1")!;
    expect(chip.tasksTotal).toBe(2);
    expect(chip.tasksDone).toBe(1);
    const undated = goalChipsForCategory(data, "c1").find((c) => c.id === "g1")!;
    expect(undated.tasksTotal).toBe(3);
  });

  it("omits the standalone chip when a subject holds no standalone goals", () => {
    const data: AppData = {
      ...fixture(),
      goals: fixture().goals.filter((g) => g.categoryId !== "c1" || g.groupId),
    };
    expect(goalChipsForCategory(data, "c1", DAY).map((c) => c.id)).toEqual(["g1", "g2"]);
    expect(goalChipsForCategory(data, "missing")).toEqual([]);
    expect(goalChipsForCategory(data, "")).toEqual([]);
  });

  it("falls back to readable names for blank subject/heading titles (GQ pass 1 follow-up)", () => {
    const base = fixture();
    const data: AppData = {
      ...base,
      categories: base.categories.map((c) => (c.id === "c1" ? { ...c, name: "  " } : c)),
      goalGroups: (base.goalGroups ?? []).map((g) => (g.id === "g1" ? { ...g, title: "" } : g)),
    };
    const chips = goalChipsForCategory(data, "c1", DAY);
    expect(chips[0].title).toBe("Goals");
    expect(chips[1].title).toBe("Heading");
  });

  it("loads pre-GR-01 data unchanged: standalone goals chip up, no groups", () => {
    const { goalGroups: _goalGroups, goals, tasks, ...rest } = fixture();
    const legacyGoals = goals.map(({ groupId: _g, ...g }) => g);
    const legacyTasks = tasks.map(({ goalGroupId: _t, ...t }) => t);
    const legacy = { ...rest, goals: legacyGoals, tasks: legacyTasks };
    const parsed = parseAppData(JSON.parse(JSON.stringify(legacy)));
    expect(parsed.goalGroups ?? []).toEqual([]);
    const chips = goalChipsForCategory(parsed, "c1");
    expect(chips).toHaveLength(1);
    expect(chips[0]).toMatchObject({ title: "Study", done: 2, total: 5 });
    expect(AppDataSchema.safeParse(legacy).success).toBe(true);
  });
});

describe("moving a goal between subjects (GR-01)", () => {
  it("moves a standalone goal to another subject's standalone goals, appended", () => {
    const data = fixture();
    const next = moveGoalToSubject(data, "solo-a", "c2", null, NOW);
    const moved = next.goals.find((g) => g.id === "solo-a")!;
    expect(moved.categoryId).toBe("c2");
    expect(moved.groupId).toBeUndefined();
    expect(moved.order).toBeGreaterThan(next.goals.find((g) => g.id === "home-solo")!.order);
    expect(openGoals(next.goals, "c1").map((g) => g.id)).not.toContain("solo-a");
    expect(openGoals(next.goals, "c2").map((g) => g.id)).toContain("solo-a");
  });

  it("moves a goal into a heading of another subject, adopting its subject", () => {
    const data = fixture();
    const next = moveGoalToSubject(data, "solo-a", "c2", "g3", NOW);
    const moved = next.goals.find((g) => g.id === "solo-a")!;
    expect(moved.categoryId).toBe("c2");
    expect(moved.groupId).toBe("g3");
  });

  it("moves a grouped goal out to another subject's standalone goals", () => {
    const data = fixture();
    const next = moveGoalToSubject(data, "in-g1", "c2", null, NOW);
    const moved = next.goals.find((g) => g.id === "in-g1")!;
    expect(moved.categoryId).toBe("c2");
    expect(moved.groupId).toBeUndefined();
  });

  it("keeps an achieved goal in the achieved lane of its new bucket", () => {
    const data = fixture();
    const next = moveGoalToSubject(data, "solo-done", "c2", null, NOW);
    const moved = next.goals.find((g) => g.id === "solo-done")!;
    expect(moved.categoryId).toBe("c2");
    expect(moved.achievedAt).toBe("2026-12-01T00:00:00Z");
    expect(moved.order).toBeGreaterThanOrEqual(0);
  });

  it("is a no-op for a missing goal/subject/group, a mismatched group, or no change", () => {
    const data = fixture();
    expect(moveGoalToSubject(data, "missing", "c2", null, NOW)).toBe(data);
    expect(moveGoalToSubject(data, "solo-a", "missing", null, NOW)).toBe(data);
    expect(moveGoalToSubject(data, "solo-a", "c2", "missing", NOW)).toBe(data);
    // g1 belongs to c1, not c2.
    expect(moveGoalToSubject(data, "solo-a", "c2", "g1", NOW)).toBe(data);
    // Already in that bucket.
    expect(moveGoalToSubject(data, "solo-a", "c1", null, NOW)).toBe(data);
    expect(moveGoalToSubject(data, "in-g1", "c1", "g1", NOW)).toBe(data);
    // Deleted goal.
    expect(moveGoalToSubject(data, "solo-deleted", "c2", null, NOW)).toBe(data);
  });
});
