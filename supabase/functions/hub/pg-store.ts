// HubStore + FileStore on Supabase (Postgres via supabase-js, blobs in Storage). Deno only.
// Thin by design: routing/validation live in ./lib/logic.ts.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  ByteRange, CategoryRow, CommandInput, CommandRow, CommandStatus, Device, EventInput, EventResult,
  EventsResult, FileMeta, FileObject, FileStore, GoalRow, HealthRow, HubOp, HubStore, MealRow,
  SharedNote, SharedView, SyncChange, SyncResult, SyncRow, SyncTable, TaskRow, UpsertResult,
  WidgetProfile,
} from "./lib/db.ts";
import { isOwnedTable, ownerProfile, OwnershipError } from "./lib/db.ts";
import { redactCommandPayload, shouldRedactCommand } from "./lib/command-payload.ts";
import { compareUpdatedAt, normalize } from "./lib/logic.ts";
import { mergeHealthPush, type HealthPushRow } from "./lib/widget.ts";

export function createServiceClient(url: string, key: string): SupabaseClient {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

type Kind = "s" | "n" | "b" | "j";
// [camelCase API field, snake_case column, kind]; b = boolean stored as 0/1, j = jsonb
const COLUMNS: Record<SyncTable, Array<[string, string, Kind]>> = {
  category: [["id","id","s"],["name","name","s"],["color","color","s"],["icon","icon","s"],["order","order","n"],["linkedSubjectId","linked_subject_id","s"],["archived","archived","b"],["profile","profile","s"],["shared","shared","b"],["createdAt","created_at","s"],["updatedAt","updated_at","s"],["deletedAt","deleted_at","s"]],
  task: [["id","id","s"],["title","title","s"],["date","date","s"],["categoryId","category_id","s"],["parentId","parent_id","s"],["seriesId","series_id","s"],["order","order","n"],["done","done","b"],["completedAt","completed_at","s"],["time","time","s"],["durationMin","duration_min","n"],["rrule","rrule","s"],["deadline","deadline","b"],["kind","kind","s"],["note","note_json","j"],["profile","profile","s"],["createdAt","created_at","s"],["updatedAt","updated_at","s"],["deletedAt","deleted_at","s"],["archivedAt","archived_at","s"]],
  goal: [["id","id","s"],["period","period","s"],["metric","metric","s"],["target","target","n"],["scopeCategoryId","scope_category_id","s"],["profile","profile","s"],["updatedAt","updated_at","s"],["deletedAt","deleted_at","s"]],
  message: [["id","id","s"],["subjectId","subject_id","s"],["topicId","topic_id","s"],["sender","sender","s"],["text","text","s"],["attachments","attachments_json","j"],["createdAt","created_at","s"],["updatedAt","updated_at","s"],["deliveredAt","delivered_at","s"],["deletedAt","deleted_at","s"]],
  meal: [["id","id","s"],["date","date","s"],["slot","slot","s"],["label","label","s"],["kcal","kcal","n"],["protein","protein","n"],["updatedAt","updated_at","s"],["deletedAt","deleted_at","s"],["createdAt","created_at","s"]],
  health: [["id","id","s"],["date","date","s"],["activeKcal","active_kcal","n"],["steps","steps","n"],["exerciseMin","exercise_min","n"],["distanceKm","distance_km","n"],["sleepHours","sleep_hours","n"],["restingHr","resting_hr","n"],["workouts","workouts_json","j"],["source","source","s"],["updatedAt","updated_at","s"],["deletedAt","deleted_at","s"]],
  h_subject: [["id","id","s"],["name","name","s"],["color","color","s"],["order","order","n"],["updatedAt","updated_at","s"],["deletedAt","deleted_at","s"]],
  h_topic: [["id","id","s"],["subjectId","subject_id","s"],["name","name","s"],["order","order","n"],["updatedAt","updated_at","s"],["deletedAt","deleted_at","s"]],
  h_material: [["id","id","s"],["subjectId","subject_id","s"],["topicId","topic_id","s"],["fileName","file_name","s"],["title","title","s"],["kind","kind","s"],["sha256","sha256","s"],["pageCount","page_count","n"],["lecture","lecture","s"],["date","date","s"],["addedAt","added_at","s"],["updatedAt","updated_at","s"],["deletedAt","deleted_at","s"]],
  h_deadline: [["id","id","s"],["subjectId","subject_id","s"],["topicId","topic_id","s"],["title","title","s"],["due","due","s"],["kind","kind","s"],["done","done","b"],["updatedAt","updated_at","s"],["deletedAt","deleted_at","s"]],
};

function toDb(table: SyncTable, row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [camel, col, kind] of COLUMNS[table]) {
    const v = row[camel];
    if (v === undefined) continue;
    out[col] = kind === "b" ? (v ? 1 : 0) : v;
  }
  return out;
}

