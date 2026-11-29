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

describe("widget preferences and categories are profile-scoped", () => {
  const ctx = newContext();
  const ME = "scope-me";
  const HER = "scope-her";
  interface WidgetView {
    theme: Record<string, unknown> | null;
    calories: { goal: number | null };
    categories: Array<{ id: string }>;
  }
  const theme = (bg: string) => ({
    bg,
    surface: "#111111",
    text: "#ffffff",
    muted: "#aaaaaa",
    faint: "#666666",
    accent: "#00ff00",
    accentContrast: "#000000",
    dark: true,
  });
  const prefs = (goal: number, bg: string) => ({
    calorieGoal: goal,
    theme: theme(bg),
    goals: [{ id: "g1", categoryId: "me-shared", title: "Goal", done: false, order: 0 }],
  });

  beforeAll(async () => {
    await seedDevice(ctx, ME, { profile: "me" });
    await seedDevice(ctx, HER, { profile: "her" });
    expect((await call(ctx, "/widget/profile", {
      method: "PUT", token: ME, body: prefs(1500, "#111111"),
    })).status).toBe(200);
    expect((await call(ctx, "/widget/profile", {
      method: "PUT", token: HER, body: prefs(2500, "#222222"),
    })).status).toBe(200);
    await push(ctx, ME, "category", category("me-shared", T1, { shared: true }));
    await push(ctx, ME, "category", category("me-private", T1, { shared: false }));
    await push(ctx, HER, "category", category("her-shared", T2, { shared: true }));
  });

  async function view(token: string): Promise<WidgetView> {
    const response = await call(ctx, `/widget?date=${DATE}`, { token });
    expect(response.status).toBe(200);
    return (await response.json()) as WidgetView;
  }

  it("reads only the requesting owner's widget profile", async () => {
    expect((await view(ME)).calories.goal).toBe(1500);
    expect((await view(HER)).calories.goal).toBe(2500);
    expect((await view(ME)).theme?.bg).toBe("#111111");
    expect((await view(HER)).theme?.bg).toBe("#222222");
  });

  it("does the same for widget-only tokens", async () => {
    const meToken = ((await (await call(ctx, "/widget/token", { method: "POST", token: ME })).json()) as { token: string }).token;
    const herToken = ((await (await call(ctx, "/widget/token", { method: "POST", token: HER })).json()) as { token: string }).token;
    expect((await view(meToken)).calories.goal).toBe(1500);
    expect((await view(herToken)).calories.goal).toBe(2500);
  });

  it("lists only the requesting owner's shared categories", async () => {
    expect((await view(ME)).categories.map((entry) => entry.id)).toEqual(["me-shared"]);
    expect((await view(HER)).categories.map((entry) => entry.id)).toEqual(["her-shared"]);
  });

  it("a PUT with a spoofed owner field cannot overwrite another profile's preferences", async () => {
    expect((await call(ctx, "/widget/profile", {
      method: "PUT",
      token: HER,
      body: { ...prefs(9999, "#ff0000"), profile: "me" },
    })).status).toBe(200);
    expect((await view(ME)).calories.goal).toBe(1500);
    expect((await view(HER)).calories.goal).toBe(9999);
  });
});

