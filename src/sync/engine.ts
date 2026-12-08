/** Offline-first sync with the Planner hub. Framework-agnostic: the caller
 *  supplies the local-store seams and decides when to start/stop. */

import type { HubClient, HubOp, PullRow, PullTable } from "../storage/hub";
import {
  type ConflictRecord,
  type ConflictStore,
  LocalConflictStore,
  noteWasPreserved,
  sameRowContent,
} from "./conflicts";
import { isNewerRow, LocalOutbox, type Outbox } from "./queue";

export const PUSH_BATCH_SIZE = 200;
export const RETRY_BASE_MS = 1_000;
export const RETRY_MAX_MS = 60_000;
/** When the hub last synced successfully (shown in Settings). */
export const LAST_SYNC_KEY = "planner.lastSynced.v1";
export const CURSOR_KEY = "planner.cursor.v1";

type SyncClient = Pick<HubClient, "push" | "pull">;

/** The hub's 403 for a row owned by the other profile. */
const isForeignRowError = (error: unknown): boolean =>
  (error as { status?: number } | null)?.status === 403 &&
  /belongs to another profile/.test(String((error as Error).message));
/** A hub row plus the table it came from, kept while investigating a push. */
type SeenRow = { table: PullTable; row: PullRow };

export interface CursorStore {
  get(): number;
  set(cursor: number): void;
}

export interface SyncEngineOptions {
  client: SyncClient;
  getLocal(table: PullTable, id: string): PullRow | null | undefined;
  applyRemote(table: PullTable, row: PullRow): void | Promise<void>;
  cursorStore: CursorStore;
  /** Defaults to a localStorage-backed outbox. */
  outbox?: Outbox;
  /** Where rejected rows are copied before the next pull replaces them. */
  conflicts?: ConflictStore;
  /** Called at most once per sync with the rows that were not saved and
   *  whether any local copy of them actually made it to storage. */
  onConflicts?(records: ConflictRecord[], copyKept: boolean): void;
}

/** Ready-made browser cursor store; any { get, set } object works too. */
export function localCursorStore(key = CURSOR_KEY): CursorStore {
  return {
    get() {
      const raw = localStorage.getItem(key);
      const value = raw === null ? 0 : Number(raw);
      return Number.isFinite(value) ? value : 0;
    },
    set(cursor) {
      localStorage.setItem(key, String(cursor));
    },
  };
}

export class SyncEngine {
  readonly outbox: Outbox;
  private readonly conflicts: ConflictStore;

  private interval: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private failures = 0;
  /** Serialises push/pull/syncNow so overlapping triggers cannot interleave. */
  private chain: Promise<unknown> = Promise.resolve();
  /** Bumped by stop(). A response that arrives for an older generation (e.g.
   *  after a hub token change tore the controller down) must write nothing: in
   *  particular it must not advance CURSOR_KEY against the new identity. */
  private generation = 0;
  /** stop() is permanent until start(). A trigger that kept a reference to a
   *  stopped engine (a pending debounced push, for example) must not send the
   *  next identity's outbox through this engine's old hub client. */
  private stopped = false;

  private isCurrent(generation: number): boolean {
    return !this.stopped && generation === this.generation;
  }

  private readonly onOnline = () => {
    void this.syncNow().catch(() => {});
  };

  private readonly onVisible = () => {
    if (typeof document === "undefined" || document.visibilityState !== "hidden") {
      void this.syncNow().catch(() => {});
    }
  };

  constructor(private readonly options: SyncEngineOptions) {
    this.outbox = options.outbox ?? new LocalOutbox();
    this.conflicts = options.conflicts ?? new LocalConflictStore();
  }

  /** Drain the outbox in batches of 200. Failures keep the ops and retry with
   *  exponential backoff; the promise resolves either way so background calls
   *  never produce unhandled rejections. */
  push(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    // Capture the generation at *call* time: stop() may happen before the
    // exclusive chain gets round to running this task.
    const generation = this.generation;
    return this.exclusive(() => {
      if (!this.isCurrent(generation)) return Promise.resolve();
      return this.runPush(generation);
    });
  }

  /** Walk /sync until `more` is false, applying last-write-wins rows and
   *  persisting the cursor after every page. */
  pull(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    const generation = this.generation;
    return this.exclusive(async () => {
      if (!this.isCurrent(generation)) return;
      await this.doPull(undefined, undefined, generation);
    });
  }

  syncNow(): Promise<void> {
    if (this.stopped) return Promise.resolve();
    const generation = this.generation;
    return this.exclusive(async () => {
      if (!this.isCurrent(generation)) return;
      await this.runPush(generation);
      if (!this.isCurrent(generation)) return;
      await this.doPull(undefined, undefined, generation);
    });
  }

