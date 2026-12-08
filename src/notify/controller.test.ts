import { beforeEach, describe, expect, it } from "vitest";
import type { Category, Task } from "../domain/model";
import type { SharedTask, SharedViewData } from "../shared/model";
import { handlePartnerView, sendTestNotification, syncReminders } from "./controller";
import { PARTNER_ID, REMINDER_IDS, setNotifierForTests, getNotifier, type Notifier, type NotifierRequest } from "./notifier";
import { PartnerQueue, type PartnerStorage } from "./partner";
import { DEFAULT_NOTIFY_SETTINGS, type NotifySettings } from "./settings";

class FakeNotifier implements Notifier {
  scheduled: NotifierRequest[] = [];
  cancelled: number[] = [];
  granted = true;
  async requestPermission() {
    return this.granted;
  }
  async schedule(n: NotifierRequest) {
    if (this.granted) this.scheduled.push(n);
  }
  async cancel(ids: readonly number[]) {
    this.cancelled.push(...ids);
  }
}

function memory(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  } as Storage;
}

const task = (id: string, extra: Partial<Task> = {}): Task =>
  ({ id, title: id, date: "2026-01-12", categoryId: null, parentId: null, order: 0, done: false, createdAt: "2026-01-01T00:00:00Z", ...extra }) as Task;
const cat = (id: string, order: number): Category =>
  ({ id, name: id, color: "#000", order, archived: false }) as Category;
const sshared = (id: string, done: boolean, extra: Partial<SharedTask> = {}): SharedTask => ({ id, title: id, date: "2026-01-12", order: 0, done, ...extra });
const view = (tasks: SharedTask[]): SharedViewData => ({ tasks, goals: [], categories: [], notes: [] });
const settings = (x: Partial<NotifySettings> = {}): NotifySettings => ({ ...DEFAULT_NOTIFY_SETTINGS, ...x });

const NOW = new Date(2026, 0, 12, 9, 0);

beforeEach(() => {
  (globalThis as { localStorage?: Storage }).localStorage = memory();
});

describe("syncReminders", () => {
  it("schedules the next three fire times under ids 1001-1003 with the pending body", async () => {
    const n = new FakeNotifier();
    await syncReminders(n, [task("A"), task("B"), task("done", { done: true })], [], settings(), NOW);
    expect(n.scheduled.map((s) => s.id)).toEqual([1001]); // 00:00 is quiet, 08:00 tomorrow has no tasks
    expect(n.scheduled[0].body).toBe("Pending: A, B");
    expect(n.scheduled[0].at?.getHours()).toBe(16);
    expect(n.cancelled).toEqual([1002, 1003]);
  });

  it("names tomorrow's tasks on tomorrow's slot", async () => {
    const n = new FakeNotifier();
    await syncReminders(n, [task("today"), task("tmrw", { date: "2026-01-13" })], [], settings({ quietStart: "00:00", quietEnd: "00:00" }), NOW);
    const bodies = n.scheduled.map((s) => s.body);
    expect(bodies[0]).toBe("Pending: today");
    expect(bodies[bodies.length - 1]).toBe("Pending: tmrw");
  });

  it("cancels all three when reminders are off", async () => {
    const n = new FakeNotifier();
    await syncReminders(n, [task("A")], [], settings({ reminders: false }), NOW);
    expect(n.scheduled).toEqual([]);
    expect(n.cancelled).toEqual([...REMINDER_IDS]);
  });

  it("only lists the picked lists", async () => {
    const n = new FakeNotifier();
    const tasks = [task("w", { categoryId: "work" }), task("h", { categoryId: "home" })];
    await syncReminders(n, tasks, [cat("work", 0), cat("home", 1)], settings({ categoryIds: ["home"] }), NOW);
    expect(n.scheduled[0].body).toBe("Pending: h");
  });

  it("survives a denied permission without throwing", async () => {
    const n = new FakeNotifier();
    n.granted = false;
    await expect(syncReminders(n, [task("A")], [], settings(), NOW)).resolves.toBeUndefined();
  });
});

describe("handlePartnerView", () => {
  const T = (m: number) => new Date(NOW.getTime() + m * 60_000);

  it("uses the first view as a baseline and announces nothing", async () => {
    const n = new FakeNotifier();
    await handlePartnerView(n, "her", view([sshared("a", true)]), settings(), NOW);
    expect(n.scheduled).toEqual([]);
  });

  it("shows the first completion now, then defers the batch to +2h under id 2001", async () => {
    const n = new FakeNotifier();
    const store = memory();
    const q = new PartnerQueue("her", store as PartnerStorage);
    await handlePartnerView(n, "her", view([sshared("a", false), sshared("b", false), sshared("c", false), sshared("d", false)]), settings(), NOW, q);
    await handlePartnerView(n, "her", view([sshared("a", true), sshared("b", false), sshared("c", false), sshared("d", false)]), settings(), T(1), q);
    expect(n.scheduled).toHaveLength(1);
    expect(n.scheduled[0]).toMatchObject({ id: PARTNER_ID, body: "SJ did: a" });
    expect(n.scheduled[0].at).toBeUndefined();
    await handlePartnerView(n, "her", view([sshared("a", true), sshared("b", true), sshared("c", true), sshared("d", true)]), settings(), T(5), q);
    const deferred = n.scheduled[1];
    expect(deferred.id).toBe(PARTNER_ID);
    expect(deferred.body).toBe("SJ did: b, c and 1 more");
    expect(deferred.at?.getTime()).toBe(T(1).getTime() + 2 * 3_600_000);
    // a repeat pull of the same data changes nothing visible
    await handlePartnerView(n, "her", view([sshared("a", true), sshared("b", true), sshared("c", true), sshared("d", true)]), settings(), T(6), q);
    expect(n.scheduled.filter((s) => !s.at)).toHaveLength(1);
  });

  it("is silent when partner notices are off", async () => {
    const n = new FakeNotifier();
    await handlePartnerView(n, "her", view([sshared("a", false)]), settings({ partner: false }), NOW);
    await handlePartnerView(n, "her", view([sshared("a", true)]), settings({ partner: false }), T(1));
    expect(n.scheduled).toEqual([]);
  });
});

describe("sendTestNotification and the notifier seam", () => {
  it("sends one test notice when permitted and reports a refusal otherwise", async () => {
    const n = new FakeNotifier();
    expect(await sendTestNotification(n, "me")).toBe(true);
    expect(n.scheduled[0].body).toContain("SA did");
    n.granted = false;
    expect(await sendTestNotification(n, "me")).toBe(false);
  });

  it("setNotifierForTests swaps the notifier", () => {
    const n = new FakeNotifier();
    setNotifierForTests(n);
    expect(getNotifier()).toBe(n);
    setNotifierForTests(null);
    expect(getNotifier()).not.toBe(n);
  });
});
