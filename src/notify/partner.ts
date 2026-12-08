/** Notices when the other person completes a task.
 *
 *  A diff of two snapshots of the other profile's shared view yields the
 *  completions to announce. The queue holds them until a notice can be shown:
 *  at most one per 2 hours, so the first completion is announced right away
 *  (when the throttle allows) and everything that arrives while the throttle
 *  holds batches into a single deferred notice. A task id is announced at
 *  most once — an undo followed by a redo still counts as one completion.
 *  Messages always name the other person through profileLabel(): never the
 *  words "me" or "her". */

import { otherProfile, profileLabel } from "../shared/model";
import type { SharedProfile, SharedTask, SharedViewData } from "../shared/model";
import { todayISO } from "../domain/dates";
import type { ISODate } from "../domain/dates";
import type { NotifyMessage } from "./settings";

export const PARTNER_QUEUE_KEY = "planner.notify.partner.v1";

/** At most one partner notice per 2 hours. */
export const PARTNER_THROTTLE_MS = 2 * 60 * 60 * 1000;

/** Announced ids kept for dedupe; the oldest fall off so storage stays small. */
const NOTIFIED_CAP = 500;

/** A partner body names at most 2 titles; the rest becomes "and N more". */
const PARTNER_MAX_NAMES = 2;

/** One completion to announce. Any row with an id and a title qualifies, so
 *  the tasks `newlyDone` returns can be queued as they are. */
export interface PartnerDone {
  id: string;
  title: string;
}

export interface PartnerQueueItem {
  id: string;
  title: string;
  /** ISO time the completion entered the queue. */
  addedAt: string;
}

export interface PartnerQueueState {
  items: PartnerQueueItem[];
  /** ISO time the last partner notice was shown; null = never. */
  lastShownAt: string | null;
  /** Task ids already announced: the same id never notifies twice. */
  notified: string[];
}

/** localStorage-like persistence, injectable so tests (and any other store)
 *  can supply memory instead. */
export interface PartnerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const NO_STORAGE: PartnerStorage = { getItem: () => null, setItem: () => {} };

function globalStorage(): PartnerStorage {
  try {
    return localStorage;
  } catch {
    return NO_STORAGE; // no storage at all (node, blocked): session-only queue
  }
}

/** The tasks of the other profile that became done between two snapshots of
 *  their shared view: done now, live, dated `today`, and not already done
 *  before. Rows missing from the previous snapshot count as not done before —
 *  a task created and completed between two pulls still happened. Subtasks
 *  are left out: the partner view and the reminders only show top-level
 *  tasks, so a notice must not name something nobody can see. Day order: `order`, then id. */
export function newlyDone(
  prevSnapshot: SharedViewData,
  nextSnapshot: SharedViewData,
  today: ISODate = todayISO(),
): SharedTask[] {
  const before = new Map(prevSnapshot.tasks.map((task) => [task.id, task]));
  return nextSnapshot.tasks
    .filter(
      (task) =>
        task.done === true &&
        !task.deletedAt &&
        !task.archivedAt &&
        !task.parentId &&
        task.date === today &&
        before.get(task.id)?.done !== true,
    )
    .sort(
      (a, b) => (a.order ?? 0) - (b.order ?? 0) || String(a.id).localeCompare(String(b.id)),
    );
}

function partnerMessage(items: PartnerQueueItem[], label: string): NotifyMessage {
  const shown = items.slice(0, PARTNER_MAX_NAMES).map((item) => item.title);
  const more = items.length - shown.length;
  const list = more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(", ");
  return { title: `${label} did a task`, body: `${label} did: ${list}` };
}

function freshQueueState(): PartnerQueueState {
  return { items: [], lastShownAt: null, notified: [] };
}

/** Only well-formed entries survive a damaged payload; a bad value costs that
 *  entry, never the whole queue. */
function reviveQueueState(value: unknown): PartnerQueueState {
  const source =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : {};
  const notified: string[] = Array.isArray(source.notified)
    ? source.notified.filter((id): id is string => typeof id === "string")
    : [];
  const seen = new Set(notified);
  const items: PartnerQueueItem[] = [];
  if (Array.isArray(source.items)) {
    for (const entry of source.items) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      if (typeof item.id !== "string" || typeof item.title !== "string") continue;
      if (typeof item.addedAt !== "string" || !Number.isFinite(Date.parse(item.addedAt))) continue;
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push({ id: item.id, title: item.title, addedAt: item.addedAt });
    }
  }
  const lastShownAt =
    typeof source.lastShownAt === "string" && Number.isFinite(Date.parse(source.lastShownAt))
      ? source.lastShownAt
      : null;
  return { items, lastShownAt, notified };
}

