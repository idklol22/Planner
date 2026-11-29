import { describe, expect, it, vi } from "vitest";

// pg-store.ts is Deno-only and @supabase/supabase-js is not installed in this
// workspace. A virtual module keeps the Postgres store's completion path under
// test without adding a package or deploying anything.
// @ts-expect-error vitest supports virtual-mock options at runtime; its types omit the third argument.
vi.mock("@supabase/supabase-js", () => ({ createClient: vi.fn(() => ({})) }), { virtual: true });

import { PgStore } from "../pg-store";

const IMAGE = "data:image/png;base64,QUJD";

function fakeClient(type: string) {
  const row: Record<string, unknown> = {
    id: "cmd-1",
    type,
    payload_json: { markdown: `![photo](${IMAGE})`, title: "Note" },
    status: "claimed",
    claimed_by: "agent-1",
    lease_until: null,
    result_json: null,
    created_at: "2026-11-27T00:00:00.000Z",
    updated_at: "2026-11-27T00:00:00.000Z",
  };
  let patch: Record<string, unknown> | null = null;
  const eqCalls: Array<[string, unknown]> = [];
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn((column: string, value: unknown) => {
      eqCalls.push([column, String(value)]);
      return builder;
    }),
    maybeSingle: vi.fn(async () => ({ data: { ...row, ...(patch ?? {}) }, error: null })),
    update: vi.fn((value: Record<string, unknown>) => {
      patch = value;
      return builder;
    }),
  };
  const client = { from: vi.fn(() => builder) };
  return { client, patch: () => patch, builder, eqCalls };
}

function storeFor(client: unknown): PgStore {
  return new PgStore(client as never);
}

function fakeHealthClient(existing: Record<string, unknown>) {
  const upserts: Array<Record<string, unknown>> = [];
  const healthBuilder = {
    select: vi.fn(() => healthBuilder),
    eq: vi.fn(() => healthBuilder),
    maybeSingle: vi.fn(async () => ({ data: existing, error: null })),
    upsert: vi.fn((row: Record<string, unknown>) => {
      upserts.push(row);
      return healthBuilder;
    }),
  };
  const logBuilder = {
    select: vi.fn(() => logBuilder),
    insert: vi.fn(() => logBuilder),
    order: vi.fn(() => logBuilder),
    limit: vi.fn(async () => ({ data: [], error: null })),
  };
  const client = {
    from: vi.fn((table: string) => (table === "health" ? healthBuilder : logBuilder)),
  };
  return { client, upserts };
}

const HEALTH_DAY = "2026-11-27";
const HEALTH_ID = `health_${HEALTH_DAY}`;

describe("PgStore.upsertRows health merge", () => {
  const stored = {
    id: HEALTH_ID,
    date: HEALTH_DAY,
    active_kcal: 410,
    steps: 8000,
    exercise_min: 45,
    distance_km: 5.2,
    sleep_hours: 7.5,
    resting_hr: 58,
    workouts_json: [{ type: "run", minutes: 45, kcal: 410 }],
    source: "healthkit",
    updated_at: "2026-11-27T10:00:00.000Z",
    deleted_at: null,
  };

  it("writes stored fields that a partial push omitted", async () => {
    const { client, upserts } = fakeHealthClient(stored);
    await storeFor(client).upsertRows([{
      table: "health",
      row: {
        id: HEALTH_ID,
        date: HEALTH_DAY,
        steps: 0,
        updatedAt: "2026-11-27T11:00:00.000Z",
      } as never,
    }]);

    expect(upserts).toHaveLength(1);
    expect(upserts[0]).toMatchObject({
      id: HEALTH_ID,
      steps: 0,
      active_kcal: 410,
      exercise_min: 45,
      workouts_json: stored.workouts_json,
      updated_at: "2026-11-27T11:00:00.000Z",
    });
  });

  it("skips a stale partial push without writing", async () => {
    const { client, upserts } = fakeHealthClient(stored);
    await storeFor(client).upsertRows([{
      table: "health",
      row: {
        id: HEALTH_ID,
        date: HEALTH_DAY,
        steps: 1,
        updatedAt: "2026-11-27T09:00:00.000Z",
      } as never,
    }]);
    expect(upserts).toHaveLength(0);
  });
});

