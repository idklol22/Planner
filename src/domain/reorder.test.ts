import { describe, expect, it } from "vitest";
import type { Task } from "./model";
import { dropIndex, moveTask, stepTarget } from "./reorder";

const OLD = "2026-01-01T00:00:00.000Z";
const NOW = "2026-02-01T00:00:00.000Z";
function task(id: string, categoryId: string | null, order: number, extra: Partial<Task> = {}): Task {
  return {
    id, title: id, categoryId, order, date: "2026-02-01", done: false,
    createdAt: OLD, updatedAt: OLD, ...extra,
  } as Task;
}
const base = () => [task("a", "w", 0), task("b", "w", 1), task("c", "w", 2), task("d", "h", 0), task("i", null, 0)];
const layout = (tasks: Task[], cat: string | null) =>
  tasks.filter((t) => t.categoryId === cat && !t.parentId && !t.deletedAt && !t.archivedAt)
    .sort((x, y) => x.order - y.order)
    .map((t) => `${t.id}${t.order}`);
const stamped = (tasks: Task[]) => tasks.filter((t) => t.updatedAt !== OLD).map((t) => t.id).sort();

describe("moveTask", () => {
  it("reorders within a category and stamps only changed rows", () => {
    const out = moveTask(base(), "c", "w", 1, NOW);
    expect(layout(out, "w")).toEqual(["a0", "c1", "b2"]);
    expect(stamped(out)).toEqual(["b", "c"]);
  });
  it("moves across categories", () => {
    const out = moveTask(base(), "a", "h", 1, NOW);
    expect(layout(out, "h")).toEqual(["d0", "a1"]);
    expect(stamped(out)).toEqual(["a"]);
  });
  it("moves into an empty category and into Inbox", () => {
    expect(layout(moveTask(base(), "a", "empty", 5, NOW), "empty")).toEqual(["a0"]);
    expect(layout(moveTask(base(), "a", null, 0, NOW), null)).toEqual(["a0", "i1"]);
  });
  it("returns the same array for a no-op or an unmovable task", () => {
    const tasks = [...base(), task("s", "w", 0, { parentId: "a" }), task("x", "w", 9, { deletedAt: OLD })];
    for (const [id, cat, at] of [["b", "w", 1], ["c", "w", 99], ["nope", "w", 0], ["s", "h", 0], ["x", "h", 0]] as const) {
      expect(moveTask(tasks, id, cat, at, NOW)).toBe(tasks);
    }
  });
  it("ignores deleted, archived, other-day and sub tasks; leaves subtasks alone", () => {
    const extra = [
      task("del", "h", 0, { deletedAt: OLD }),
      task("arc", "h", 0, { archivedAt: OLD }),
      task("day", "h", 0, { date: "2026-02-02" }),
      task("sub", "w", 0, { parentId: "a" }),
    ];
    const out = moveTask([...base(), ...extra], "a", "h", 0, NOW);
    expect(stamped(out)).toEqual(["a", "d"]);
    expect(out.find((t) => t.id === "sub")).toBe(extra[3]);
  });
  it("treats tasks of a gone category as Inbox without rewriting their category", () => {
    const tasks = [task("g", "gone", 0), task("i", null, 1)];
    const out = moveTask(tasks, "g", null, 1, NOW, new Set(["w"]));
    expect(out.map((t) => [t.id, t.categoryId, t.order])).toEqual([["g", "gone", 1], ["i", null, 0]]);
  });
});

describe("dropIndex", () => {
  it("accounts for hidden rows", () => {
    expect(dropIndex(["a", "hidden", "b"], "z", ["a", "b"], 1)).toBe(2);
    expect(dropIndex(["a", "b", "hidden"], "z", ["a", "b"], 2)).toBe(2);
    expect(dropIndex(["a", "b", "c"], "a", ["a", "b", "c"], 2)).toBe(2);
    expect(dropIndex([], "a", [], 0)).toBe(0);
  });
});

describe("stepTarget", () => {
  const groups = [{ categoryId: "w", ids: ["a", "b"] }, { categoryId: "e", ids: [] }, { categoryId: null, ids: ["i"] }];
  it("steps within a section and crosses at the edges", () => {
    expect(stepTarget(groups, "a", 1)).toEqual({ categoryId: "w", visibleIndex: 1 });
    expect(stepTarget(groups, "b", 1)).toEqual({ categoryId: "e", visibleIndex: 0 });
    expect(stepTarget(groups, "i", -1)).toEqual({ categoryId: "e", visibleIndex: 0 });
    expect(stepTarget(groups, "a", -1)).toBeNull();
    expect(stepTarget(groups, "i", 1)).toBeNull();
  });
});
