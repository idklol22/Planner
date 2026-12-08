import { describe, expect, it } from "vitest";
import type { Category, Task } from "../domain/model";
import { DEFAULT_NOTIFY_SETTINGS, type NotifySettings } from "./settings";
import { inQuietWindow, nextReminderTimes, pendingForReminder, reminderText } from "./reminders";

const DAY = "2026-01-12";
const OTHER_DAY = "2026-01-13";

function task(id: string, extra: Partial<Task> = {}): Task {
  return {
    id,
    title: id,
    date: DAY,
    categoryId: null,
    parentId: null,
    seriesId: null,
    habitId: null,
    order: 0,
    done: false,
    deadline: false,
    kind: "general",
    note: null,
    createdAt: "2026-01-01T09:00:00.000Z",
    updatedAt: "2026-01-01T09:00:00.000Z",
    ...extra,
  };
}

function category(id: string, order: number): Category {
  return {
    id,
    name: id,
    color: "#52525b",
    order,
    linkedSubjectId: null,
    archived: false,
    createdAt: "2026-01-01T09:00:00.000Z",
    updatedAt: "2026-01-01T09:00:00.000Z",
  };
}

const settings = (extra: Partial<NotifySettings> = {}): NotifySettings => ({
  ...DEFAULT_NOTIFY_SETTINGS,
  ...extra,
});

describe("pendingForReminder", () => {
  const work = category("work", 0);
  const home = category("home", 1);

  it("lists the day's live, open, top-level tasks in day-view order", () => {
    const tasks = [
      task("inbox", { order: 9 }),
      task("home-b", { categoryId: "home", order: 1 }),
      task("work-b", { categoryId: "work", order: 1 }),
      task("home-a", { categoryId: "home", order: 0 }),
      task("work-a", { categoryId: "work", order: 0 }),
      task("done", { categoryId: "work", done: true }),
      task("subtask", { parentId: "work-a" }),
      task("deleted", { deletedAt: "2026-01-12T08:00:00.000Z" }),
      task("archived", { archivedAt: "2026-01-12T08:00:00.000Z" }),
      task("other-day", { date: OTHER_DAY }),
    ];

    expect(pendingForReminder(tasks, [work, home], DAY, settings())).toEqual([
      "work-a",
      "work-b",
      "home-a",
      "home-b",
      "inbox",
    ]);
  });

  it("feeds reminders only from the chosen lists", () => {
    const tasks = [
      task("work-a", { categoryId: "work" }),
      task("home-a", { categoryId: "home" }),
      task("inbox"),
    ];
    expect(pendingForReminder(tasks, [work, home], DAY, settings({ categoryIds: ["home"] }))).toEqual([
      "home-a",
    ]);
    expect(
      pendingForReminder(tasks, [work, home], DAY, settings({ categoryIds: ["work", "home"] })),
    ).toEqual(["work-a", "home-a"]);
  });

  it("never matches an unknown list id", () => {
    const tasks = [task("work-a", { categoryId: "work" })];
    expect(pendingForReminder(tasks, [work, home], DAY, settings({ categoryIds: ["nope"] }))).toEqual([]);
  });

  it("has nothing to say about an empty day", () => {
    expect(pendingForReminder([], [work, home], DAY, settings())).toEqual([]);
  });
});

describe("reminderText", () => {
  it("says nothing when nothing is pending", () => {
    expect(reminderText([])).toBeNull();
  });

  it("lists up to four titles", () => {
    expect(reminderText(["A"])).toEqual({ title: "Pending tasks", body: "Pending: A" });
    expect(reminderText(["A", "B", "C", "D"])).toEqual({
      title: "Pending tasks",
      body: "Pending: A, B, C, D",
    });
  });

  it("sums up the rest as 'and N more'", () => {
    expect(reminderText(["A", "B", "C", "D", "E"])?.body).toBe("Pending: A, B, C, D and 1 more");
    expect(reminderText(["A", "B", "C", "D", "E", "F"])?.body).toBe("Pending: A, B, C, D and 2 more");
  });
});