describe("PgStore profile ownership", () => {
  const UPDATED = "2026-11-30T00:00:00.000Z";

  function writeClient() {
    const upserts: Array<Record<string, unknown>> = [];
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      maybeSingle: vi.fn(async () => ({ data: null, error: null })),
      upsert: vi.fn(async (row: Record<string, unknown>) => {
        upserts.push(row);
        return { error: null };
      }),
      insert: vi.fn(async () => ({ error: null })),
      order: vi.fn(() => builder),
      limit: vi.fn(async () => ({ data: [], error: null })),
    };
    return { client: { from: vi.fn(() => builder) }, upserts };
  }

  it("stamps the device profile onto task, goal and category writes only", async () => {
    const { client, upserts } = writeClient();
    await storeFor(client).upsertRows([
      { table: "task", row: { id: "t1", updatedAt: UPDATED, profile: "me" } as never },
      { table: "goal", row: { id: "g1", updatedAt: UPDATED, profile: "me" } as never },
      { table: "category", row: { id: "c1", updatedAt: UPDATED, profile: "me" } as never },
      { table: "meal", row: { id: "m1", updatedAt: UPDATED } as never },
    ], "her");

    expect(upserts).toHaveLength(4);
    expect(upserts.slice(0, 3).every((row) => row.profile === "her")).toBe(true);
    expect(upserts[3]).not.toHaveProperty("profile");
  });

  type Row = Record<string, unknown>;
  type Filter = [string, string, unknown];

  function sharedClient(tables: Record<string, Row[]>) {
    const calls: Array<{ table: string; filters: Filter[] }> = [];
    const inserts: Row[] = [];
    const client = {
      from: vi.fn((table: string) => {
        const filters: Filter[] = [];
        const builder: Record<string, unknown> = {
          select: () => builder,
          eq: (column: string, value: unknown) => {
            filters.push(["eq", column, value]);
            return builder;
          },
          is: (column: string, value: unknown) => {
            filters.push(["is", column, value]);
            return builder;
          },
          in: (column: string, value: unknown) => {
            filters.push(["in", column, value]);
            return builder;
          },
          order: () => builder,
          limit: () => builder,
          insert: async (row: Row) => {
            inserts.push(row);
            return { error: null };
          },
          then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => {
            const rows = (tables[table] ?? []).filter((row) =>
              filters.every(([op, column, value]) => {
                const actual = row[column];
                if (op === "eq") return actual === value;
                if (op === "is") return value === null ? actual === null || actual === undefined : actual === value;
                return Array.isArray(value) && value.includes(actual);
              })
            );
            calls.push({ table, filters: [...filters] });
            return Promise.resolve({ data: rows, error: null }).then(resolve, reject);
          },
        };
        return builder;
      }),
    };
    return { client, calls, inserts };
  }

  function sharedTables() {
    const cat = (id: string, profile: string, shared: number, archived = 0): Row => ({
      id, profile, shared, archived, deleted_at: null,
    });
    const task = (id: string, categoryId: string | null, extra: Row = {}): Row => ({
      id, profile: "her", category_id: categoryId, date: "2026-11-30", order: 0,
      title: id, deleted_at: null, archived_at: null, ...extra,
    });
    const goal = (id: string, scope: string | null): Row => ({
      id, profile: "her", scope_category_id: scope, deleted_at: null,
    });
    return {
      category: [
        cat("her-shared", "her", 1),
        cat("her-private", "her", 0),
        cat("her-archived", "her", 1, 1),
        cat("her-archived-private", "her", 0, 1),
        cat("me-shared", "me", 1),
      ],
      task: [
        task("t-shared", "her-shared"),
        task("t-private", "her-private"),
        task("t-loose", null),
        task("t-archived", "her-shared", { archived_at: "2026-11-30T00:00:00.000Z" }),
        task("t-archived-loose", null, { archived_at: "2026-11-30T00:00:00.000Z" }),
      ],
      goal: [goal("g-scoped", "her-shared"), goal("g-private", "her-private"), goal("g-general", null)],
      shared_note: [
        { id: "n1", author: "me", target: "her", text: "hi", created_at: UPDATED, updated_at: UPDATED, deleted_at: null },
        { id: "n2", author: "her", target: "me", text: "no", created_at: UPDATED, updated_at: UPDATED, deleted_at: null },
      ],
    };
  }

  it("reads only shared categories, their tasks and notes for the target", async () => {
    const { client, calls } = sharedClient(sharedTables());
    const view = await storeFor(client).sharedView("her");

    expect(view.categories.map((c) => c.id)).toEqual(["her-shared"]);
    expect(view.tasks.map((t) => t.id)).toEqual(["t-shared"]);
    expect(view.tasks.map((t) => t.id)).not.toContain("t-archived");
    expect(view.tasks.map((t) => t.id)).not.toContain("t-archived-loose");
    expect(view.goals.map((g) => g.id)).toEqual(["g-scoped", "g-general"]);
    expect(view.notes).toEqual([{
      id: "n1", author: "me", target: "her", text: "hi",
      createdAt: UPDATED, updatedAt: UPDATED, deletedAt: null,
    }]);
    expect(calls.every((call) =>
      call.filters.some(([, column, value]) => column === "profile" && value === "her") ||
      call.table === "shared_note"
    )).toBe(true);
  });

  it("includes uncategorized tasks once no private category remains", async () => {
    const tables = sharedTables();
    tables.category = tables.category.filter((row) => row.id !== "her-private");
    const { client } = sharedClient(tables);
    const view = await storeFor(client).sharedView("her");
    expect(view.tasks.map((t) => t.id)).toEqual(["t-loose", "t-shared"]);
    expect(view.tasks.map((t) => t.id)).not.toContain("t-archived-loose");
  });

  it("writes shared notes with snake_case columns", async () => {
    const tables = sharedTables();
    const { client, inserts } = sharedClient(tables);
    await storeFor(client).addSharedNote({
      id: "new-note", author: "me", target: "her", text: "hello",
      createdAt: UPDATED, updatedAt: UPDATED, deletedAt: null,
    });
    expect(inserts).toEqual([{
      id: "new-note", author: "me", target: "her", text: "hello",
      created_at: UPDATED, updated_at: UPDATED, deleted_at: null,
    }]);
  });

  function existingClient(existing: Row) {
    const upserts: Row[] = [];
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn(() => builder),
      maybeSingle: vi.fn(async () => ({ data: existing, error: null })),
      upsert: vi.fn(async (row: Row) => {
        upserts.push(row);
        return { error: null };
      }),
      insert: vi.fn(async () => ({ error: null })),
      order: vi.fn(() => builder),
      limit: vi.fn(async () => ({ data: [], error: null })),
    };
    return { client: { from: vi.fn(() => builder) }, upserts };
  }

  it("rejects a rewrite of an existing row owned by another profile", async () => {
    for (const table of ["task", "goal", "category"] as const) {
      const { client, upserts } = existingClient({
        id: `${table}-1`, updated_at: UPDATED, profile: "her",
      });
      await expect(storeFor(client).upsertRows([
        {
          table,
          row: { id: `${table}-1`, updatedAt: "2026-12-01T00:00:00.000Z", profile: "her" } as never,
        },
      ], "me")).rejects.toThrow(/another profile/);
      expect(upserts, table).toHaveLength(0);
    }
  });

  it("treats a legacy null owner as me and stamps me on the write", async () => {
    const { client, upserts } = existingClient({ id: "t1", updated_at: UPDATED, profile: null });
    await storeFor(client).upsertRows([{
      table: "task",
      row: { id: "t1", updatedAt: "2026-12-01T00:00:00.000Z" } as never,
    }], "me");
    expect(upserts).toHaveLength(1);
    expect(upserts[0].profile).toBe("me");
  });

  function syncClient(entries: Row[], tables: Record<string, Row[]>) {
    return {
      from: vi.fn((name: string) => {
        let rows = name === "change_log" ? entries : (tables[name] ?? []);
        const builder: Record<string, unknown> = {
          select: () => builder,
          gt: (column: string, value: unknown) => {
            rows = rows.filter((row) => Number(row[column]) > Number(value));
            return builder;
          },
          order: () => builder,
          limit: (count: number) => {
            rows = rows.slice(0, count);
            return builder;
          },
          in: (column: string, values: unknown[]) => {
            rows = rows.filter((row) => values.includes(row[column]));
            return builder;
          },
          then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
            Promise.resolve({ data: [...rows], error: null }).then(resolve, reject),
        };
        return builder;
      }),
    };
  }

  it("filters owned sync rows by profile without rewinding the cursor", async () => {
    const entries: Row[] = [
      { seq: 1, table_name: "task", row_id: "her-task" },
      { seq: 2, table_name: "task", row_id: "me-task" },
      { seq: 3, table_name: "goal", row_id: "me-goal" },
      { seq: 4, table_name: "meal", row_id: "meal-1" },
    ];
    const tables: Record<string, Row[]> = {
      task: [
        { id: "her-task", profile: "her", title: "her" },
        { id: "me-task", profile: "me", title: "me" },
      ],
      goal: [{ id: "me-goal", profile: "me", metric: "x" }],
      meal: [{ id: "meal-1", date: "2026-11-30" }],
    };

    const all = await storeFor(syncClient(entries, tables)).changesSince(0, 10, "her");
    expect(all.changes.map((change) => change.row.id)).toEqual(["her-task", "meal-1"]);
    expect(all.cursor).toBe(4);
    expect(all.more).toBe(false);

    const paged = await storeFor(syncClient(entries, tables)).changesSince(0, 2, "her");
    expect(paged.changes.map((change) => change.row.id)).toEqual(["her-task"]);
    expect(paged.cursor).toBe(2);
    expect(paged.more).toBe(true);
  });
});

