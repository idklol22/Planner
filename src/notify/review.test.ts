import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Category, Task } from "../domain/model";
import type { SharedTask, SharedViewData } from "../shared/model";
import { readFileSync } from "node:fs";

const plugin = vi.hoisted(() => ({
  display: "granted" as "granted" | "denied" | "prompt",
  log: [] as string[],
  fail: false,
}));
vi.mock("@capacitor/core", () => ({ Capacitor: { getPlatform: () => "android", isNativePlatform: () => true } }));
vi.mock("@capacitor/local-notifications", () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: plugin.display }),
    requestPermissions: async () => ({ display: plugin.display === "prompt" ? "granted" : plugin.display }),
    createChannel: async () => void plugin.log.push("channel"),
    cancel: async () => void plugin.log.push("cancel"),
    schedule: async () => {
      if (plugin.fail) throw new Error("plugin exploded");
      plugin.log.push("schedule");
    },
  },
}));

import { CapacitorNotifier, WebNotifier, PARTNER_ID } from "./notifier";
import { handlePartnerView, syncReminders } from "./controller";
import { PartnerQueue } from "./partner";
import { DEFAULT_NOTIFY_SETTINGS, type NotifySettings } from "./settings";
import { nextReminderTimes, reminderText } from "./reminders";
import type { Notifier, NotifierRequest } from "./notifier";

class Fake implements Notifier {
  scheduled: NotifierRequest[] = [];
  cancelled: number[] = [];
  async requestPermission() { return true; }
  async schedule(n: NotifierRequest) { this.scheduled.push(n); }
  async cancel(ids: readonly number[]) { this.cancelled.push(...ids); }
}
function memory(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
}
const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({ id, title: id, date: "2026-01-12", categoryId: null, parentId: null, order: 0, done: false, createdAt: "2026-01-01T00:00:00Z", ...extra }) as Task;
const cat = (id: string, order: number, extra: Partial<Category> = {}): Category => ({ id, name: id, color: "#000", order, archived: false, ...extra }) as Category;
const st = (id: string, done: boolean, extra: Partial<SharedTask> = {}): SharedTask => ({ id, title: id, date: "2026-01-12", order: 0, done, ...extra });
const view = (tasks: SharedTask[]): SharedViewData => ({ tasks, goals: [], categories: [], notes: [] });
const settings = (x: Partial<NotifySettings> = {}): NotifySettings => ({ ...DEFAULT_NOTIFY_SETTINGS, ...x });
const NOON = new Date(2026, 0, 12, 12, 0);
const min = (base: Date, m: number) => new Date(base.getTime() + m * 60_000);

beforeEach(() => {
  (globalThis as { localStorage?: Storage }).localStorage = memory();
  plugin.display = "granted";
  plugin.log = [];
  plugin.fail = false;
});
afterEach(() => vi.useRealTimers());

describe("permission denied", () => {
  it("the native notifier schedules nothing and never throws", async () => {
    plugin.display = "denied";
    const n = new CapacitorNotifier();
    await expect(n.schedule({ id: 1, title: "t", body: "b" })).resolves.toBeUndefined();
    expect(plugin.log).toEqual([]);
    expect(await n.requestPermission()).toBe(false);
  });
  it("asks the OS when the answer is still open", async () => {
    plugin.display = "prompt";
    expect(await new CapacitorNotifier().requestPermission()).toBe(true);
  });
  it("replaces by cancelling the id first, and makes the channel once", async () => {
    const n = new CapacitorNotifier();
    await n.schedule({ id: 2001, title: "t", body: "b" });
    await n.schedule({ id: 2001, title: "t", body: "b2" });
    expect(plugin.log).toEqual(["channel", "cancel", "schedule", "cancel", "schedule"]);
  });
  it("a throwing plugin is swallowed", async () => {
    plugin.fail = true;
    await expect(new CapacitorNotifier().schedule({ id: 1, title: "t", body: "b" })).resolves.toBeUndefined();
  });
});

