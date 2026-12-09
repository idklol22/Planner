import { describe, expect, it } from "vitest";
import { defaultData, makeTask, type Category } from "../domain/model";
import { emptySharedView, type SharedTask } from "./model";
import {
  fitWidgetSnapshot,
  selfWidgetSnapshot,
  sharedWidgetSnapshot,
  widgetSnapshotJSON,
  WIDGET_SNAPSHOT_MAX_CHARS,
  type WidgetSnapshot,
} from "./widget";

const DATE = "2026-11-29";

const category = (id: string, name: string, order: number): Category => ({
  id,
  name,
  color: "#123456",
  order,
  linkedSubjectId: null,
  archived: false,
  createdAt: "t",
  updatedAt: "t",
});

describe("selfWidgetSnapshot", () => {
  it("keeps the existing task rows and adds category counts", () => {
    const data = defaultData();
    const dataWithCat = {
      ...data,
      categories: [category("c1", "Study", 0)],
      tasks: [
        { ...makeTask(DATE, "Read", 0), id: "t1", categoryId: "c1", done: true, time: "09:00" },
        { ...makeTask(DATE, "Write", 1), id: "t2", categoryId: "c1" },
        { ...makeTask(DATE, "Child", 2), id: "t3", parentId: "t1" },
        { ...makeTask("2026-11-28", "Other day", 0), id: "t4" },
      ],
    };
    const snapshot = selfWidgetSnapshot(dataWithCat, DATE);
    expect(snapshot.heading).toBe("Today");
    expect(snapshot.date).toBe(DATE);
    expect(snapshot.profile).toBe("self");
    expect(snapshot.tasks).toEqual([
      { id: expect.any(String), title: "Read", time: "09:00", done: true },
      { id: expect.any(String), title: "Write", time: "", done: false },
    ]);
    expect(snapshot.categories).toEqual([{ name: "Study", done: 1, total: 2 }]);
    expect(snapshot.notes).toEqual([]);
  });

  it("orders groups by category order with Inbox last, matching the shared snapshot", () => {
    const data = {
      ...defaultData(),
      categories: [category("first", "First", 0), category("second", "Second", 1)],
      tasks: [
        // Authored in the opposite order to the categories.
        { ...makeTask(DATE, "B", 0), id: "b", categoryId: "second", done: true },
        { ...makeTask(DATE, "Loose", 1), id: "l" },
        { ...makeTask(DATE, "A", 2), id: "a", categoryId: "first" },
        { ...makeTask(DATE, "Unknown", 3), id: "u", categoryId: "deleted" },
      ],
    };
    const snapshot = selfWidgetSnapshot(data, DATE);
    expect(snapshot.categories).toEqual([
      { name: "First", done: 0, total: 1 },
      { name: "Second", done: 1, total: 1 },
      { name: "Inbox", done: 0, total: 2 },
    ]);
    // The legacy row list is still in author order and capped at twenty.
    expect(snapshot.tasks.map((row) => row.title)).toEqual(["B", "Loose", "A", "Unknown"]);
  });

  it("keeps archived categories out of the named groups and skips empty ones", () => {
    const data = {
      ...defaultData(),
      categories: [
        { ...category("archived", "Archived", 0), archived: true },
        category("live", "Live", 1),
      ],
      tasks: [{ ...makeTask(DATE, "Old", 0), id: "old", categoryId: "archived" }],
    };
    expect(selfWidgetSnapshot(data, DATE).categories).toEqual([{ name: "Inbox", done: 0, total: 1 }]);
  });

  it("caps self task rows at 20 so the tile can scroll the rest", () => {
    const data = {
      ...defaultData(),
      tasks: Array.from({ length: 25 }, (_, i) => ({
        ...makeTask(DATE, `Task ${i + 1}`, i),
        id: `t${i + 1}`,
      })),
    };
    const snapshot = selfWidgetSnapshot(data, DATE);
    expect(snapshot.tasks).toHaveLength(20);
    expect(snapshot.tasks[0].title).toBe("Task 1");
    expect(snapshot.tasks[19].title).toBe("Task 20");
  });
});

