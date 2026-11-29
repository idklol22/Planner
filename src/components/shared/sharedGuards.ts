/** Small pure guards behind the shared view. They live in a .ts module so the
 *  component behaviour can be tested in the repo's node-only vitest suite. */

import type { ISODate } from "../../domain/dates";
import { isSharedCategory, type SharedCategory } from "../../shared/model";

export type RequestOutcome = "current" | "superseded" | "aborted";

export interface LoadRequest {
  id: number;
  signal: AbortSignal;
  /** True once a newer request has started or the sequence was aborted. */
  isStale(): boolean;
  /** Why this request is no longer usable: a newer one took over, or the
   *  sequence was torn down. A caller must not report a superseded request as
   *  a failed one. */
  outcome(): RequestOutcome;
}

/** Monotonic request ids plus one AbortController per in-flight load. Stale
 *  responses are dropped; aborting on unmount or a client change also marks
 *  every outstanding request stale. */
export function createRequestSequencer() {
  let latest = 0;
  const active = new Set<AbortController>();
  return {
    start(): LoadRequest {
      const id = ++latest;
      const controller = new AbortController();
      active.add(controller);
      const outcome = (): RequestOutcome =>
        id !== latest ? "superseded" : controller.signal.aborted ? "aborted" : "current";
      return {
        id,
        signal: controller.signal,
        isStale: () => outcome() !== "current",
        outcome,
      };
    },
    abortAll(): void {
      for (const controller of active) controller.abort();
      active.clear();
    },
  };
}

/** A category filter that vanished (deleted, archived or newly private) would
 *  leave an empty task list with no way to tell why. Drop it on the next load. */
export function validSharedFilter(
  filter: string | null,
  categories: readonly SharedCategory[],
): string | null {
  if (!filter) return null;
  const found = categories.find((category) => category.id === filter);
  return found && isSharedCategory(found) ? filter : null;
}

/** Hub errors are often raw `fetch failed`/HTTP strings. Show a plain-language
 *  cause; keep the original detail in the console only. */
export function friendlyHubError(cause: unknown): string {
  const raw = cause instanceof Error ? cause.message : String(cause);
  if (typeof console !== "undefined") console.warn("Hub request failed:", cause);
  if (/401|403|unauthori[sz]ed|forbidden|token/i.test(raw)) {
    return "Hub access was denied. Check the device token in Settings.";
  }
  if (/timeout|timed out|network|fetch|offline|econn|load failed/i.test(raw)) {
    return "Hub is unreachable. Check your connection and try again.";
  }
  if (/\b5\d\d\b|server error|internal error/i.test(raw)) {
    return "The hub is having trouble. Try again in a moment.";
  }
  return "Couldn't reach the hub. Try again.";
}

/** A note that was saved while the user kept typing must not clear the newer
 *  draft. The composer submits trimmed text, so compare trimmed values. */
export function shouldClearDraft(current: string, submitted: string): boolean {
  return current.trim() === submitted.trim();
}

/** After a midnight tick only a view still following today rolls over. Manual
 *  navigation to another date is left exactly where the user put it. */
export function rolledDate(following: boolean, date: ISODate, today: ISODate): ISODate {
  return following ? today : date;
}

/** The app shell owns the selected day. When the ticking date changes, roll it
 *  forward only if it still points at the old today — a date the user navigated
 *  to must survive the midnight boundary untouched. */
export function rollSelectedOnMidnight(oldToday: ISODate, today: ISODate, selected: ISODate): ISODate {
  return selected === oldToday ? today : selected;
}