  /** Periodic sync plus `online` and tab-visibility triggers. Re-enables
   *  push/pull/syncNow after a stop(); without start() a stopped engine is
   *  inert for the rest of its lifetime. */
  start(intervalMs: number): void {
    this.stop();
    this.stopped = false;
    this.interval = setInterval(() => {
      void this.syncNow().catch(() => {});
    }, intervalMs);
    if (typeof window !== "undefined") {
      window.addEventListener("online", this.onOnline);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", this.onVisible);
    }
  }

  /** Re-arm after stop() WITHOUT the engine's own interval or listeners, for a
   *  caller (the controller) that already drives periodic sync through
   *  syncNow(). Without this a stopped engine stays inert. */
  resume(): void {
    this.stopped = false;
  }

  stop(): void {
    // Permanent until start(): anything that still holds this engine (a stale
    // debounce timer, a retry) can no longer push or pull on any identity.
    this.stopped = true;
    // Invalidate everything already in flight. The responses may still arrive,
    // but the checks below make them no-ops rather than late writes.
    this.generation += 1;
    if (this.interval !== null) {
      clearInterval(this.interval);
      this.interval = null;
    }
    this.clearBackoff();
    if (typeof window !== "undefined") {
      window.removeEventListener("online", this.onOnline);
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.onVisible);
    }
  }

  private exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.chain.then(fn, fn);
    this.chain = result.then(() => undefined, () => undefined);
    return result;
  }

  /** Report once per sync, however many batches were affected. */
  private async runPush(generation: number): Promise<void> {
    const lost: ConflictRecord[] = [];
    const copies = { kept: true };
    await this.doPush(lost, copies, generation);
    if (!this.isCurrent(generation)) return;
    if (lost.length > 0) {
      try {
        this.options.onConflicts?.(lost, copies.kept);
      } catch {
        // A broken notification must not fail the sync itself.
      }
    }
  }

  /** Drain the outbox in batches of 200. Failures keep the ops and retry with
   *  exponential backoff; the promise resolves either way so background calls
   *  never produce unhandled rejections. */
  private async doPush(
    lost: ConflictRecord[],
    copies: { kept: boolean },
    generation: number,
  ): Promise<void> {
    try {
      for (;;) {
        if (!this.isCurrent(generation)) return;
        const batch = this.outbox.pending(PUSH_BATCH_SIZE);
        if (batch.length === 0) break;
        let result;
        try {
          result = await this.options.client.push(batch);
        } catch (error) {
          if (!isForeignRowError(error)) throw error;
          await this.pushOneByOne(batch, lost, copies, generation);
          continue;
        }
        // The engine may have been stopped while the push was in flight. The
        // ops belonged to the old identity; leave them untouched and do not
        // ack, investigate or retry on its behalf.
        if (!this.isCurrent(generation)) return;
        // A rejected row must not replay forever: ack it, then resolve it from
        // the hub's current rows and keep a local copy of the losing version.
        this.outbox.ack(batch);
        if (result.applied < batch.length) await this.investigate(batch, lost, copies, generation);
        if (!this.isCurrent(generation)) return;
      }
      if (this.isCurrent(generation)) this.clearBackoff();
    } catch {
      if (this.isCurrent(generation)) this.scheduleRetry();
    }
  }

  /** The hub rejects a whole batch that touches the other person's row (left
   *  behind after a token change). Send the ops singly so that row is set aside
   *  with a copy instead of blocking every later upload. */
  private async pushOneByOne(
    batch: HubOp[],
    lost: ConflictRecord[],
    copies: { kept: boolean },
    generation: number,
  ): Promise<void> {
    for (const op of batch) {
      try {
        await this.options.client.push([op]);
      } catch (error) {
        if (!isForeignRowError(error)) throw error;
        if (!this.isCurrent(generation)) return;
        const at = new Date().toISOString();
        const record: ConflictRecord = { table: op.table, row: op.row, savedAt: at, reason: "unconfirmed" };
        if (!this.conflicts.save([record], at)) copies.kept = false;
        lost.push(record);
      }
      if (!this.isCurrent(generation)) return;
      this.outbox.ack([op]);
    }
  }

  /** The hub only reports how many ops it applied. Read the rows back so a
   *  genuine last-write-wins loss is told apart from a harmless repeat. */
  private async investigate(
    sent: HubOp[],
    lost: ConflictRecord[],
    copies: { kept: boolean },
    generation: number,
  ): Promise<void> {
    const wanted = new Map<string, HubOp>();
    for (const op of sent) wanted.set(`${op.table}:${op.row.id}`, op);
    const found = new Map<string, SeenRow>();
    try {
      // Also converges local data to the hub copy and advances the cursor, so
      // the next pull does not silently replace anything behind our back.
      await this.doPull(found, new Set(wanted.keys()), generation);
    } catch {
      // Fall back to the scan below.
    }
    if (!this.isCurrent(generation)) return;
    if (found.size < wanted.size) {
      // The winning hub write may predate our cursor; read once from the start.
      try {
        await this.scanFromStart(new Set(wanted.keys()), found, generation);
      } catch {
        // Keep an unconfirmed copy rather than guessing which row won.
      }
    }
    if (!this.isCurrent(generation)) return;
    // Rows found by the from-the-start scan predate the cursor, so apply them
    // here too. The `isNewerRow` guard makes this a no-op for rows doPull
    // already applied.
    try {
      for (const { table, row } of found.values()) {
        if (!this.isCurrent(generation)) return;
        if (isNewerRow(row, this.options.getLocal(table, row.id))) {
          await this.options.applyRemote(table, row);
        }
      }
    } catch {
      // The rejected row is already copied below; do not replay the batch.
    }
    if (!this.isCurrent(generation)) return;

    const at = new Date().toISOString();
    const records: ConflictRecord[] = [];
    for (const [key, op] of wanted) {
      const hubRow = found.get(key)?.row;
      if (!hubRow) {
        // The count says something lost, but we cannot identify the winner.
        records.push({ table: op.table, row: op.row, savedAt: at, reason: "unconfirmed" });
      } else if (isNewerRow(hubRow, op.row) && !sameRowContent(hubRow, op.row)) {
        // The controller may already have merged a newer local note back into
        // the pulled row; then the edit survived and there is no loss to report.
        if (noteWasPreserved(op.row, hubRow, this.options.getLocal(op.table, op.row.id))) continue;
        records.push({ table: op.table, row: op.row, savedAt: at, reason: "superseded" });
      }
      // Otherwise the hub already has this row: a repeat, not a conflict.
    }
    if (records.length === 0) return;
    if (!this.conflicts.save(records, at)) copies.kept = false;
    lost.push(...records);
  }

  /** Read-only page walk for rows written before our cursor. The guard against
   *  a non-advancing cursor keeps this from looping forever. */
  private async scanFromStart(
    keys: Set<string>,
    found: Map<string, SeenRow>,
    generation: number,
  ): Promise<void> {
    let since = 0;
    for (;;) {
      if (!this.isCurrent(generation)) return;
      const page = await this.options.client.pull(since);
      if (!this.isCurrent(generation)) return;
      for (const { table, row } of page.changes) {
        const key = `${table}:${row.id}`;
        if (keys.has(key) && !found.has(key)) found.set(key, { table, row });
      }
      if (!page.more || page.cursor <= since) break;
      since = page.cursor;
    }
  }

  private scheduleRetry(): void {
    this.failures += 1;
    if (this.retry !== null) return;
    const delay = Math.min(
      RETRY_BASE_MS * 2 ** (this.failures - 1),
      RETRY_MAX_MS,
    );
    this.retry = setTimeout(() => {
      this.retry = null;
      void this.push().catch(() => {});
    }, delay);
  }

  private clearBackoff(): void {
    this.failures = 0;
    if (this.retry !== null) {
      clearTimeout(this.retry);
      this.retry = null;
    }
  }

  /** `collect` / `only` let a push investigation see the hub's rows without a
   *  second request; normal pulls apply them as before. */
  private async doPull(
    collect?: Map<string, SeenRow>,
    only?: Set<string>,
    generation = this.generation,
  ): Promise<boolean> {
    try {
      let since = this.options.cursorStore.get();
      for (;;) {
        if (!this.isCurrent(generation)) return false;
        const previous = since;
        const page = await this.options.client.pull(since);
        // A pull answered after stop() belongs to the old hub identity. Its
        // rows and cursor must never be applied to the new one.
        if (!this.isCurrent(generation)) return false;
        for (const { table, row } of page.changes) {
          const key = `${table}:${row.id}`;
          if (collect && (!only || only.has(key))) collect.set(key, { table, row });
          if (isNewerRow(row, this.options.getLocal(table, row.id))) {
            await this.options.applyRemote(table, row);
            if (!this.isCurrent(generation)) return false;
          }
        }
        if (page.cursor > previous) {
          since = page.cursor;
          this.options.cursorStore.set(since);
        }
        // A non-advancing cursor with `more` set would loop forever.
        if (!page.more || page.cursor <= previous) break;
      }
      return this.isCurrent(generation);
    } catch {
      // Keep the last good cursor; the next sync re-fetches this page.
      return false;
    }
  }
}