function fromDb(table: SyncTable, rec: Record<string, unknown>): SyncChange["row"] {
  const out: Record<string, unknown> = {};
  for (const [camel, col, kind] of COLUMNS[table]) {
    const v = rec[col] ?? null;
    out[camel] = kind === "b" ? Number(v) === 1 : v;
  }
  return out as unknown as SyncChange["row"];
}

function fail(error: { message: string } | null, what: string): void {
  if (error) throw new Error(`${what}: ${error.message}`);
}

function commandRow(r: Record<string, unknown>): CommandRow {
  return {
    id: String(r.id), profile: ownerProfile(r.profile as string | null),
    type: String(r.type), payload: r.payload_json ?? null,
    status: r.status as CommandStatus,
    claimedBy: (r.claimed_by as string | null) ?? null,
    leaseUntil: (r.lease_until as string | null) ?? null,
    result: r.result_json ?? null,
    createdAt: String(r.created_at), updatedAt: String(r.updated_at),
  };
}

function sharedNoteRow(r: Record<string, unknown>): SharedNote {
  return {
    id: String(r.id), author: String(r.author), target: String(r.target), text: String(r.text),
    createdAt: String(r.created_at), updatedAt: String(r.updated_at),
    deletedAt: r.deleted_at === null || r.deleted_at === undefined ? null : String(r.deleted_at),
  };
}

export class PgStore implements HubStore {
  constructor(private db: SupabaseClient) {}

  async findDeviceByTokenHash(hash: string): Promise<Device | null> {
    const { data, error } = await this.db.from("device").select("id, role, profile")
      .eq("token_hash", hash).is("revoked_at", null).maybeSingle();
    fail(error, "device lookup");
    return data ? { id: data.id, role: data.role, profile: (data.profile as string | null) ?? "me" } : null;
  }

  async upsertRows(ops: HubOp[], profile = "me"): Promise<UpsertResult> {
    const owner = ownerProfile(profile);
    // Pass 1: read and authorise EVERY op before the first write. A batch that
    // contains one foreign owned row is rejected whole — no earlier row and no
    // change log entry is left behind.
    const prepared: Array<{
      op: HubOp;
      row: Record<string, unknown>;
      id: string;
      updatedAt: string;
      existing: Record<string, unknown> | null;
    }> = [];
    for (const op of ops) {
      const incoming = normalize(op.row as unknown as Record<string, unknown>);
      // Ownership is decided by the authenticated device, never by the client
      // row: a "her" device cannot write into "me" (or vice versa) by spoofing
      // the field. Other tables have no owner column and are left untouched.
      const row = isOwnedTable(op.table) ? { ...incoming, profile: owner } : incoming;
      const id = String(row.id);
      const updatedAt = String(row.updatedAt);
      // Health needs the whole stored row so a partial push can merge onto it;
      // owned tables need the stored profile to reject a cross-profile rewrite.
      const { data: existing, error: e1 } = await this.db.from(op.table)
        .select("*").eq("id", id).maybeSingle();
      fail(e1, `read ${op.table}`);
      if (isOwnedTable(op.table) && existing && ownerProfile(existing.profile) !== owner) {
        throw new OwnershipError(`${op.table} ${id} belongs to another profile`);
      }
      prepared.push({ op, row, id, updatedAt, existing: existing as Record<string, unknown> | null });
    }

    // Pass 2: the whole batch has been authorised, so apply it.
    const rows: SyncChange[] = [];
    for (const { op, row, id, updatedAt, existing } of prepared) {
      if (existing && compareUpdatedAt(updatedAt, existing.updated_at) < 0) continue;
      // Do the read-merge-write here (not in the router) so the freshest stored
      // row is used at write time and concurrent pushes stay last-write-wins.
      const writeRow = op.table === "health"
        ? (mergeHealthPush(
            existing ? fromDb("health", existing) as unknown as HealthRow : null,
            row as unknown as HealthPushRow,
          ) as unknown as Record<string, unknown>)
        : row;
      const { error: e2 } = await this.db.from(op.table).upsert(toDb(op.table, writeRow));
      fail(e2, `write ${op.table}`);
      const { error: e3 } = await this.db.from("change_log")
        .insert({ table_name: op.table, row_id: id, updated_at: updatedAt });
      fail(e3, "change_log");
      rows.push({ table: op.table, row: writeRow as unknown as SyncChange["row"] });
    }
    return { applied: rows.length, cursor: await this.maxSeq(), rows };
  }

