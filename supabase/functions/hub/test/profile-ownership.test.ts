import { beforeAll, describe, expect, it } from "vitest";
import { call, newContext, seedDevice, sha256Hex, type TestContext } from "./helpers";

const DATE = "2026-11-30";
const T1 = "2026-11-30T01:00:00.000Z";
const T2 = "2026-11-30T02:00:00.000Z";
const T3 = "2026-11-30T03:00:00.000Z";

function task(id: string, updatedAt = T1, extra: Record<string, unknown> = {}) {
  return {
    id,
    title: `task ${id}`,
    date: DATE,
    categoryId: null,
    parentId: null,
    seriesId: null,
    order: 0,
    done: false,
    completedAt: null,
    time: null,
    durationMin: null,
    rrule: null,
    deadline: false,
    kind: "general",
    note: null,
    createdAt: T1,
    updatedAt,
    deletedAt: null,
    archivedAt: null,
    ...extra,
  };
}

function category(id: string, updatedAt = T1, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: `category ${id}`,
    color: "#ffffff",
    icon: null,
    order: 0,
    linkedSubjectId: null,
    archived: false,
    shared: true,
    createdAt: T1,
    updatedAt,
    deletedAt: null,
    ...extra,
  };
}

function goal(id: string, updatedAt = T1, extra: Record<string, unknown> = {}) {
  return {
    id,
    period: "day",
    metric: "tasks",
    target: 1,
    scopeCategoryId: null,
    updatedAt,
    deletedAt: null,
    ...extra,
  };
}

function meal(id: string, updatedAt = T1) {
  return { id, date: DATE, slot: "", label: "", kcal: 100, createdAt: T1, updatedAt, deletedAt: null };
}

async function push(ctx: TestContext, token: string, table: string, row: Record<string, unknown>) {
  return call(ctx, "/ops", { method: "POST", token, body: { ops: [{ table, row }] } });
}

describe("/ops never rewrites another profile's rows", () => {
  const ctx = newContext();
  const ME = "owner-me";
  const HER = "owner-her";

  beforeAll(async () => {
    await seedDevice(ctx, ME, { profile: "me" });
    await seedDevice(ctx, HER, { profile: "her" });
  });

  it("rejects a cross-profile task update with 403 and leaves the original untouched", async () => {
    expect((await push(ctx, ME, "task", task("guarded-task", T1))).status).toBe(200);
    const hijack = await push(ctx, HER, "task", task("guarded-task", T3, {
      title: "hijacked", profile: "her",
    }));
    expect(hijack.status).toBe(403);
    expect(ctx.store.getRow("task", "guarded-task")).toMatchObject({
      profile: "me", title: "task guarded-task", updatedAt: T1,
    });
    expect(ctx.store.getChangeLog("task", "guarded-task")).toHaveLength(1);
  });

  it("rejects cross-profile goal and category updates too", async () => {
    expect((await push(ctx, ME, "goal", goal("guarded-goal", T1))).status).toBe(200);
    expect((await push(ctx, ME, "category", category("guarded-category", T1))).status).toBe(200);
    expect((await push(ctx, HER, "goal", goal("guarded-goal", T3, { profile: "her" }))).status).toBe(403);
    expect((await push(ctx, HER, "category", category("guarded-category", T3, {
      name: "hijacked", profile: "her",
    }))).status).toBe(403);
    expect(ctx.store.getRow("goal", "guarded-goal")).toMatchObject({ profile: "me", updatedAt: T1 });
    expect(ctx.store.getRow("category", "guarded-category")).toMatchObject({
      profile: "me", name: "category guarded-category", updatedAt: T1,
    });
  });

  it("still accepts same-profile updates and rows without an owner column", async () => {
    expect((await push(ctx, ME, "task", task("guarded-task", T2, { title: "updated" }))).status).toBe(200);
    expect(ctx.store.getRow("task", "guarded-task")).toMatchObject({ profile: "me", title: "updated" });
    expect((await push(ctx, HER, "meal", meal("guarded-meal", T1))).status).toBe(200);
    expect(ctx.store.getRow("meal", "guarded-meal")?.profile).toBeUndefined();
  });
});

