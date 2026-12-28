import { beforeAll, describe, expect, it } from "vitest";
import { call, newContext, seedDevice, type TestContext } from "./helpers";

const ctx: TestContext = newContext();
const ME = "shared-me-token";
const HER = "shared-her-token";
const WIDGET = "shared-widget-token";
const HARNESS = "shared-harness-token";
const REVOKED = "shared-revoked-token";

const NOW = "2026-11-30T00:00:00.000Z";

function category(id: string, owner: string, shared: boolean, extra: Record<string, unknown> = {}) {
  return {
    id,
    name: id,
    color: "#ffffff",
    icon: null,
    order: 0,
    linkedSubjectId: null,
    archived: false,
    profile: owner,
    shared,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ...extra,
  };
}

function task(id: string, owner: string, categoryId: string | null, extra: Record<string, unknown> = {}) {
  return {
    id,
    title: id,
    date: "2026-11-30",
    categoryId,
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
    profile: owner,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ...extra,
  };
}

function goal(id: string, owner: string, scopeCategoryId: string | null) {
  return {
    id,
    period: "day",
    metric: "tasks",
    target: 3,
    scopeCategoryId,
    profile: owner,
    updatedAt: NOW,
    deletedAt: null,
  };
}

interface SharedView {
  categories: Array<{ id: string }>;
  tasks: Array<{ id: string }>;
  goals: Array<{ id: string }>;
  notes: Array<{ id: string; author: string; target: string; text: string }>;
}

describe("partner hearts and foreground activity", () => {
  const react = (token: string, taskId: string, active = true) => call(ctx, "/shared/heart", {
    method: "POST", token, body: { taskId, active, author: "her" },
  });
  it("accepts only a partner's visible completed tasks and is retry-safe", async () => {
    const local = newContext();
    await seedDevice(local, ME, { profile: "me" });
    await seedDevice(local, HER, { profile: "her" });
    local.store.insertRow("task", task("done", "her", null, { done: true }));
    const write = (active: boolean) => call(local, "/shared/heart", {
      method: "POST", token: ME, body: { taskId: "done", active, author: "her" },
    });
    const read = async (token: string) =>
      (await (await call(local, "/shared?profile=her", { token })).json()).tasks[0];
    for (const active of [true, true, false, false]) {
      expect((await write(active)).status).toBe(200);
      for (const token of [ME, HER]) {
        const row = await read(token);
        expect(row.heartedBy).toBe(active ? "me" : undefined);
        expect(row.updatedAt).toBe(NOW);
      }
    }
    await write(true);
    await local.store.upsertRows([{ table: "task", row: task("done", "her", null) }], "her");
    await local.store.upsertRows([{ table: "task", row: task("done", "her", null, { done: true }) }], "her");
    expect((await read(HER)).heartedBy).toBeUndefined();
  });
  it("rejects hidden, self, unfinished and non-user reactions", async () => {
    for (const id of ["her-shared-task", "her-private-task", "me-shared-task", "missing"])
      expect((await react(ME, id)).status).toBe(404);
    for (const token of [WIDGET, HARNESS]) expect((await react(token, "x")).status).toBe(403);
  });
  it("uses the authenticated profile and deduplicates opens", async () => {
    const id = crypto.randomUUID();
    const send = (token: string, platform: string) => call(ctx, "/activity/open", {
      method: "POST", token, body: { id, platform, profile: "me" },
    });
    expect((await send(HER, "unknown")).status).toBe(400);
    expect((await send(WIDGET, "ios")).status).toBe(403);
    expect((await send(HER, "android")).status).toBe(200);
    expect((await send(HER, "ios")).status).toBe(200);
    expect(ctx.store.opens.get(id)).toEqual({ profile: "her", platform: "android" });
  });
});

const ids = (rows: Array<{ id: string }>) => rows.map((row) => row.id).sort();

beforeAll(async () => {
  await seedDevice(ctx, ME, { profile: "me" });
  await seedDevice(ctx, HER, { profile: "her" });
  await seedDevice(ctx, WIDGET, { role: "widget" });
  await seedDevice(ctx, HARNESS, { role: "harness" });
  await seedDevice(ctx, REVOKED, { revoked: true, profile: "her" });

  ctx.store.insertRow("category", category("her-shared", "her", true));
  ctx.store.insertRow("category", category("her-private", "her", false));
  ctx.store.insertRow("category", category("her-archived", "her", true, { archived: true }));
  ctx.store.insertRow("category", category("her-deleted", "her", true, { deletedAt: NOW }));
  ctx.store.insertRow("category", category("me-shared", "me", true));

  ctx.store.insertRow("task", task("her-shared-task", "her", "her-shared"));
  ctx.store.insertRow("task", task("her-private-task", "her", "her-private"));
  ctx.store.insertRow("task", task("her-loose-task", "her", null));
  ctx.store.insertRow("task", task("her-deleted-task", "her", "her-shared", { deletedAt: NOW }));
  ctx.store.insertRow("task", task("me-shared-task", "me", "me-shared"));

  ctx.store.insertRow("goal", goal("her-scoped-goal", "her", "her-shared"));
  ctx.store.insertRow("goal", goal("her-private-goal", "her", "her-private"));
  ctx.store.insertRow("goal", goal("her-general-goal", "her", null));
  ctx.store.insertRow("goal", goal("me-general-goal", "me", null));

  await ctx.store.addSharedNote({
    id: "note-for-her", author: "me", target: "her", text: "Please check this",
    createdAt: NOW, updatedAt: NOW, deletedAt: null,
  });
  await ctx.store.addSharedNote({
    id: "note-for-me", author: "her", target: "me", text: "Mine",
    createdAt: NOW, updatedAt: NOW, deletedAt: null,
  });
  await ctx.store.addSharedNote({
    id: "deleted-note-for-her", author: "me", target: "her", text: "Gone",
    createdAt: NOW, updatedAt: NOW, deletedAt: NOW,
  });
});