describe("PgStore.completeCommand", () => {
  it("scopes both the lookup and the update to the device profile", async () => {
    const { client, eqCalls } = fakeClient("other.task");
    await storeFor(client).completeCommand("cmd-1", "her", "done", { ok: true });
    expect(eqCalls.filter(([column]) => column === "profile")).toEqual([
      ["profile", "her"],
      ["profile", "her"],
    ]);
  });

  it("strips stored note photos on successful completion", async () => {
    const { client, patch } = fakeClient("harness.note");
    const result = await storeFor(client).completeCommand("cmd-1", "me", "done", { ok: true });

    expect(patch()).toMatchObject({
      status: "done",
      payload_json: { markdown: "![photo](photo-removed)", title: "Note" },
    });
    expect(result?.status).toBe("done");
    expect(result?.payload).toEqual({ markdown: "![photo](photo-removed)", title: "Note" });
  });

  it("keeps stored note photos on failure", async () => {
    const { client, patch } = fakeClient("harness.note");
    await storeFor(client).completeCommand("cmd-1", "me", "failed", { error: "busy" });

    expect(patch()).toMatchObject({ status: "failed" });
    expect(patch()).not.toHaveProperty("payload_json");
  });

  it("does not touch the payload of other command types", async () => {
    const { client, patch } = fakeClient("other.task");
    await storeFor(client).completeCommand("cmd-1", "me", "done", { ok: true });

    expect(patch()).toMatchObject({ status: "done" });
    expect(patch()).not.toHaveProperty("payload_json");
  });
});