describe("web build without native plugins or the Notification API", () => {
  it("is a quiet no-op", async () => {
    const n = new WebNotifier();
    expect(await n.requestPermission()).toBe(false);
    await expect(n.schedule({ id: 1, title: "t", body: "b" })).resolves.toBeUndefined();
    await expect(n.cancel([1, 2])).resolves.toBeUndefined();
  });
});

describe("midnight rollover", () => {
  it("a new day's first partner view is a baseline, not a flood", async () => {
    const n = new Fake();
    const q = new PartnerQueue("her", memory() as never);
    await handlePartnerView(n, "her", view([st("a", false)]), settings(), new Date(2026, 0, 12, 23, 59), q);
    const tomorrow = (id: string, done: boolean) => st(id, done, { date: "2026-01-13" });
    await handlePartnerView(n, "her", view([tomorrow("x", true), tomorrow("y", true)]), settings(), new Date(2026, 0, 13, 0, 1), q);
    expect(n.scheduled).toEqual([]);
    await handlePartnerView(n, "her", view([tomorrow("x", true), tomorrow("y", true), tomorrow("z", true)]), settings(), new Date(2026, 0, 13, 0, 2), q);
    expect(n.scheduled.map((s) => s.body)).toEqual(["SJ did: z"]);
  });
  it("reminders after midnight name the new day's tasks", async () => {
    const n = new Fake();
    const tasks = [task("old", { date: "2026-01-12" }), task("new", { date: "2026-01-13" })];
    await syncReminders(n, tasks, [], settings({ quietStart: "00:00", quietEnd: "00:00" }), new Date(2026, 0, 13, 0, 5));
    expect(n.scheduled[0].body).toBe("Pending: new");
  });
});

describe("DST", () => {
  it("keeps the 08:00 grid through a spring-forward day", () => {
    const prev = process.env.TZ;
    process.env.TZ = "America/New_York";
    try {
      const times = nextReminderTimes(new Date(2026, 2, 7, 9, 0), settings({ quietStart: "00:00", quietEnd: "00:00", intervalHours: 8 }), 6);
      expect(times.map((t) => t.getHours())).toEqual([16, 0, 8, 16, 0, 8]);
    } finally {
      if (prev === undefined) delete process.env.TZ;
      else process.env.TZ = prev;
    }
  });
});