describe("GET /shared", () => {
  it("requires a valid user bearer token", async () => {
    expect((await call(ctx, "/shared?profile=her")).status).toBe(401);
    expect((await call(ctx, "/shared?profile=her", { token: "unknown" })).status).toBe(401);
    expect((await call(ctx, "/shared?profile=her", { token: REVOKED })).status).toBe(401);
    expect((await call(ctx, "/shared?profile=her", { token: WIDGET })).status).toBe(403);
    expect((await call(ctx, "/shared?profile=her", { token: HARNESS })).status).toBe(403);
  });

  it("requires a known profile", async () => {
    expect((await call(ctx, "/shared", { token: ME })).status).toBe(400);
    expect((await call(ctx, "/shared?profile=them", { token: ME })).status).toBe(400);
  });

  it("returns only shared categories, their tasks and matching goals/notes", async () => {
    const response = await call(ctx, "/shared?profile=her", { token: ME });
    expect(response.status).toBe(200);
    const view = (await response.json()) as SharedView;
    expect(ids(view.categories)).toEqual(["her-shared"]);
    expect(ids(view.tasks)).toEqual(["her-shared-task"]);
    expect(ids(view.goals)).toEqual(["her-general-goal", "her-scoped-goal"]);
    expect(ids(view.notes)).toEqual(["note-for-her"]);
    expect(view.notes[0]).toMatchObject({ author: "me", target: "her", text: "Please check this" });
  });

  it("can read the other profile's view as that device", async () => {
    const response = await call(ctx, "/shared?profile=me", { token: HER });
    const view = (await response.json()) as SharedView;
    expect(ids(view.categories)).toEqual(["me-shared"]);
    expect(ids(view.tasks)).toEqual(["me-shared-task"]);
    expect(ids(view.goals)).toEqual(["me-general-goal"]);
    expect(ids(view.notes)).toEqual(["note-for-me"]);
  });
});

describe("GET /shared uncategorized tasks", () => {
  const loose: TestContext = newContext();

  beforeAll(async () => {
    await seedDevice(loose, "loose-token");
    loose.store.insertRow("category", category("only-shared", "her", true));
    loose.store.insertRow("task", task("loose-task", "her", null));
    loose.store.insertRow("task", task("categorized-task", "her", "only-shared"));
    loose.store.insertRow("task", task("other-task", "me", null));
  });

  it("includes uncategorized tasks only when no private category exists", async () => {
    const response = await call(loose, "/shared?profile=her", { token: "loose-token" });
    const view = (await response.json()) as SharedView;
    expect(ids(view.tasks)).toEqual(["categorized-task", "loose-task"]);

    loose.store.insertRow("category", category("new-private", "her", false));
    const hidden = await call(loose, "/shared?profile=her", { token: "loose-token" });
    const hiddenView = (await hidden.json()) as SharedView;
    expect(ids(hiddenView.tasks)).toEqual(["categorized-task"]);
  });
});