  /** Read-only snapshot of `profile`'s data for the other person's view. */
  async sharedView(profile: string): Promise<SharedView> {
    const { data: categoryRows, error: catError } = await this.db.from("category")
      .select("*").eq("profile", profile).eq("shared", 1)
      .is("deleted_at", null).eq("archived", 0)
      .order("order").order("id");
    fail(catError, "shared categories");
    const categories = (categoryRows ?? []).map((r) =>
      fromDb("category", r) as unknown as CategoryRow
    );
    const categoryIds = categories.map((c) => String(c.id));

    // Uncategorized tasks would leak private notes when a private category
    // exists, so only surface them when every category is shared.
    const { data: privateRows, error: privateError } = await this.db.from("category")
      .select("id").eq("profile", profile).eq("shared", 0)
      .is("deleted_at", null).eq("archived", 0).limit(1);
    fail(privateError, "private categories");
    const includeUncategorized = (privateRows ?? []).length === 0;

    let taskRows: Record<string, unknown>[] = [];
    if (categoryIds.length > 0) {
      const { data, error } = await this.db.from("task").select("*")
        .eq("profile", profile).is("deleted_at", null).is("archived_at", null)
        .in("category_id", categoryIds);
      fail(error, "shared tasks");
      taskRows = data ?? [];
    }
    if (includeUncategorized) {
      const { data, error } = await this.db.from("task").select("*")
        .eq("profile", profile).is("deleted_at", null).is("archived_at", null)
        .is("category_id", null);
      fail(error, "uncategorized tasks");
      taskRows = [...taskRows, ...(data ?? [])];
    }

    let scopedGoals: Record<string, unknown>[] = [];
    if (categoryIds.length > 0) {
      const { data, error } = await this.db.from("goal").select("*")
        .eq("profile", profile).is("deleted_at", null).in("scope_category_id", categoryIds);
      fail(error, "shared goals");
      scopedGoals = data ?? [];
    }
    const { data: generalGoals, error: goalError } = await this.db.from("goal").select("*")
      .eq("profile", profile).is("deleted_at", null).is("scope_category_id", null);
    fail(goalError, "general goals");
    const { data: noteRows, error: noteError } = await this.db.from("shared_note").select("*")
      .eq("target", profile).is("deleted_at", null).order("updated_at");
    fail(noteError, "shared notes");

    const { data: hearts, error: heartError } = await this.db.from("task_heart")
      .select("task_id, author").eq("profile", profile);
    fail(heartError, "shared hearts");
    const authors = new Map((hearts ?? []).map(r => [r.task_id, r.author] as const));

    taskRows.sort((a, b) =>
      String(a.date).localeCompare(String(b.date)) ||
      Number(a.order) - Number(b.order) ||
      String(a.id).localeCompare(String(b.id))
    );
    return {
      categories,
      tasks: taskRows.map((r) => {
        const task = fromDb("task", r) as unknown as TaskRow;
        const author = authors.get(task.id);
        return task.done && author ? { ...task, heartedBy: author } : task;
      }),
      goals: [...scopedGoals, ...(generalGoals ?? [])]
        .map((r) => fromDb("goal", r) as unknown as GoalRow),
      notes: (noteRows ?? []).map((r) => sharedNoteRow(r)),
    };
  }

