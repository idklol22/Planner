import { describe, expect, it } from "vitest";
import { defaultData, makeTask } from "../domain/model";
import { emptySharedView, type SharedTask } from "./model";
import { selfWidgetSnapshot, sharedWidgetSnapshot } from "./widget";

const DATE = "2026-11-29";

describe("selfWidgetSnapshot", () => {
  it("keeps the existing task rows and adds category counts", () => {
    const data = defaultData();
    const dataWithCat = {
      ...data,
      categories: [
        {
          id: "c1",
          name: "Study",
          color: "#123456",
          order: 0,
          linkedSubjectId: null,
          archived: false,
          createdAt: "t",
          updatedAt: "t",
        },
      ],
      tasks: [
        { ...makeTask(DATE, "Read", 0), id: "t1", categoryId: "c1", done: true, time: "09:00" },
        { ...makeTask(DATE, "Write", 1), id: "t2", categoryId: "c1" },
        { ...makeTask(DATE, "Child", 2), id: "t3", parentId: "t1" },
        { ...makeTask("2026-11-28", "Other day", 0), id: "t4" },
      ],
    };
    const snapshot = selfWidgetSnapshot(dataWithCat, DATE);
    expect(snapshot.heading).toBe("Today");
    expect(snapshot.tasks).toEqual([
      { title: "Read", time: "09:00", done: true },
      { title: "Write", time: "", done: false },
    ]);
    expect(snapshot.categories).toEqual([{ name: "Study", done: 1, total: 2 }]);
    expect(snapshot.notes).toEqual([]);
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
      heading: "Their day",
      tasks: [],
      categories: [
        { name: "Study", done: 1, total: 2 },
        { name: "Inbox", done: 0, total: 1 },
      ],
      notes: ["Great work"],
    });
  });
});
