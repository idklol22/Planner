import { describe, expect, it } from "vitest";
import {
  emptySharedView,
  groupSharedTasks,
  isSharedCategory,
  normalizeSharedView,
  otherProfile,
  sharedGoalChips,
  sharedGoalLabel,
  sharedNotesFor,
  tasksForSharedDate,
  type SharedCategory,
  type SharedNote,
  type SharedTask,
} from "./model";

const category = (id: string, name: string, order = 0, shared?: boolean | number): SharedCategory => ({
  id,
  name,
  order,
  ...(shared === undefined ? {} : { shared }),
});

const task = (id: string, date: string, patch: Partial<SharedTask> = {}): SharedTask => ({
  id,
  title: id,
  date,
  ...patch,
});

const note = (id: string, target: string, text: string, updatedAt: string): SharedNote => ({
  id,
  author: "me",
  target,
  text,
  createdAt: updatedAt,
  updatedAt,
});

describe("profile helpers", () => {
  it("flips between the two profiles", () => {
    expect(otherProfile("me")).toBe("her");
    expect(otherProfile("her")).toBe("me");
  });

  it("treats a missing shared flag as shared, and 0/false as private", () => {
    expect(isSharedCategory(category("a", "A"))).toBe(true);
    expect(isSharedCategory(category("b", "B", 0, true))).toBe(true);
    expect(isSharedCategory(category("c", "C", 0, 0))).toBe(false);
    expect(isSharedCategory(category("d", "D", 0, false))).toBe(false);
    expect(isSharedCategory(null)).toBe(false);
  });
});

describe("shared goal labels", () => {
  it("prefers a local title, then a hub metric with its target", () => {
    expect(sharedGoalLabel({ id: "g", title: " Read 20 pages ", metric: "pages" })).toBe("Read 20 pages");
    expect(sharedGoalLabel({ id: "g", metric: "pages", target: 20 })).toBe("pages · 20");
    expect(sharedGoalLabel({ id: "g" })).toBe("Goal");
  });
});

describe("shared goal chips (GR-01)", () => {
  it("is one chip per subject with done/total, unknown subjects last", () => {
    const chips = sharedGoalChips(
      [
        { id: "a", categoryId: "two", achievedAt: "2026-01-01T00:00:00Z" },
        { id: "b", categoryId: "one" },
        { id: "c", categoryId: "two" },
        { id: "d", scopeCategoryId: "gone" },
        { id: "e" },
      ],
      [category("one", "One", 0), category("two", "Two", 1), category("three", "Three", 2)],
    );
    expect(chips.map((c) => [c.categoryId, c.name, c.done, c.total])).toEqual([
      ["one", "One", 0, 1],
      ["two", "Two", 1, 2],
      ["", "Goals", 0, 2],
    ]);
    expect(chips[1].goals.map((g) => g.id)).toEqual(["a", "c"]);
  });

  it("returns no chips when there are no goals", () => {
    expect(sharedGoalChips([], [category("one", "One")])).toEqual([]);
  });

  it("names a blank category Goals and honours category order over array position (GQ pass 1 follow-up)", () => {
    const chips = sharedGoalChips(
      [
        { id: "a", categoryId: "two" },
        { id: "b", categoryId: "one" },
      ],
      [category("two", "  ", 5), category("one", "One", 1)],
    );
    expect(chips.map((c) => [c.categoryId, c.name])).toEqual([
      ["one", "One"],
      ["two", "Goals"],
    ]);
  });

  it("never chips up a deleted goal (GQ pass 1)", () => {
    const chips = sharedGoalChips(
      [
        { id: "live", categoryId: "one" },
        { id: "dead", categoryId: "one", deletedAt: "2026-01-01T00:00:00Z" },
        { id: "dead-loose", deletedAt: "2026-01-01T00:00:00Z" },
      ],
      [category("one", "One", 0)],
    );
    expect(chips.map((c) => [c.categoryId, c.total])).toEqual([["one", 1]]);
    expect(chips[0].goals.map((g) => g.id)).toEqual(["live"]);
  });
});

describe("shared task grouping", () => {
  it("keeps only live top-level tasks for a date, in author order", () => {
    const tasks = [
      task("b", "2026-11-29", { order: 2 }),
      task("a", "2026-11-29", { order: 1 }),
      task("sub", "2026-11-29", { order: 0, parentId: "a" }),
      task("gone", "2026-11-29", { deletedAt: "x" }),
      task("old", "2026-11-29", { archivedAt: "x" }),
      task("other", "2026-11-28"),
    ];
    expect(tasksForSharedDate(tasks, "2026-11-29").map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("groups by category order with loose tasks last, skipping empty groups", () => {
    const sections = groupSharedTasks(
      [
        task("1", "d", { categoryId: "two" }),
        task("2", "d", { categoryId: "one" }),
        task("3", "d"),
      ],
      [category("one", "One", 0), category("two", "Two", 1), category("three", "Three", 2)],
    );
    expect(sections.map((s) => s.category?.id ?? null)).toEqual(["one", "two", null]);
    expect(sections[2].tasks.map((t) => t.id)).toEqual(["3"]);
  });

  it("puts a task from a hidden category into Inbox instead of a new section", () => {
    const sections = groupSharedTasks(
      [task("hidden", "d", { categoryId: "private" }), task("loose", "d")],
      [category("one", "One")],
    );
    expect(sections.map((s) => s.category?.id ?? null)).toEqual([null]);
    expect(sections[0].tasks.map((t) => t.id)).toEqual(["hidden", "loose"]);
  });

  it("does not mutate the caller's task array", () => {
    const tasks = [task("b", "d", { order: 2 }), task("a", "d", { order: 1 })];
    tasksForSharedDate(tasks, "d");
    expect(tasks.map((t) => t.id)).toEqual(["b", "a"]);
  });
});

describe("notes", () => {
  it("keeps only live notes for the viewed target, oldest first", () => {
    const notes = [
      note("n2", "her", "second", "2026-11-29T10:00:00Z"),
      note("mine", "me", "not hers", "2026-11-29T09:00:00Z"),
      note("n1", "her", "first", "2026-11-29T08:00:00Z"),
      note("deleted", "her", "gone", "2026-11-29T07:00:00Z"),
    ];
    notes[3].deletedAt = "2026-11-29T11:00:00Z";
    expect(sharedNotesFor(notes, "her").map((n) => n.text)).toEqual(["first", "second"]);
  });

  it("renders a note without a timestamp instead of throwing", () => {
    const notes = [
      { ...note("late", "her", "dated", "2026-11-29T10:00:00Z") },
      { ...note("early", "her", "undated", ""), updatedAt: undefined as unknown as string },
    ];
    expect(sharedNotesFor(notes, "her").map((n) => n.text)).toEqual(["undated", "dated"]);
  });
});

describe("normalizeSharedView", () => {
  it("returns empty lists for a missing or malformed response", () => {
    expect(normalizeSharedView(undefined)).toEqual(emptySharedView());
    expect(normalizeSharedView({ tasks: "nope" })).toEqual(emptySharedView());
  });

  it("drops records without an id but keeps the rest", () => {
    const view = normalizeSharedView({
      tasks: [task("ok", "d"), { title: "idless" }],
      notes: [note("n", "her", "hi", "t")],
    });
    expect(view.tasks).toHaveLength(1);
    expect(view.notes).toHaveLength(1);
  });
});
