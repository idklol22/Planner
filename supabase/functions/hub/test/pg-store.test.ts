import { describe, expect, it, vi } from "vitest";

// pg-store.ts is Deno-only and @supabase/supabase-js is not installed in this
// workspace. A virtual module keeps the Postgres store's completion path under
// test without adding a package or deploying anything.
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
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    maybeSingle: vi.fn(async () => ({ data: { ...row, ...(patch ?? {}) }, error: null })),
    update: vi.fn((value: Record<string, unknown>) => {
      patch = value;
      return builder;
    }),
  };
  const client = { from: vi.fn(() => builder) };
  return { client, patch: () => patch, builder };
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
    const task = (id: string, categoryId: string | null): Row => ({
      id, profile: "her", category_id: categoryId, date: "2026-11-30", order: 0,
      title: id, deleted_at: null,
    });
    const goal = (id: string, scope: string | null): Row => ({
      id, profile: "her", scope_category_id: scope, deleted_at: null,
    });
    return {
      category: [
        cat("her-shared", "her", 1),
        cat("her-private", "her", 0),
        cat("her-archived", "her", 1, 1),
        cat("me-shared", "me", 1),
      ],
      task: [task("t-shared", "her-shared"), task("t-private", "her-private"), task("t-loose", null)],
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
});

describe("PgStore.completeCommand", () => {
  it("strips stored note photos on successful completion", async () => {
    const { client, patch } = fakeClient("harness.note");
    const result = await storeFor(client).completeCommand("cmd-1", "done", { ok: true });

    expect(patch()).toMatchObject({
      status: "done",
      payload_json: { markdown: "![photo](photo-removed)", title: "Note" },
    });
    expect(result?.status).toBe("done");
    expect(result?.payload).toEqual({ markdown: "![photo](photo-removed)", title: "Note" });
  });

  it("keeps stored note photos on failure", async () => {
    const { client, patch } = fakeClient("harness.note");
    await storeFor(client).completeCommand("cmd-1", "failed", { error: "busy" });

    expect(patch()).toMatchObject({ status: "failed" });
    expect(patch()).not.toHaveProperty("payload_json");
  });

  it("does not touch the payload of other command types", async () => {
    const { client, patch } = fakeClient("other.task");
    await storeFor(client).completeCommand("cmd-1", "done", { ok: true });

    expect(patch()).toMatchObject({ status: "done" });
    expect(patch()).not.toHaveProperty("payload_json");
  });
});
