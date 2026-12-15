/** Small React helpers for the day list. All exits go through `usePresence`
 *  from src/lib/motion.ts, and every JavaScript timing uses the same tokens. */
import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, type ReactNode } from "react";
import { mergeMotionRows, type MotionRowData } from "../domain/daySections";
import {
  MOTION_EASE,
  MOTION_MS,
  flipDeltas,
  prefersReducedMotion,
  usePresence,
  usePresenceEntered,
  type FlipBox,
} from "../lib/motion";

/** Rows being moved by a reorder: they glide, so no list plays enter or leave. */
const moving = new Set<string>();

/** Apply a reorder without leave/enter animations. `commit` must render
 *  synchronously (flushSync). */
export function withMovedRow(id: string, commit: () => void) {
  moving.add(id);
  try {
    commit();
  } finally {
    moving.delete(id);
  }
}

/** Ids that were not present in the previous layout. The first render has none,
 *  so existing rows never animate just because the screen mounted or re-rendered. */
export function useEnteringIds(ids: readonly string[]): ReadonlySet<string> {
  const state = useRef<{ signature: string; ids: Set<string>; entering: Set<string> }>({
    signature: "\u0000initial",
    ids: new Set(),
    entering: new Set(),
  });
  const signature = ids.join("\u0000");
  if (signature !== state.current.signature) {
    // The first layout is the baseline, not a batch of new rows: a day change
    // remounts the list and the whole list slide already covers it.
    const first = state.current.signature === "\u0000initial";
    const fresh = first ? [] : ids.filter((id) => !state.current.ids.has(id) && !moving.has(id));
    state.current = { signature, ids: new Set(ids), entering: new Set(fresh) };
  }
  return state.current.entering;
}

export interface MotionRows<T> {
  rows: MotionRowData<T>[];
  exitMs: number;
  /** Called by a row once its exit has finished; the stale copy can then go. */
  drop: (id: string) => void;
}

/**
 * Keeps removed rows mounted long enough to animate out. Removal is detected
 * during render (not in an effect) so a row is never torn down for a frame
 * before its exit starts. The data action itself happens in the caller.
 */
export function useMotionRows<T extends { id: string }>(
  items: readonly T[],
  exitMs = MOTION_MS.base,
): MotionRows<T> {
  const stale = useRef<T[]>([]);
  const dropped = useRef<Set<string>>(new Set());
  const previous = useRef<T[]>([...items]);
  const layout = useRef<string[]>([]);
  const entering = useEnteringIds(items.map((item) => item.id));
  const [, rerender] = useReducer((n: number) => n + 1, 0);

  if (previous.current !== items) {
    const live = new Set(items.map((item) => item.id));
    const removed = previous.current.filter((item) => !live.has(item.id) && !moving.has(item.id));
    previous.current = [...items];
    if (removed.length) {
      stale.current = [
        ...stale.current.filter(
          (item) => !live.has(item.id) && !dropped.current.has(item.id),
        ),
        ...removed.filter((item) => !stale.current.some((old) => old.id === item.id)),
      ];
    }
  }
  if (dropped.current.size) {
    stale.current = stale.current.filter((item) => !dropped.current.has(item.id));
    dropped.current = new Set();
  }

  const rows = mergeMotionRows(items, stale.current, layout.current, entering);
  useLayoutEffect(() => {
    layout.current = rows.map((row) => row.item.id);
  });

  const drop = useCallback((id: string) => {
    dropped.current.add(id);
    rerender();
  }, []);

  return { rows, exitMs, drop };
}

export interface MotionRowProps {
  present: boolean;
  entering?: boolean;
  exitMs?: number;
  onExited?: () => void;
  innerRef?: (node: HTMLElement | null) => void;
  className?: string;
  /** Use `li` for slots directly inside a list. */
  as?: "div" | "li";
  children: ReactNode;
}

/** One animated list slot. Enter uses `.is-pre` for its first painted frames
 *  (usePresenceEntered) then transitions in; leave transitions opacity/
 *  transform and the 0fr slot collapse. Presence owns how long the leaving
 *  row stays. Re-adding a row mid-exit reverses from its current position. */
export function MotionRow({
  present,
  entering = false,
  exitMs = MOTION_MS.base,
  onExited,
  innerRef,
  className,
  as = "div",
  children,
}: MotionRowProps) {
  const presence = usePresence(present, exitMs);
  const entered = usePresenceEntered(presence.mounted);
  useEffect(() => {
    if (!presence.mounted && !presence.closing) onExited?.();
  }, [presence.mounted, presence.closing, onExited]);

  if (!presence.mounted) return null;
  const phase = !present && presence.closing ? "leave" : entering && !entered ? "is-pre" : "";
  const Tag = as;
  return (
    <Tag className={`day-slot ${phase} ${className ?? ""}`.trim()} aria-hidden={present ? undefined : true}>
      <div ref={innerRef} className="day-slot-inner">
        {children}
      </div>
    </Tag>
  );
}

/**
 * First/Last/Invert/Play for rows that change position (a task is ticked and
 * the list reorders, a goal moves up or down, a category steps up/down). The
 * deltas themselves are the pure `flipDeltas` helper in lib/motion. Each new
 * FLIP cancels that row's previous FLIP animation, so rapid moves interrupt
 * from the current position instead of stacking. Transform only; no
 * will-change is left behind (WAAPI promotes only while running). Skipped
 * entirely for reduced motion.
 */
export function useFlipRows(ids: readonly string[]) {
  const nodes = useRef(new Map<string, HTMLElement>());
  const before = useRef(new Map<string, FlipBox>());
  const inflight = useRef(new Map<string, Animation>());
  const signature = ids.join("\u0000");

  useLayoutEffect(() => {
    // Refs detach BEFORE React removes the host node, so a null ref callback
    // cannot tell a dying node from an id that moved to a newer copy. Prune
    // here instead, after the commit: a removed node is disconnected now and
    // a newer live copy for the same id is connected.
    nodes.current.forEach((node, id) => {
      if (node.isConnected) return;
      nodes.current.delete(id);
      inflight.current.get(id)?.cancel();
      inflight.current.delete(id);
    });
    const after = new Map<string, FlipBox>();
    nodes.current.forEach((node, id) => {
      after.set(id, { top: node.offsetTop, left: node.offsetLeft });
    });
    if (!prefersReducedMotion()) {
      flipDeltas(before.current, after).forEach(({ dx, dy }, id) => {
        if (moving.has(id)) return; // settles from where it was dropped
        const node = nodes.current.get(id);
        if (!node?.animate) return;
        inflight.current.get(id)?.cancel();
        const anim = node.animate(
          [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "translate(0px, 0px)" }],
          { duration: MOTION_MS.base, easing: MOTION_EASE.out },
        );
        inflight.current.set(id, anim);
      });
    }
    before.current = after;
  }, [signature]);

  return useCallback(
    (id: string) => (node: HTMLElement | null) => {
      // Only register live nodes. A null detach is not proof the id is gone:
      // the same id can exist twice for a moment (an exiting copy in one list
      // while its live copy mounts in another), and the dying node is still
      // connected at detach time. The layout effect prunes disconnected ones.
      if (node) nodes.current.set(id, node);
    },
    [],
  );
}
