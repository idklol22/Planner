import { describe, expect, it } from "vitest";
import type { SharedProfile, SharedTask, SharedViewData } from "../shared/model";
import type { ISODate } from "../domain/dates";
import { PARTNER_QUEUE_KEY, PartnerQueue, newlyDone, type PartnerStorage } from "./partner";

const TODAY: ISODate = "2026-01-12";
const YESTERDAY = "2026-01-11";

function sharedTask(id: string, extra: Partial<SharedTask> = {}): SharedTask {
  return { id, title: id, date: TODAY, order: 0, done: false, ...extra };
}

function view(tasks: SharedTask[]): SharedViewData {
  return { tasks, goals: [], categories: [], notes: [] };
}

function memoryStorage(initial: Record<string, string> = {}): PartnerStorage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
  };
}

const T0 = new Date(2026, 0, 12, 9, 0);
const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);
const T2H = new Date(T0.getTime() + 2 * 60 * 60_000);

describe("newlyDone", () => {
  it("returns the other profile's tasks that became done, in day order", () => {
    const prev = view([sharedTask("b", { order: 1 }), sharedTask("a", { order: 0 })]);
    const next = view([
      sharedTask("b", { order: 1, done: true }),
      sharedTask("a", { order: 0, done: true }),
    ]);
    expect(newlyDone(prev, next, TODAY).map((t) => t.id)).toEqual(["a", "b"]);
  });

  it("ignores rows that were already done before", () => {
    const prev = view([sharedTask("a", { done: true })]);
    const next = view([sharedTask("a", { done: true })]);
    expect(newlyDone(prev, next, TODAY)).toEqual([]);
  });

  it("ignores deleted or archived rows even when they are done", () => {
    const next = view([
      sharedTask("gone", { done: true, deletedAt: "2026-01-12T10:00:00.000Z" }),
      sharedTask("shelved", { done: true, archivedAt: "2026-01-12T10:00:00.000Z" }),
    ]);
    expect(newlyDone(view([]), next, TODAY)).toEqual([]);
  });

  it("ignores completions on other dates than today", () => {
    const next = view([
      sharedTask("yesterday", { done: true, date: YESTERDAY }),
      sharedTask("tomorrow", { done: true, date: "2026-01-13" }),
    ]);
    expect(newlyDone(view([]), next, TODAY)).toEqual([]);
  });

  it("ignores subtasks, which nobody sees in the partner view", () => {
    const next = view([sharedTask("sub", { done: true, parentId: "parent" })]);
    expect(newlyDone(view([]), next, TODAY)).toEqual([]);
  });

  it("still counts a task created and completed between two pulls", () => {
    const next = view([sharedTask("fresh", { done: true })]);
    expect(newlyDone(view([]), next, TODAY).map((t) => t.id)).toEqual(["fresh"]);
  });
});