  async setTaskHeart(taskId: string, author: string, active: boolean): Promise<boolean> {
    const { data, error } = await this.db.rpc("set_task_heart", {
      p_task: taskId, p_author: author, p_active: active,
    });
    fail(error, "react to task");
    return data === true;
  }

  async recordOpen(id: string, profile: string, platform: string): Promise<void> {
    const { error } = await this.db.from("app_open").upsert(
      { id, profile, platform }, { onConflict: "id", ignoreDuplicates: true },
    );
    fail(error, "record app open");
  }

  async addSharedNote(note: SharedNote): Promise<void> {
    const { error } = await this.db.from("shared_note").insert({
      id: note.id, author: note.author, target: note.target, text: note.text,
      created_at: note.createdAt, updated_at: note.updatedAt,
      deleted_at: note.deletedAt ?? null,
    });
    fail(error, "add shared note");
  }

  private async maxSeq(): Promise<number> {
    const { data, error } = await this.db.from("change_log").select("seq")
      .order("seq", { ascending: false }).limit(1);
    fail(error, "cursor");
    return data?.[0] ? Number(data[0].seq) : 0;
  }

  async changesSince(since: number, limit: number, profile = "me"): Promise<SyncResult> {
    const { data, error } = await this.db.from("change_log")
      .select("seq, table_name, row_id").gt("seq", since).order("seq").limit(limit + 1);
    fail(error, "changes");
    const entries = data ?? [];
    const more = entries.length > limit;
    // Page and cursor come from the change log, not from the filtered rows:
    // skipping another profile's entries must not rewind or stall the cursor.
    const page = more ? entries.slice(0, limit) : entries;
    const idsByTable = new Map<SyncTable, string[]>();
    for (const e of page) {
      const t = e.table_name as SyncTable;
      idsByTable.set(t, [...(idsByTable.get(t) ?? []), e.row_id]);
    }
    const current = new Map<string, Record<string, unknown>>();
    for (const [table, ids] of idsByTable) {
      const { data: rows, error: err } = await this.db.from(table).select("*").in("id", ids);
      fail(err, `read ${table}`);
      for (const r of rows ?? []) current.set(`${table}:${r.id}`, r);
    }
    const changes: SyncChange[] = [];
    for (const e of page) {
      const rec = current.get(`${e.table_name}:${e.row_id}`);
      if (!rec) continue;
      const table = e.table_name as SyncTable;
      // Tasks/goals/categories are private to one profile; other tables have
      // no owner column and stay device-independent.
      if (
        (table === "task" || table === "goal" || table === "category") &&
        ownerProfile(rec.profile) !== ownerProfile(profile)
      ) continue;
      changes.push({ table, row: fromDb(table, rec) });
    }
    return { changes, cursor: page.length ? Number(page[page.length - 1].seq) : since, more };
  }

  async insertEvent(input: EventInput): Promise<EventResult> {
    const find = async () => {
      const { data, error } = await this.db.from("event").select("id")
        .eq("idempotency_key", input.idempotencyKey).maybeSingle();
      fail(error, "event lookup");
      return data;
    };
    const existing = await find();
    if (existing) return { id: existing.id, deduplicated: true };
    const { error } = await this.db.from("event").insert({
      id: input.id, type: input.type, source: input.source, origin: input.origin,
      payload_json: input.payload, ts: input.ts, idempotency_key: input.idempotencyKey,
    });
    if (error) {
      if ((error as { code?: string }).code === "23505") {
        const again = await find();
        if (again) return { id: again.id, deduplicated: true };
      }
      fail(error, "event insert");
    }
    return { id: input.id, deduplicated: false };
  }

  async eventsSince(since: number | string, limit: number): Promise<EventsResult> {
    const numeric = typeof since === "number";
    let q = this.db.from("event").select("*");
    q = numeric ? q.gt("seq", since) : q.gt("ts", since);
    const { data, error } = await q.order("seq").limit(limit + 1);
    fail(error, "events");
    const all = data ?? [];
    const more = all.length > limit;
    const page = more ? all.slice(0, limit) : all;
    const last = page[page.length - 1];
    const cursor = last ? (numeric ? Number(last.seq) : String(last.ts)) : since;
    return {
      events: page.map((r) => ({
        id: r.id, type: r.type, source: r.source, origin: r.origin,
        payload: r.payload_json ?? null, ts: r.ts, idempotencyKey: r.idempotency_key,
      })),
      cursor, more,
    };
  }

