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

/** Drop one finished exit batch. Entries are matched by identity, never by id:
 *  a row removed, restored and removed again has a NEW exit entry, which an
 *  older timer must not cut short (the second exit would unmount early). */
export function dropExited<T>(
  current: ExitingEntry<T>[],
  gone: readonly ExitingEntry<T>[],
): ExitingEntry<T>[] {
  return current.filter((entry) => !gone.includes(entry));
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
  const [exiting, setExiting] = useState<ExitingEntry<T>[]>([]);
  const [, setTick] = useState(0);
  const timers = useRef<number[]>([]);
  // Fresh rows are known during render, not in an effect: flagging them after
  // paint would show one full-height frame, then collapse, then grow.
  const enterState = useRef<{ signature: string; ids: Set<string>; entering: Set<string> }>({
    signature: "\u0000initial",
    ids: new Set(),
    entering: new Set(),
  });
  if (key !== enterState.current.signature) {
    // The very first layout is not "new": existing rows must not animate just
    // because the screen mounted (a day change remounts the whole list).
    const first = enterState.current.signature === "\u0000initial";
    const fresh = first || reduced
      ? []
      : items.filter((item) => !enterState.current.ids.has(item.id)).map((item) => item.id);
    enterState.current = { signature: key, ids: new Set(items.map((item) => item.id)), entering: new Set(fresh) };
  }
  // An OS reduced-motion change mid-enter drops the pending grow immediately.
  if (reduced && enterState.current.entering.size) enterState.current.entering = new Set();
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
      // By identity: this batch only, so a newer exit for the same id survives.
      setExiting((current) => dropExited(current, gone));
    }, reduced ? 0 : exitMs);
    timers.current.push(timer);
    // `reduced` is reactive so an OS change mid-exit drops the collapsed row now.
  }, [key, exitMs, reduced]);

  // The flag lives exactly two frames (the first painted one plus the one that
  // removes it), then the caller's transition grows the row in. Keyed by the
  // batch, so an unrelated re-render cannot keep resetting the two frames.
  const enteringKey = [...enterState.current.entering].join("\u0000");
  useEffect(() => {
    if (!enteringKey) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        enterState.current.entering = new Set();
        setTick((n) => n + 1);
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [enteringKey]);

  return mergeExiting(latest.current, exiting, enterState.current.entering);
}