describe("PartnerQueue", () => {
  it("shows the first completion immediately when nothing was shown within 2 hours", () => {
    const queue = new PartnerQueue("me", memoryStorage());
    queue.add([{ id: "a", title: "A" }], T0);
    expect(queue.due(T0)).toEqual({ title: "SA did a task", body: "SA did: A" });
    expect(queue.due(T0)).toBeNull(); // the notice cleared the queue
  });

  it("names the other profile, never me or her", () => {
    const cases: ReadonlyArray<readonly [SharedProfile, string]> = [
      ["me", "SA"],
      ["her", "SJ"],
    ];
    for (const [profile, label] of cases) {
      const queue = new PartnerQueue(profile, memoryStorage());
      queue.add([{ id: "a", title: "A" }], T0);
      const message = queue.due(T0)!;
      expect(message.title).toBe(`${label} did a task`);
      expect(message.body).toBe(`${label} did: A`);
      expect(`${message.title} ${message.body}`).not.toMatch(/\b(me|her)\b/i);
    }
  });

  it("batches three completions in ten minutes into one immediate and one deferred notice", () => {
    const queue = new PartnerQueue("me", memoryStorage());
    queue.add([{ id: "a", title: "A" }], T0);
    expect(queue.due(T0)?.body).toBe("SA did: A"); // first completion: right away

    queue.add([{ id: "b", title: "B" }], minutes(5));
    expect(queue.due(minutes(5))).toBeNull(); // throttled…
    queue.add([{ id: "c", title: "C" }], minutes(10));
    expect(queue.due(minutes(10))).toBeNull(); // …and batched

    expect(queue.nextDueAt(minutes(10))).toEqual(T2H); // scheduled at lastShownAt + 2h
    expect(queue.due(T2H)?.body).toBe("SA did: B, C");
    expect(queue.due(T2H)).toBeNull();
  });

  it("shows immediately again once 2 hours have passed since the last notice", () => {
    const queue = new PartnerQueue("me", memoryStorage());
    queue.add([{ id: "a", title: "A" }], T0);
    queue.due(T0);
    const threeHoursLater = new Date(T0.getTime() + 3 * 60 * 60_000);
    queue.add([{ id: "b", title: "B" }], threeHoursLater);
    expect(queue.due(threeHoursLater)?.body).toBe("SA did: B");
  });

  it("treats exactly 2 hours since the last notice as due", () => {
    const queue = new PartnerQueue("me", memoryStorage());
    queue.add([{ id: "a", title: "A" }], T0);
    queue.due(T0);
    queue.add([{ id: "b", title: "B" }], minutes(5));
    expect(queue.due(new Date(T2H.getTime() - 1))).toBeNull();
    expect(queue.due(T2H)?.body).toBe("SA did: B");
  });

  it("batches four throttled completions into 'A, B and 2 more'", () => {
    const queue = new PartnerQueue("her", memoryStorage());
    queue.add([{ id: "warmup", title: "Warmup" }], T0);
    queue.due(T0); // sets lastShownAt, so the next notice is throttled
    queue.add(
      [
        { id: "a", title: "A" },
        { id: "b", title: "B" },
        { id: "c", title: "C" },
        { id: "d", title: "D" },
      ],
      minutes(10),
    );
    expect(queue.due(T2H)).toEqual({ title: "SJ did a task", body: "SJ did: A, B and 2 more" });
  });

  it("never queues the same task id twice", () => {
    const queue = new PartnerQueue("me", memoryStorage());
    expect(queue.add([{ id: "a", title: "A" }], T0)).toBe(1);
    expect(queue.add([{ id: "a", title: "A" }], minutes(5))).toBe(0);
    queue.due(minutes(5));
    expect(queue.due(minutes(6))).toBeNull(); // one item, one notice
  });

  it("counts an undo followed by a redo only once", () => {
    const queue = new PartnerQueue("me", memoryStorage());
    // SA completes A.
    const before = view([sharedTask("a")]);
    const completed = view([sharedTask("a", { done: true })]);
    queue.add(newlyDone(before, completed, TODAY), T0);
    expect(queue.due(T0)?.body).toBe("SA did: a");

    // She undoes it, then does it again: the diff sees a completion again…
    const undone = view([sharedTask("a")]);
    const redone = view([sharedTask("a", { done: true })]);
    expect(newlyDone(undone, redone, TODAY).map((t) => t.id)).toEqual(["a"]);
    // …but the queue remembers the task id: no second notice.
    expect(queue.add(newlyDone(undone, redone, TODAY), minutes(30))).toBe(0);
    expect(queue.due(T2H)).toBeNull();
  });

  it("persists the throttle, the queue and the dedupe across restarts", () => {
    const storage = memoryStorage();
    const first = new PartnerQueue("me", storage);
    first.add([{ id: "a", title: "A" }], T0);
    first.due(T0);

    const second = new PartnerQueue("me", storage);
    expect(second.add([{ id: "a", title: "A" }], minutes(5))).toBe(0); // dedupe survives
    second.add([{ id: "b", title: "B" }], minutes(5));
    expect(second.due(minutes(5))).toBeNull(); // throttle survives
    expect(second.nextDueAt(minutes(5))).toEqual(T2H);
    expect(second.due(T2H)?.body).toBe("SA did: B");
  });

  it("starts fresh when the stored queue is corrupt", () => {
    const storage = memoryStorage({ [PARTNER_QUEUE_KEY]: "{not json" });
    const queue = new PartnerQueue("me", storage);
    queue.add([{ id: "a", title: "A" }], T0);
    expect(queue.due(T0)?.body).toBe("SA did: A");
  });

  it("drops damaged entries and keeps the good ones", () => {
    const storage = memoryStorage({
      [PARTNER_QUEUE_KEY]: JSON.stringify({
        items: [
          { id: 5, title: "broken" },
          { id: "ok", title: "OK", addedAt: "2026-01-12T09:00:00.000Z" },
        ],
        lastShownAt: "not a timestamp",
        notified: ["seen", 7],
      }),
    });
    const queue = new PartnerQueue("me", storage);
    expect(queue.due(T0)?.body).toBe("SA did: OK"); // lastShownAt fell back to null
    expect(queue.add([{ id: "ok", title: "OK" }], minutes(1))).toBe(0);
    expect(queue.add([{ id: "seen", title: "Seen" }], minutes(1))).toBe(0);
  });

  it("has nothing due and nothing to schedule when the queue is empty", () => {
    const queue = new PartnerQueue("me", memoryStorage());
    expect(queue.due(T0)).toBeNull();
    expect(queue.nextDueAt(T0)).toBeNull();
  });

  it("schedules a never-shown queue for right now", () => {
    const queue = new PartnerQueue("me", memoryStorage());
    queue.add([{ id: "a", title: "A" }], T0);
    expect(queue.nextDueAt(T0)).toEqual(T0);
  });

  it("clamps a passed throttle to now", () => {
    const queue = new PartnerQueue("me", memoryStorage());
    queue.add([{ id: "a", title: "A" }], T0);
    queue.due(T0);
    queue.add([{ id: "b", title: "B" }], minutes(5));
    expect(queue.nextDueAt(T2H)).toEqual(T2H);
  });
});

describe("PartnerQueue clock changes", () => {
  it("does not stay muted when the device clock went backwards", () => {
    const q = new PartnerQueue("her", memoryStorage());
    q.add([{ id: "a", title: "A" }], T0);
    expect(q.due(T0)).not.toBeNull();
    q.add([{ id: "b", title: "B" }], T0);
    const back = new Date(T0.getTime() - 5 * 3_600_000);
    expect(q.due(back)).not.toBeNull();
  });
});
