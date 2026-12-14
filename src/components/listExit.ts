/** Keeps removed rows mounted for one short exit so they can collapse away.
 *  The live state changes immediately; this only holds a visual copy of a row
 *  that has already gone from the store (never a second save/delete). */

import { useEffect, useRef, useState } from "react";
import { MOTION_MS, useReducedMotion } from "../lib/motion";

export interface ExitingEntry<T> {
  item: T;
  /** The next surviving row when it disappeared, so it collapses in place. */
  afterId: string | null;
}

export interface RenderedEntry<T> {
  item: T;
  exiting: boolean;
  /** True only for the first painted frames of a row that was just added, so
   *  fresh rows can start collapsed while rows already on screen keep their
   *  height (a blanket rule would fold every row on page mount). */
  entering: boolean;
}

/** Pure merge of live items and still-collapsing ones, preserving row order. */
export function mergeExiting<T extends { id: string }>(
  items: T[],
  exiting: ExitingEntry<T>[],
  entering: ReadonlySet<string> = new Set(),
): RenderedEntry<T>[] {
  const merged: RenderedEntry<T>[] = items.map((item) => ({
    item,
    exiting: false,
    entering: entering.has(item.id),
  }));
  for (const entry of exiting) {
    if (items.some((item) => item.id === entry.item.id)) continue;
    const at = entry.afterId ? merged.findIndex((row) => row.item.id === entry.afterId) : -1;
    merged.splice(at < 0 ? merged.length : at, 0, { item: entry.item, exiting: true, entering: false });
  }
  return merged;
}

/** Track a keyed list and expose rows plus the ones that are animating out,
 *  and the fresh ones that should animate in. Depend on the id list, not the
 *  array identity, so derived lists are safe. */
export function useListExit<T extends { id: string }>(items: T[], exitMs = MOTION_MS.base): RenderedEntry<T>[] {
  const reduced = useReducedMotion();
  const key = items.map((item) => item.id).join("\u0000");
  const latest = useRef(items);
  latest.current = items;
  const previous = useRef(items);
  const seen = useRef<Set<string>>(new Set(items.map((item) => item.id)));
  const [exiting, setExiting] = useState<ExitingEntry<T>[]>([]);
  const [entering, setEntering] = useState<Set<string>>(new Set());
  const timers = useRef<number[]>([]);
  useEffect(
    () => () => {
      timers.current.forEach((timer) => window.clearTimeout(timer));
      timers.current = [];
    },
    [],
  );

  useEffect(() => {
    const before = previous.current;
    previous.current = latest.current;
    const gone = before
      .map((item, index) => {
        const after = before.slice(index + 1).find((next) => latest.current.some((current) => current.id === next.id));
        return { item, afterId: after?.id ?? null };
      })
      .filter(({ item }) => !latest.current.some((current) => current.id === item.id));
    if (gone.length === 0) return;

    setExiting((current) => [
      ...current.filter((entry) => !gone.some((g) => g.item.id === entry.item.id)),
      ...gone,
    ]);
    const timer = window.setTimeout(() => {
      // Drop the handle once it fires; otherwise every past exit stays in the
      // array for the lifetime of the list and is cleared again on unmount.
      timers.current = timers.current.filter((t) => t !== timer);
      setExiting((current) => current.filter((entry) => !gone.some((g) => g.item.id === entry.item.id)));
    }, reduced ? 0 : exitMs);
    timers.current.push(timer);
    // `reduced` is reactive so an OS change mid-exit drops the collapsed row now.
  }, [key, exitMs, reduced]);

  // Fresh rows are flagged for exactly two frames (the first painted one plus
  // the one that removes the flag), then the caller's transition grows them in.
  useEffect(() => {
    const fresh = latest.current.filter((item) => !seen.current.has(item.id)).map((item) => item.id);
    seen.current = new Set(latest.current.map((item) => item.id));
    if (!fresh.length || reduced) return;
    setEntering(new Set(fresh));
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setEntering(new Set()));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reduced]);

  return mergeExiting(latest.current, exiting, entering);
}