describe("PgStore batch atomicity", () => {
  type Row = Record<string, unknown>;

  it("writes nothing when a later op belongs to another profile", async () => {
    const UPDATED = "2026-12-01T00:00:00.000Z";
    let currentId = "";
    const upserts: Row[] = [];
    const logInserts: Row[] = [];
    const builder = {
      select: vi.fn(() => builder),
      eq: vi.fn((column: string, value: unknown) => {
        if (column === "id") currentId = String(value);
        return builder;
      }),
      maybeSingle: vi.fn(async () => currentId === "foreign"
        ? { data: { id: "foreign", updated_at: UPDATED, profile: "me" }, error: null }
        : { data: null, error: null }),
      upsert: vi.fn(async (row: Row) => {
        upserts.push(row);
        return { error: null };
      }),
      insert: vi.fn(async (row: Row) => {
        logInserts.push(row);
        return { error: null };
      }),
      order: vi.fn(() => builder),
      limit: vi.fn(async () => ({ data: [], error: null })),
    };

    await expect(storeFor({ from: vi.fn(() => builder) }).upsertRows([
      { table: "task", row: { id: "own", updatedAt: UPDATED } as never },
      { table: "meal", row: { id: "meal", updatedAt: UPDATED } as never },
      { table: "task", row: { id: "foreign", updatedAt: UPDATED } as never },
    ], "her")).rejects.toThrow(/another profile/);
    expect(upserts).toHaveLength(0);
    expect(logInserts).toHaveLength(0);
  });
});