describe("inQuietWindow", () => {
  const at = (hour: number, minute = 0) => new Date(2026, 0, 12, hour, minute);

  it("wraps the quiet window past midnight, ends included on neither side", () => {
    expect(inQuietWindow(at(23), settings())).toBe(true);
    expect(inQuietWindow(at(22), settings())).toBe(true); // quiet starts at 22:00 sharp
    expect(inQuietWindow(at(21, 59), settings())).toBe(false);
    expect(inQuietWindow(at(7, 59), settings())).toBe(true);
    expect(inQuietWindow(at(8), settings())).toBe(false); // and ends at 08:00 sharp
    expect(inQuietWindow(at(12), settings())).toBe(false);
  });
});

describe("nextReminderTimes", () => {
  const at = (day: number, hour: number, minute = 0) => new Date(2026, 0, day, hour, minute);

  it("fires every 8 hours from 08:00, skipping the quiet window", () => {
    expect(nextReminderTimes(at(12, 10), settings())).toEqual([at(12, 16), at(13, 8), at(13, 16)]);
  });

  it("keeps the 8 hour rhythm across the skipped overnight fire", () => {
    expect(nextReminderTimes(at(12, 7), settings(), 4)).toEqual([
      at(12, 8),
      at(12, 16),
      at(13, 8),
      at(13, 16),
    ]);
  });

  it("skips the overnight fires for a 4 hour interval", () => {
    expect(nextReminderTimes(at(12, 7), settings({ intervalHours: 4 }), 6)).toEqual([
      at(12, 8),
      at(12, 12),
      at(12, 16),
      at(12, 20),
      at(13, 8),
      at(13, 12),
    ]);
  });

  it("returns only times after now", () => {
    expect(nextReminderTimes(at(12, 15, 59), settings(), 1)).toEqual([at(12, 16)]);
    expect(nextReminderTimes(at(12, 16, 1), settings(), 1)).toEqual([at(13, 8)]);
  });

  it("still schedules the 08:00 fire from inside the quiet window", () => {
    expect(nextReminderTimes(at(12, 6), settings(), 1)).toEqual([at(12, 8)]);
  });

  it("starts the next day once the evening fires are gone", () => {
    expect(nextReminderTimes(at(12, 21), settings(), 3)).toEqual([
      at(13, 8),
      at(13, 16),
      at(14, 8),
    ]);
  });

  it("alternates 08:00 and 20:00 on a 12 hour interval", () => {
    expect(nextReminderTimes(at(12, 9), settings({ intervalHours: 12 }), 4)).toEqual([
      at(12, 20),
      at(13, 8),
      at(13, 20),
      at(14, 8),
    ]);
  });

  it("honours a daytime quiet window too", () => {
    const lunch = settings({ quietStart: "12:00", quietEnd: "13:00", intervalHours: 2 });
    expect(nextReminderTimes(at(12, 9), lunch, 3)).toEqual([at(12, 10), at(12, 14), at(12, 16)]);
  });

  it("falls back to 8 hours for an interval that is not allowed", () => {
    expect(nextReminderTimes(at(12, 10), settings({ intervalHours: 3 }))).toEqual(
      nextReminderTimes(at(12, 10), settings()),
    );
  });

  it("is pure: the same now and settings give the same times", () => {
    const now = at(12, 10);
    expect(nextReminderTimes(now, settings())).toEqual(nextReminderTimes(now, settings()));
  });
});

describe("nextReminderTimes across days", () => {
  it("keeps every fire time on the local 08:00 grid, DST or not", () => {
    const times = nextReminderTimes(new Date(2026, 2, 27, 23, 0), { ...DEFAULT_NOTIFY_SETTINGS, quietStart: "00:00", quietEnd: "00:00" }, 12);
    for (const at of times) expect([8, 16, 0]).toContain(at.getHours());
  });
});