describe("widget reads and actions are scoped to the device profile", () => {
  const ctx = newContext();
  const ME = "widget-owner-me";
  const HER = "widget-owner-her";

  beforeAll(async () => {
    await seedDevice(ctx, ME, { profile: "me" });
    await seedDevice(ctx, HER, { profile: "her" });
    await push(ctx, ME, "task", task("me-widget-task"));
    await push(ctx, HER, "task", task("her-widget-task"));
  });

  it("refuses to complete another profile's task and reports it as missing", async () => {
    const attack = await call(ctx, "/widget/action", {
      method: "POST",
      token: HER,
      body: { type: "task.set_done", taskId: "me-widget-task", done: true, at: T3 },
    });
    expect(attack.status).toBe(404);
    expect(ctx.store.getRow("task", "me-widget-task")).toMatchObject({ done: false, profile: "me" });

    const own = await call(ctx, "/widget/action", {
      method: "POST",
      token: ME,
      body: { type: "task.set_done", taskId: "me-widget-task", done: true, at: T3 },
    });
    expect(own.status).toBe(200);
    expect(ctx.store.getRow("task", "me-widget-task")).toMatchObject({ done: true, profile: "me" });
  });

  it("only lists the requesting profile's tasks in /widget", async () => {
    interface WidgetView { tasks: Array<{ id: string }> }
    const her = (await (await call(ctx, `/widget?date=${DATE}`, { token: HER })).json()) as WidgetView;
    const me = (await (await call(ctx, `/widget?date=${DATE}`, { token: ME })).json()) as WidgetView;
    expect(her.tasks.map((entry) => entry.id)).toEqual(["her-widget-task"]);
    expect(me.tasks.map((entry) => entry.id)).toEqual(["me-widget-task"]);
  });

  it("stamps a widget token with its owner and does not revoke the other profile's widget", async () => {
    const meFirstResponse = await call(ctx, "/widget/token", { method: "POST", token: ME });
    const meWidget = ((await meFirstResponse.json()) as { token: string }).token;
    const herResponse = await call(ctx, "/widget/token", { method: "POST", token: HER });
    const herWidget = ((await herResponse.json()) as { token: string }).token;
    const herHash = await sha256Hex(herWidget);
    expect(ctx.store.listDevices().find((d) => d.tokenHash === herHash)?.profile).toBe("her");

    const meSecondResponse = await call(ctx, "/widget/token", { method: "POST", token: ME });
    const meWidget2 = ((await meSecondResponse.json()) as { token: string }).token;
    const meHash2 = await sha256Hex(meWidget2);
    expect(ctx.store.listDevices().find((d) => d.tokenHash === meHash2)?.profile).toBe("me");
    // A new me widget revokes me's earlier widget but leaves her's untouched.
    expect((await call(ctx, `/widget?date=${DATE}`, { token: meWidget })).status).toBe(401);
    expect((await call(ctx, `/widget?date=${DATE}`, { token: meWidget2 })).status).toBe(200);
    expect((await call(ctx, `/widget?date=${DATE}`, { token: herWidget })).status).toBe(200);
  });
});

describe("/sync is profile-scoped", () => {
  const ctx = newContext();
  const ME = "sync-owner-me";
  const HER = "sync-owner-her";

  beforeAll(async () => {
    await seedDevice(ctx, ME, { profile: "me" });
    await seedDevice(ctx, HER, { profile: "her" });
    // A private category and its task belong to me; her must never receive them.
    await push(ctx, ME, "category", category("me-private", T1, { shared: false }));
    await push(ctx, ME, "task", task("me-private-task", T1, { categoryId: "me-private" }));
    await push(ctx, ME, "task", task("me-loose-task", T1));
    await push(ctx, ME, "goal", goal("me-goal", T1));
    await push(ctx, ME, "meal", meal("me-meal", T1));
    await push(ctx, HER, "task", task("her-task", T2));
    await push(ctx, HER, "category", category("her-category", T2));
    await push(ctx, HER, "goal", goal("her-goal", T2));
  });

  it("never streams the other profile's owned rows, including private-category tasks", async () => {
    const response = await call(ctx, "/sync?since=0", { token: HER });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      changes: Array<{ table: string; row: { id: string; title?: string; profile?: string } }>;
      cursor: number;
    };
    const ids = body.changes.map((change) => change.row.id);
    expect(ids).not.toContain("me-private-task");
    expect(ids).not.toContain("me-loose-task");
    expect(ids).not.toContain("me-private");
    expect(ids).not.toContain("me-goal");
    expect(ids).toEqual(expect.arrayContaining(["her-task", "her-category", "her-goal"]));
    // Tables without an owner column are still shared verbatim.
    expect(ids).toContain("me-meal");
    expect(body.changes.filter((c) => c.table === "task").every((c) => c.row.profile === "her")).toBe(true);
  });

  it("advances the cursor over skipped rows so no change is replayed", async () => {
    const first = (await (await call(ctx, "/sync?since=0", { token: HER })).json()) as { cursor: number };
    expect(first.cursor).toBeGreaterThan(0);
    const next = (await (await call(ctx, `/sync?since=${first.cursor}`, { token: HER })).json()) as {
      changes: unknown[];
      cursor: number;
    };
    expect(next.changes).toEqual([]);
    expect(next.cursor).toBe(first.cursor);
  });
});