describe("sharedWidgetSnapshot", () => {
  it("builds counts from their tasks and note texts, with no editable task rows", () => {
    const tasks: SharedTask[] = [
      { id: "t1", title: "Read", date: DATE, categoryId: "c1", done: true, order: 0 },
      { id: "t2", title: "Write", date: DATE, categoryId: "c1", order: 1 },
      { id: "t3", title: "Walk", date: DATE, order: 2 },
      { id: "t4", title: "Tomorrow", date: "2026-11-30", order: 0 },
    ];
    const snapshot = sharedWidgetSnapshot(
      {
        ...emptySharedView(),
        tasks,
        categories: [{ id: "c1", name: "Study", order: 0 }],
        notes: [
          {
            id: "n1",
            author: "me",
            target: "her",
            text: "Great work",
            createdAt: "t1",
            updatedAt: "t1",
          },
          {
            id: "n2",
            author: "her",
            target: "me",
            text: "not on her view",
            createdAt: "t0",
            updatedAt: "t0",
          },
        ],
      },
      "her",
      DATE,
    );
    expect(snapshot).toEqual({
      date: DATE,
      profile: "other",
      heading: "SA's day",
      tasks: [],
      categories: [
        { name: "Study", done: 1, total: 2 },
        { name: "Inbox", done: 0, total: 1 },
      ],
      notes: ["Great work"],
    });
  });

  it("emits an empty but well-formed snapshot when the view has no data", () => {
    expect(sharedWidgetSnapshot(emptySharedView(), "her", DATE)).toEqual({
      date: DATE,
      profile: "other",
      heading: "SA's day",
      tasks: [],
      categories: [],
      notes: [],
    });
  });
});

describe("widget bridge payload", () => {
  const oversized = (): WidgetSnapshot => ({
    date: DATE,
    profile: "other",
    heading: "Their day",
    tasks: [],
    categories: [
      { name: "C".repeat(4000), done: 1, total: 2 },
      { name: "D".repeat(4000), done: 0, total: 1 },
    ],
    notes: Array.from({ length: 8 }, (_, index) => "N".repeat(4000) + index),
  });

  it("fits under the native limit while keeping every canonical key", () => {
    const source = oversized();
    const json = widgetSnapshotJSON(source);
    expect(json.length).toBeLessThan(WIDGET_SNAPSHOT_MAX_CHARS);
    expect(new TextEncoder().encode(json).length).toBeLessThan(WIDGET_SNAPSHOT_MAX_CHARS);
    const parsed = JSON.parse(json);
    for (const key of ["date", "profile", "heading", "tasks", "categories", "notes"]) {
      expect(parsed).toHaveProperty(key);
    }
    expect(parsed.profile).toBe("other");
    expect(parsed.notes.length).toBeGreaterThan(0);
    expect(parsed.notes[0].length).toBeLessThan(source.notes[0].length);
    // The caller's snapshot is never mutated by the trim.
    expect(source.notes[0]).toHaveLength(4001);
  });

  it("trims deterministically and is stable on a second pass", () => {
    const once = widgetSnapshotJSON(oversized());
    expect(widgetSnapshotJSON(fitWidgetSnapshot(oversized()))).toBe(once);
    expect(widgetSnapshotJSON(fitWidgetSnapshot(fitWidgetSnapshot(oversized())))).toBe(once);
  });

  it("never leaves a lone surrogate when trimming emoji-heavy text", () => {
    const source: WidgetSnapshot = {
      date: DATE,
      profile: "self",
      heading: "Today",
      tasks: [],
      categories: [],
      notes: ["😀".repeat(10_000)],
    };
    const fitted = fitWidgetSnapshot(source);
    const json = JSON.stringify(fitted);
    expect(new TextEncoder().encode(json).length).toBeLessThan(WIDGET_SNAPSHOT_MAX_CHARS);
    const stripped = fitted.notes[0].replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "");
    expect(/[\uD800-\uDFFF]/.test(stripped)).toBe(false);
    expect(source.notes[0]).toHaveLength(20_000);
  });

  it("drops tail rows when fixed overhead alone exceeds the limit", () => {
    const source: WidgetSnapshot = {
      date: DATE,
      profile: "self",
      heading: "Today",
      tasks: Array.from({ length: 1200 }, () => ({ id: "", title: "", time: "", done: false })),
      categories: [],
      notes: [],
    };
    const parsed = JSON.parse(widgetSnapshotJSON(source));
    expect(parsed.profile).toBe("self");
    expect(parsed.tasks.length).toBeLessThan(source.tasks.length);
    expect(parsed.tasks.every((row: { title: string; time: string; done: boolean }) =>
      "title" in row && "time" in row && "done" in row,
    )).toBe(true);
  });
});