describe("POST /shared/notes", () => {
  it("requires a valid user bearer token", async () => {
    const body = { text: "hello" };
    expect((await call(ctx, "/shared/notes", { method: "POST", body })).status).toBe(401);
    expect((await call(ctx, "/shared/notes", { method: "POST", token: WIDGET, body })).status).toBe(403);
    expect((await call(ctx, "/shared/notes", { method: "POST", token: HARNESS, body })).status).toBe(403);
  });

  it("validates the note", async () => {
    const bad = [
      undefined,
      { text: "" },
      { text: "   " },
      { text: 42 },
      { text: "x".repeat(20_001) },
      { text: "hello", target: "them" },
    ];
    for (const body of bad) {
      const response = await call(ctx, "/shared/notes", { method: "POST", token: ME, body });
      expect(response.status).toBe(400);
    }
    const invalidJson = await call(ctx, "/shared/notes", {
      method: "POST", token: ME, rawBody: "{",
    });
    expect(invalidJson.status).toBe(400);
  });

  it("stamps the author and defaults the target to the other profile", async () => {
    const response = await call(ctx, "/shared/notes", {
      method: "POST",
      token: ME,
      body: { text: "Remember the dentist", author: "her", id: "client-chosen" },
    });
    expect(response.status).toBe(201);
    const note = (await response.json()) as SharedView["notes"][number];
    expect(note).toMatchObject({ author: "me", target: "her", text: "Remember the dentist" });
    expect(note.id).not.toBe("client-chosen");

    const view = (await call(ctx, "/shared?profile=her", { token: ME })).json() as Promise<SharedView>;
    expect(ids((await view).notes)).toContain(note.id);
  });

  it("accepts an explicit target from the other device", async () => {
    const response = await call(ctx, "/shared/notes", {
      method: "POST",
      token: HER,
      body: { text: "Got it", target: "me", author: "me" },
    });
    expect(response.status).toBe(201);
    const note = (await response.json()) as SharedView["notes"][number];
    expect(note).toMatchObject({ author: "her", target: "me", text: "Got it" });

    const view = (await call(ctx, "/shared?profile=me", { token: HER })).json() as Promise<SharedView>;
    expect(ids((await view).notes)).toContain(note.id);
  });

  it("trims note text before storing and counts characters as code points", async () => {
    const trimmed = await call(ctx, "/shared/notes", {
      method: "POST", token: ME, body: { text: "  padded note \n", target: "her" },
    });
    expect(trimmed.status).toBe(201);
    expect(((await trimmed.json()) as { text: string }).text).toBe("padded note");

    // 20,000 emoji are 40,000 UTF-16 units but only 20,000 code points.
    const emoji = "\u{1F600}".repeat(20_000);
    const atLimit = await call(ctx, "/shared/notes", {
      method: "POST", token: ME, body: { text: emoji, target: "her" },
    });
    expect(atLimit.status).toBe(201);
    expect(((await atLimit.json()) as { text: string }).text).toBe(emoji);

    const overLimit = await call(ctx, "/shared/notes", {
      method: "POST", token: ME, body: { text: emoji + "\u{1F600}", target: "her" },
    });
    expect(overLimit.status).toBe(400);
  });

  it("has no edit or complete routes for the other profile", async () => {
    const attempts = [
      { method: "PUT", path: "/shared/notes/note-for-her", body: { text: "edit" } },
      { method: "POST", path: "/shared/notes/note-for-her/complete", body: { done: true } },
      { method: "POST", path: "/shared/tasks/her-shared-task/complete", body: { done: true } },
      { method: "POST", path: "/shared/goals/her-general-goal/complete", body: { done: true } },
    ];
    for (const attempt of attempts) {
      const response = await call(ctx, attempt.path, {
        method: attempt.method, token: ME, body: attempt.body,
      });
      expect(response.status).toBe(404);
    }
  });
});

describe("GET /shared archived data", () => {
  const archived: TestContext = newContext();

  beforeAll(async () => {
    await seedDevice(archived, "archived-token");
    archived.store.insertRow("category", category("her-shared", "her", true));
    archived.store.insertRow("category", category("her-archived-private", "her", false, { archived: true }));
    archived.store.insertRow("task", task("t-archived", "her", "her-shared", { archivedAt: NOW }));
    archived.store.insertRow("task", task("t-loose-archived", "her", null, { archivedAt: NOW }));
    archived.store.insertRow("task", task("t-live", "her", "her-shared"));
  });

  it("hides archived tasks and ignores archived private categories when allowing loose tasks", async () => {
    const response = await call(archived, "/shared?profile=her", { token: "archived-token" });
    const view = (await response.json()) as SharedView;
    expect(ids(view.tasks)).toEqual(["t-live"]);
  });
});

describe("POST /ops profile stamping", () => {
  it("ignores a client-supplied profile on task, goal and category rows", async () => {
    const response = await call(ctx, "/ops", {
      method: "POST",
      token: HER,
      body: {
        ops: [
          { table: "task", row: task("spoof-task", "me", null) },
          { table: "goal", row: goal("spoof-goal", "me", null) },
          { table: "category", row: category("spoof-category", "me", true) },
          { table: "meal", row: { id: "spoof-meal", date: "2026-11-30", slot: "", label: "", kcal: 1, updatedAt: NOW } },
        ],
      },
    });
    expect(response.status).toBe(200);
    expect(ctx.store.getRow("task", "spoof-task")).toMatchObject({ profile: "her" });
    expect(ctx.store.getRow("goal", "spoof-goal")).toMatchObject({ profile: "her" });
    expect(ctx.store.getRow("category", "spoof-category")).toMatchObject({ profile: "her" });
    expect(ctx.store.getRow("meal", "spoof-meal")).not.toHaveProperty("profile");
  });
});

describe("GET /me", () => {
  it("reports the owner of the token", async () => {
    const response = await call(ctx, "/me", { token: HER });
    expect(await response.json()).toEqual({ profile: "her", role: "user" });
  });
});