function loadQueueState(storage: PartnerStorage): PartnerQueueState {
  const raw = storage.getItem(PARTNER_QUEUE_KEY);
  if (raw === null) return freshQueueState();
  try {
    return reviveQueueState(JSON.parse(raw));
  } catch {
    return freshQueueState(); // corrupt: start over, never throw
  }
}

/** The deferred partner notice, persisted under `planner.notify.partner.v1`.
 *  Pure logic, injected clock: every method takes its timestamps. */
export class PartnerQueue {
  /** The name the notices use: always the other person's label, never "me". */
  private readonly label: string;
  private readonly storage: PartnerStorage;
  private state: PartnerQueueState;

  /** `profile` is the profile receiving the notices; the messages name the
   *  other person (profileLabel(other)). */
  constructor(profile: SharedProfile, storage: PartnerStorage = globalStorage()) {
    this.label = profileLabel(otherProfile(profile));
    this.storage = storage;
    this.state = loadQueueState(storage);
  }

  /** Queues completions, skipping ids already queued or already announced.
   *  Returns how many were queued. */
  add(items: PartnerDone[], now: Date): number {
    const known = new Set([
      ...this.state.notified,
      ...this.state.items.map((item) => item.id),
    ]);
    const fresh: PartnerQueueItem[] = [];
    for (const item of items) {
      if (known.has(item.id)) continue;
      known.add(item.id);
      fresh.push({ id: item.id, title: item.title, addedAt: now.toISOString() });
    }
    if (fresh.length === 0) return 0;
    this.state = { ...this.state, items: [...this.state.items, ...fresh] };
    this.persist();
    return fresh.length;
  }

  /** The persisted state, for handing to the background runner. */
  exportState(): PartnerQueueState {
    return { ...this.state, items: [...this.state.items], notified: [...this.state.notified] };
  }

  /** Merges what the background runner knows (it may have announced things
   *  while the app was closed): announced ids are never announced again, and
   *  the later of the two last-notice times wins. */
  absorb(remote: unknown): void {
    const other = reviveQueueState(remote);
    const notified = [...new Set([...this.state.notified, ...other.notified])].slice(-NOTIFIED_CAP);
    const seen = new Set(notified);
    const items: PartnerQueueItem[] = [];
    for (const item of [...this.state.items, ...other.items]) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
    const a = this.state.lastShownAt;
    const b = other.lastShownAt;
    const lastShownAt = a && b ? (Date.parse(a) >= Date.parse(b) ? a : b) : (a ?? b);
    this.state = { items, lastShownAt, notified };
    this.persist();
  }

  /** What a notice would say if the queue were flushed now, without flushing
   *  it. Used to schedule the deferred (batched) notice; null when empty. */
  peek(): NotifyMessage | null {
    return this.state.items.length === 0 ? null : partnerMessage(this.state.items, this.label);
  }

  /** The one notice due right now, or null while the queue is empty or less
   *  than 2 hours have passed since the last notice. Returning a message
   *  clears the queue and re-arms the 2 hour throttle. */
  due(now: Date): NotifyMessage | null {
    const { items, lastShownAt } = this.state;
    if (items.length === 0) return null;
    if (lastShownAt !== null) {
      const elapsed = now.getTime() - Date.parse(lastShownAt);
      // elapsed < 0 means the device clock went backwards; do not stay muted
      // for longer than one window because of it.
      if (elapsed >= 0 && elapsed < PARTNER_THROTTLE_MS) return null;
    }
    const message = partnerMessage(items, this.label);
    this.state = {
      items: [],
      lastShownAt: now.toISOString(),
      notified: [...this.state.notified, ...items.map((item) => item.id)].slice(-NOTIFIED_CAP),
    };
    this.persist();
    return message;
  }

  /** When the queued completions can next be announced: the 2 hour mark of
   *  the last notice, clamped to now. Null when nothing is queued. */
  nextDueAt(now: Date = new Date()): Date | null {
    if (this.state.items.length === 0) return null;
    if (this.state.lastShownAt === null) return new Date(now.getTime());
    const at = Date.parse(this.state.lastShownAt) + PARTNER_THROTTLE_MS;
    const clockBack = at - now.getTime() > PARTNER_THROTTLE_MS; // matches due()
    return at > now.getTime() && !clockBack ? new Date(at) : new Date(now.getTime());
  }

  private persist(): void {
    try {
      this.storage.setItem(PARTNER_QUEUE_KEY, JSON.stringify(this.state));
    } catch {
      // storage blocked: the queue still works for this session
    }
  }
}