describe("undo then redo, deleted lists, killed app", () => {
  it("undo then redo is announced once across views", async () => {
    const n = new Fake();
    const q = new PartnerQueue("her", memory() as never);
    const seq = [false, true, false, true];
    for (let i = 0; i < seq.length; i++) await handlePartnerView(n, "her", view([st("a", seq[i])]), settings(), min(NOON, i * 150), q);
    expect(n.scheduled.filter((s) => !s.at)).toHaveLength(1);
  });
  it("a selected list that was deleted yields no reminder and cancels the slot", async () => {
    const n = new Fake();
    await syncReminders(n, [task("t", { categoryId: "gone" })], [cat("work", 0)], settings({ categoryIds: ["gone"] }), NOON);
    expect(n.scheduled).toEqual([]);
    expect(n.cancelled).toEqual([1001, 1002, 1003]);
  });
  it("an archived selected list is treated the same way", async () => {
    const n = new Fake();
    await syncReminders(n, [task("t", { categoryId: "w" })], [cat("w", 0, { archived: true })], settings({ categoryIds: ["w"] }), NOON);
    expect(n.scheduled).toEqual([]);
  });
  it("a deferred notice survives the app being killed and is rescheduled or flushed on relaunch", async () => {
    const store = memory();
    const n1 = new Fake();
    const q1 = new PartnerQueue("her", store as never);
    await handlePartnerView(n1, "her", view([st("a", false), st("b", false)]), settings(), NOON, q1);
    await handlePartnerView(n1, "her", view([st("a", true), st("b", false)]), settings(), min(NOON, 1), q1);
    await handlePartnerView(n1, "her", view([st("a", true), st("b", true)]), settings(), min(NOON, 2), q1);
    expect(n1.scheduled[1].at).toBeDefined();
    // killed. Relaunch 30 min later: same storage, queue still holds "b" and the deferred time is unchanged.
    const n2 = new Fake();
    const q2 = new PartnerQueue("her", store as never);
    await handlePartnerView(n2, "her", view([st("a", true), st("b", true)]), settings(), min(NOON, 30), q2);
    expect(n2.scheduled).toHaveLength(1);
    expect(n2.scheduled[0]).toMatchObject({ id: PARTNER_ID, body: "SJ did: b" });
    expect(n2.scheduled[0].at?.getTime()).toBe(n1.scheduled[1].at?.getTime());
    // relaunch after the 2 h mark: shown at once, then silent
    const n3 = new Fake();
    await handlePartnerView(n3, "her", view([st("a", true), st("b", true)]), settings(), min(NOON, 200), new PartnerQueue("her", store as never));
    expect(n3.scheduled).toHaveLength(1);
    expect(n3.scheduled[0].at).toBeUndefined();
    await handlePartnerView(n3, "her", view([st("a", true), st("b", true)]), settings(), min(NOON, 201), new PartnerQueue("her", store as never));
    expect(n3.scheduled).toHaveLength(1);
  });
  it("two devices of the same profile keep separate queues (documented gap: each notifies once)", async () => {
    const a = new Fake();
    const b = new Fake();
    const base = view([st("x", false)]);
    const done = view([st("x", true)]);
    const qa = new PartnerQueue("her", memory() as never);
    const qb = new PartnerQueue("her", memory() as never);
    await handlePartnerView(a, "her", base, settings(), NOON, qa);
    await handlePartnerView(a, "her", done, settings(), min(NOON, 1), qa);
    (globalThis as { localStorage?: Storage }).localStorage = memory(); // device b has its own storage
    await handlePartnerView(b, "her", base, settings(), NOON, qb);
    await handlePartnerView(b, "her", done, settings(), min(NOON, 1), qb);
    expect(a.scheduled).toHaveLength(1);
    expect(b.scheduled).toHaveLength(1);
  });
});

describe("labels: never me / her / self / other in visible text", () => {
  const words = /\b(me|her|self|other)\b/i;
  it("reminder and partner messages", async () => {
    expect(JSON.stringify(reminderText(["a", "b", "c", "d", "e"]))).not.toMatch(words);
    for (const self of ["me", "her"] as const) {
      const n = new Fake();
      const q = new PartnerQueue(self, memory() as never);
      await handlePartnerView(n, self, view([st("a", false)]), settings(), NOON, q);
      await handlePartnerView(n, self, view([st("a", true)]), settings(), min(NOON, 1), q);
      expect(JSON.stringify(n.scheduled)).not.toMatch(words);
      expect(n.scheduled[0].title).toBe(self === "me" ? "SA did a task" : "SJ did a task");
    }
  });
  it("the Settings card builds its text from profileLabel()", () => {
    const src = readFileSync(new URL("../components/NotificationSettings.tsx", import.meta.url), "utf8");
    expect(src).toContain("profileLabel(otherProfile(self))");
    expect(src).not.toMatch(/>\s*(me|her)\s*</i);
  });
});

describe("widgets are never throttled", () => {
  it("the shared feed pushes each partner refresh before publishing it, with no debounce", () => {
    const src = readFileSync(new URL("../state/widgets.tsx", import.meta.url), "utf8");
    const feed = src.slice(src.indexOf("function useSharedWidgetFeed"), src.indexOf("/** Apply checkbox taps"));
    expect(feed).toContain("pushWidgetSnapshot(sharedWidgetSnapshot(");
    expect(feed).toContain("publishPartnerView(view)");
    expect(feed).not.toMatch(/createCoalescer|debounce|setTimeout/i);
  });
});