  async enqueueCommand(profile: string, c: CommandInput): Promise<{ id: string }> {
    const now = new Date().toISOString();
    const { error } = await this.db.from("command").insert({
      id: c.id, profile: ownerProfile(profile), type: c.type, payload_json: c.payload,
      status: "queued", created_at: now, updated_at: now,
    });
    fail(error, "enqueue");
    return { id: c.id };
  }

  async getCommand(id: string, profile: string): Promise<CommandRow | null> {
    const { data, error } = await this.db.from("command").select("*")
      .eq("id", id).eq("profile", ownerProfile(profile)).maybeSingle();
    fail(error, "get command");
    return data ? commandRow(data) : null;
  }

  async claimCommand(profile: string, device: string, leaseSec: number): Promise<CommandRow | null> {
    const { data, error } = await this.db.rpc("claim_command_profile", {
      p_device: device, p_profile: ownerProfile(profile), p_lease_seconds: leaseSec,
    });
    fail(error, "claim");
    const rec = Array.isArray(data) ? data[0] : data;
    return rec && rec.id ? commandRow(rec) : null;
  }

  async completeCommand(
    id: string,
    profile: string,
    status: CommandStatus,
    result: unknown,
  ): Promise<CommandRow | null> {
    // Read first so the stored payload can be stripped on success only, without
    // a migration or an RPC: PostgREST cannot reference another column of the
    // same row inside an update. Failures and retries keep their photos.
    // Both the lookup and the update carry the owner, so another profile gets
    // the same null as a missing id — no existence leak.
    const owner = ownerProfile(profile);
    const { data: existing, error: lookupError } = await this.db.from("command")
      .select("type, payload_json").eq("id", id).eq("profile", owner).maybeSingle();
    fail(lookupError, "complete lookup");
    if (!existing) return null;
    const update: Record<string, unknown> = {
      status, result_json: result, lease_until: null, updated_at: new Date().toISOString(),
    };
    if (shouldRedactCommand(existing.type, status)) {
      update.payload_json = redactCommandPayload(existing.payload_json ?? null);
    }
    const { data, error } = await this.db.from("command")
      .update(update).eq("id", id).eq("profile", owner).select("*").maybeSingle();
    fail(error, "complete");
    return data ? commandRow(data) : null;
  }

  async timedTasks(): Promise<TaskRow[]> {
    const { data, error } = await this.db.from("task").select("*")
      .not("time", "is", null).neq("time", "").is("deleted_at", null)
      .order("date").order("order").order("id");
    fail(error, "timed tasks");
    return (data ?? []).map((r) => fromDb("task", r) as unknown as TaskRow);
  }

  // ── Widget support ────────────────────────────────────────────────────────

  async getSyncRow(table: SyncTable, id: string): Promise<SyncRow | null> {
    const { data, error } = await this.db.from(table).select("*").eq("id", id).maybeSingle();
    fail(error, `get ${table}`);
    return data ? fromDb(table, data) : null;
  }

  async listWidgetTasks(date: string, profile = "me"): Promise<TaskRow[]> {
    const out: TaskRow[] = [];
    const pageSize = 500;
    const owner = ownerProfile(profile);
    // PostgREST caps a single response at 1000 rows; page by range instead.
    while (out.length < 1000) {
      const { data, error } = await this.db.from("task").select("*")
        .eq("profile", owner).is("deleted_at", null).is("archived_at", null)
        .or(`done.eq.0,date.gte.${date}`)
        .order("date").order("order").order("id")
        .range(out.length, out.length + pageSize - 1);
      fail(error, "widget tasks");
      const rows = data ?? [];
      out.push(...rows.map((r) => fromDb("task", r) as unknown as TaskRow));
      if (rows.length < pageSize) break;
    }
    return out.slice(0, 1000);
  }

