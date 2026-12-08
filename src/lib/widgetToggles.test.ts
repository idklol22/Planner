import { afterEach, describe, expect, it, vi } from "vitest";
import { createCoalescer, drainToggles, planToggles } from "./widgetToggles";

const t = (taskId: string, done: boolean, timestamp: number) => ({ taskId, done, timestamp });
const tasks = [
  { id: "a", done: false },
  { id: "b", done: true },
];

describe("planToggles", () => {
  it("keeps the last write per task and orders oldest first", () => {
    expect(planToggles([t("b", false, 5), t("a", true, 9), t("a", false, 10), t("a", true, 11)], tasks)).toEqual([
      "b",
      "a",
    ]);
  });
  it("ignores unknown ids and writes that match the current state", () => {
    expect(planToggles([t("zzz", true, 1), t("a", false, 2)], tasks)).toEqual([]);
  });
});

describe("drainToggles", () => {
  it("clears the queue only after applying", async () => {
    const queue = [t("a", true, 1), t("ghost", true, 2)];
    const clear = vi.fn(async () => {});
    const toggle = vi.fn();
    const n = await drainToggles({ pendingToggles: async () => ({ toggles: queue }), clearToggles: clear }, tasks, toggle);
    expect(n).toBe(1);
    expect(toggle).toHaveBeenCalledWith("a");
    expect(clear).toHaveBeenCalledWith({ toggles: queue });
  });
  it("does not clear when applying throws", async () => {
    const clear = vi.fn(async () => {});
    await expect(
      drainToggles({ pendingToggles: async () => ({ toggles: [t("a", true, 1)] }), clearToggles: clear }, tasks, () => {
        throw new Error("boom");
      }),
    ).rejects.toThrow();
    expect(clear).not.toHaveBeenCalled();
  });
  it("does nothing on an empty queue", async () => {
    const clear = vi.fn(async () => {});
    expect(await drainToggles({ pendingToggles: async () => ({ toggles: [] }), clearToggles: clear }, tasks, vi.fn())).toBe(0);
    expect(clear).not.toHaveBeenCalled();
  });
});

describe("createCoalescer", () => {
  afterEach(() => vi.useRealTimers());
  it("pushes within 300ms of a local mutation (no sync) and coalesces bursts", () => {
    vi.useFakeTimers();
    const push = vi.fn();
    const c = createCoalescer(push, 120);
    c.schedule();
    c.schedule();
    c.schedule();
    vi.advanceTimersByTime(119);
    expect(push).not.toHaveBeenCalled();
    vi.advanceTimersByTime(181);
    expect(push).toHaveBeenCalledTimes(1);
  });
});