describe("multi-op /ops batches are atomic on ownership rejection", () => {
  const ctx = newContext();
  const ME = "batch-me";
  const HER = "batch-her";

  beforeAll(async () => {
    await seedDevice(ctx, ME, { profile: "me" });
    await seedDevice(ctx, HER, { profile: "her" });
    await push(ctx, ME, "task", task("foreign-task", T1));
  });

  it("leaves neither earlier rows nor change log entries behind", async () => {
    const response = await call(ctx, "/ops", {
      method: "POST",
      token: HER,
      body: {
        ops: [
          { table: "meal", row: meal("batch-meal", T3) },
          { table: "task", row: task("batch-own", T3) },
          { table: "task", row: task("foreign-task", T3) },
        ],
      },
    });
    expect(response.status).toBe(403);
    expect(ctx.store.getRow("meal", "batch-meal")).toBeUndefined();
    expect(ctx.store.getRow("task", "batch-own")).toBeUndefined();
    expect(ctx.store.getChangeLog("meal", "batch-meal")).toHaveLength(0);
    expect(ctx.store.getChangeLog("task", "batch-own")).toHaveLength(0);
    expect(ctx.store.getRow("task", "foreign-task")).toMatchObject({ profile: "me", updatedAt: T1 });
    expect(ctx.store.getChangeLog("task", "foreign-task")).toHaveLength(1);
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

type QueueCommand = { id: string; profile: string; status: string; claimedBy: string | null };

describe("/commands is profile-scoped", () => {
  const ctx = newContext();
  const ME = "command-me";
  const HER = "command-her";
  const HARNESS = "command-harness";

  async function enqueue(token: string, id: string, title: string) {
    const response = await call(ctx, "/commands", {
      method: "POST",
      token,
      body: { id, type: "harness.note", payload: { title } },
    });
    expect(response.status).toBe(201);
  }

  async function claim(token: string, device: string) {
    const response = await call(ctx, "/commands/claim", {
      method: "POST",
      token,
      body: { device },
    });
    expect(response.status).toBe(200);
    return (await response.json()) as { command: QueueCommand | null };
  }

  async function read(token: string, id: string) {
    return call(ctx, `/commands/${id}`, { token });
  }

  async function complete(token: string, id: string) {
    return call(ctx, `/commands/${id}/complete`, {
      method: "POST",
      token,
      body: { status: "done", result: { sent: true } },
    });
  }

  beforeAll(async () => {
    await seedDevice(ctx, ME, { profile: "me" });
    await seedDevice(ctx, HER, { profile: "her" });
    // Harness tokens carry a profile too; the usual helper creates them as me.
    await seedDevice(ctx, HARNESS, { role: "harness", profile: "me" });
    await enqueue(ME, "me-note", "me");
    await enqueue(HER, "her-note", "her");
  });

  it("answers 404 when the other profile reads a command", async () => {
    expect((await read(HER, "me-note")).status).toBe(404);
    expect((await read(ME, "her-note")).status).toBe(404);
    const mine = await read(ME, "me-note");
    expect(mine.status).toBe(200);
    expect(
      ((await mine.json()) as { command: QueueCommand }).command,
    ).toMatchObject({ id: "me-note", profile: "me" });
    expect((await read(HER, "her-note")).status).toBe(200);
  });

  it("claims only commands owned by the claiming token's profile", async () => {
    const herClaim = await claim(HER, "her-agent");
    expect(herClaim.command).toMatchObject({ id: "her-note", profile: "her" });
    // The queued me command is invisible to her even on a second claim.
    expect((await claim(HER, "her-agent-2")).command).toBeNull();

    const meClaim = await claim(ME, "me-agent");
    expect(meClaim.command).toMatchObject({ id: "me-note", profile: "me" });
    expect(ctx.store.peekCommand("me-note")).toMatchObject({ claimedBy: "me-agent" });
  });

  it("answers 404 when the other profile completes a command and leaves it untouched", async () => {
    expect((await complete(HER, "me-note")).status).toBe(404);
    expect(ctx.store.peekCommand("me-note")).toMatchObject({ status: "claimed", claimedBy: "me-agent" });
    expect((await complete(ME, "me-note")).status).toBe(200);
    expect(ctx.store.peekCommand("me-note")).toMatchObject({ status: "done" });
    expect((await complete(ME, "her-note")).status).toBe(404);
    expect(ctx.store.peekCommand("her-note")).toMatchObject({ status: "claimed" });
  });

  it("lets a harness token process commands on its own profile only", async () => {
    await enqueue(HARNESS, "harness-note", "harness");
    const claimed = await claim(HARNESS, "harness-agent");
    expect(claimed.command).toMatchObject({ id: "harness-note", profile: "me" });
    expect((await complete(HARNESS, "harness-note")).status).toBe(200);
    // Her cannot claim the harness token's me command.
    expect((await claim(HER, "her-agent-3")).command).toBeNull();
  });
});