  async listWidgetCategories(profile = "me"): Promise<CategoryRow[]> {
    // Only the token owner's shared categories may reach the widget; private
    // rows (shared = 0) stay invisible even though they belong to the same user.
    const { data, error } = await this.db.from("category").select("*")
      .eq("profile", ownerProfile(profile)).eq("shared", 1)
      .is("deleted_at", null).eq("archived", 0)
      .order("order").order("id");
    fail(error, "widget categories");
    return (data ?? []).map((r) => fromDb("category", r) as unknown as CategoryRow);
  }

  async listWidgetMeals(date: string): Promise<MealRow[]> {
    const { data, error } = await this.db.from("meal").select("*")
      .eq("date", date).is("deleted_at", null);
    fail(error, "widget meals");
    return (data ?? []).map((r) => fromDb("meal", r) as unknown as MealRow);
  }

  async getWidgetProfile(profile = "me"): Promise<WidgetProfile | null> {
    const owner = ownerProfile(profile);
    const { data, error } = await this.db.from("widget_profile")
      .select("id, profile, data_json, updated_at")
      .eq("id", "default").eq("profile", owner).maybeSingle();
    if (error && /column\s+widget_profile\.profile\s+does not exist/i.test(error.message)) {
      // Transitional guard for a live database that has not yet applied
      // 20261201000001. Never fall back to the old global row: that would
      // expose one person's theme/goal to the other.
      return null;
    }
    fail(error, "widget profile");
    return data
      ? {
          id: String(data.id),
          profile: owner,
          data: (data.data_json ?? {}) as Record<string, unknown>,
          updatedAt: String(data.updated_at),
        }
      : null;
  }

  async putWidgetProfile(profile: string, data: Record<string, unknown>): Promise<void> {
    const owner = ownerProfile(profile);
    const { error } = await this.db.from("widget_profile").upsert({
      id: "default",
      profile: owner,
      data_json: data,
      updated_at: new Date().toISOString(),
    });
    if (error && /column\s+widget_profile\.profile\s+does not exist/i.test(error.message)) {
      throw new Error("apply migration 20261201000001_widget_profile_scope.sql before writing widget profiles");
    }
    fail(error, "widget profile write");
  }

  async replaceWidgetDevice(tokenHash: string, profile = "me"): Promise<void> {
    const now = new Date().toISOString();
    const owner = ownerProfile(profile);
    // Only this person's widget tokens are replaced; the other profile's
    // widget keeps working.
    const { error: revoked } = await this.db.from("device")
      .update({ revoked_at: now }).eq("role", "widget").eq("profile", owner).is("revoked_at", null);
    fail(revoked, "revoke widget devices");
    // A token hash is unique; clear a prior row before inserting the new device.
    const { error: cleared } = await this.db.from("device").delete().eq("token_hash", tokenHash);
    fail(cleared, "clear widget token");
    const { error: created } = await this.db.from("device").insert({
      id: `widget_${crypto.randomUUID()}`,
      name: "widget",
      token_hash: tokenHash,
      role: "widget",
      profile: owner,
      created_at: now,
      revoked_at: null,
    });
    fail(created, "create widget device");
  }
}

export class StorageFileStore implements FileStore {
  constructor(private db: SupabaseClient) {}
  private bucket() { return this.db.storage.from("files"); }

  async head(sha: string): Promise<FileMeta | null> {
    const { data, error } = await this.bucket().list("", { search: sha, limit: 5 });
    fail(error, "file head");
    const hit = data?.find((f) => f.name === sha);
    if (!hit) return null;
    const meta = (hit.metadata ?? {}) as { size?: number; mimetype?: string };
    return { size: Number(meta.size ?? 0), contentType: meta.mimetype ?? "application/octet-stream" };
  }

  async put(sha: string, bytes: ArrayBuffer, contentType: string): Promise<void> {
    if (await this.head(sha)) return;
    const { error } = await this.bucket().upload(sha, bytes, { contentType, upsert: false });
    if (error && !/exists|duplicate/i.test(error.message)) fail(error, "file put");
  }

  async get(sha: string, range?: ByteRange): Promise<FileObject | null> {
    const { data, error } = await this.bucket().download(sha);
    if (error || !data) return null;
    const buf = await data.arrayBuffer();
    return { body: range ? buf.slice(range.start, range.end + 1) : buf };
  }
}