describe("PgStore widget scoping", () => {
  type Row = Record<string, unknown>;
  type Filter = [string, unknown];
  const UPDATED = "2026-12-01T00:00:00.000Z";

  function widgetClient(rows: Record<string, Row[]>) {
    const calls: Array<{ table: string; filters: Filter[] }> = [];
    const upserts: Row[] = [];
    const client = {
      from: vi.fn((table: string) => {
        const filters: Filter[] = [];
        const matches = (row: Row) => filters.every(([column, value]) =>
          value === null ? row[column] === null || row[column] === undefined : row[column] === value,
        );
        const builder: Record<string, unknown> = {
          select: () => builder,
          eq: (column: string, value: unknown) => {
            filters.push([column, value]);
            return builder;
          },
          is: (column: string, value: unknown) => {
            filters.push([column, value]);
            return builder;
          },
          order: () => builder,
          maybeSingle: async () => {
            calls.push({ table, filters: [...filters] });
            return { data: (rows[table] ?? []).find(matches) ?? null, error: null };
          },
          then: (resolve: (value: unknown) => unknown, reject: (error: unknown) => unknown) => {
            calls.push({ table, filters: [...filters] });
            return Promise.resolve({
              data: (rows[table] ?? []).filter(matches),
              error: null,
            }).then(resolve, reject);
          },
          upsert: async (row: Row) => {
            upserts.push(row);
            return { error: null };
          },
        };
        return builder;
      }),
    };
    return { client, calls, upserts };
  }

  it("lists only the owner's shared widget categories", async () => {
    const { client, calls } = widgetClient({
      category: [
        { id: "me-shared", profile: "me", shared: 1, archived: 0, deleted_at: null, order: 0 },
        { id: "me-private", profile: "me", shared: 0, archived: 0, deleted_at: null, order: 1 },
        { id: "her-shared", profile: "her", shared: 1, archived: 0, deleted_at: null, order: 2 },
      ],
    });
    const categories = await storeFor(client).listWidgetCategories("me");
    expect(categories.map((c) => c.id)).toEqual(["me-shared"]);
    expect(calls[0].table).toBe("category");
    expect(calls[0].filters).toEqual(expect.arrayContaining([
      ["profile", "me"], ["shared", 1], ["archived", 0],
    ]));
  });

  it("never falls back to the legacy global row before the migration lands", async () => {
    const builder: Record<string, unknown> = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: async () => ({
        data: { id: "default", data_json: { calorieGoal: 9999 } },
        error: { message: "column widget_profile.profile does not exist" },
      }),
    };
    expect(await storeFor({ from: vi.fn(() => builder) }).getWidgetProfile("me")).toBeNull();
  });

  it("reads and writes only the owner's widget profile row", async () => {
    const { client, calls, upserts } = widgetClient({
      widget_profile: [{ id: "default", profile: "me", data_json: { calorieGoal: 1500 }, updated_at: UPDATED }],
    });
    const store = storeFor(client);
    expect(await store.getWidgetProfile("me")).toMatchObject({ profile: "me", data: { calorieGoal: 1500 } });
    expect(await store.getWidgetProfile("her")).toBeNull();
    expect(calls.map((call) => call.filters.find(([column]) => column === "profile")?.[1]))
      .toEqual(["me", "her"]);
    await store.putWidgetProfile("her", { calorieGoal: 2500 });
    expect(upserts).toHaveLength(1);
    expect(upserts[0]).toMatchObject({ id: "default", profile: "her", data_json: { calorieGoal: 2500 } });
  });
});
