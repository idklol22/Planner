/** Pure resolver + hook for the iOS-style "swipe from the left edge to go back"
 *  gesture on menu pages. The resolver is DOM-free so its decisions can be
 *  unit-tested; the hook only translates pointer events into those decisions.
 *
 *  A gesture is considered only when it starts inside EDGE_ZONE_PX of the left
 *  edge. A vertical first movement hands the gesture back to the page scroller
 *  (and never captures the pointer), so scrolling and row swipes are untouched. */

import { useRef, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { flagMoving, MOTION_MS } from "../lib/motion";

export const EDGE_ZONE_PX = 24;
export const EDGE_LOCK_PX = 10;
export const EDGE_COMMIT_RATIO = 1 / 3;
export const FLICK_MIN_DX = 36;
export const FLICK_MIN_SPEED = 0.45; // px per millisecond

export type EdgeAxis = "x" | "y" | null;

export interface EdgeSwipeInput {
  /** Viewport width; the drag is clamped to it. */
  width: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  /** Axis locked by a previous sample; null until the gesture is decided. */
  axis: EdgeAxis;
  pointerDown: boolean;
  /** Milliseconds since the pointer went down (only used for flick detection). */
  elapsedMs: number;
}

export interface EdgeSwipeState {
  axis: EdgeAxis;
  /** Horizontal distance dragged to the right while the finger is down. */
  dx: number;
  /** dx as a fraction of the viewport width. */
  progress: number;
  /** True on release when the page should pop back. */
  commit: boolean;
}

const REST: EdgeSwipeState = { axis: null, dx: 0, progress: 0, commit: false };

/** Resolve one sample of an edge-back gesture. */
export function resolveEdgeSwipe(input: EdgeSwipeInput): EdgeSwipeState {
  const { width, startX, startY, x, y, axis: locked, pointerDown, elapsedMs } = input;
  if (startX > EDGE_ZONE_PX) return REST;

  const rawDx = x - startX;
  const rawDy = y - startY;

  let axis = locked;
  if (!axis && Math.hypot(rawDx, rawDy) >= EDGE_LOCK_PX) {
    axis = Math.abs(rawDx) > Math.abs(rawDy) ? "x" : "y";
  }
  // Vertical scroll wins: never move the page, never commit.
  if (axis !== "x") return { axis, dx: 0, progress: 0, commit: false };

  const dx = Math.max(0, Math.min(width > 0 ? width : 1, rawDx));
  const progress = width > 0 ? dx / width : 0;
  if (pointerDown) return { axis, dx, progress, commit: false };

  const speed = elapsedMs > 0 ? dx / elapsedMs : 0;
  const commit = progress >= EDGE_COMMIT_RATIO || (dx >= FLICK_MIN_DX && speed >= FLICK_MIN_SPEED);
  return { axis, dx: 0, progress: 0, commit };
}

interface Start {
  id: number;
  x: number;
  y: number;
  at: number;
  axis: EdgeAxis;
  width: number;
}

/** How far the page underneath travels (as a share of its width) while a page covers it, and how dim it gets.
 *  Matches `--push-parallax` and the keyframes in src/motion/pages.css. */
export const BEHIND_PARALLAX_PCT = 28;
export const BEHIND_DIM = 0.5;

/** Where the page underneath sits when the top page is `progress` (0 = covering, 1 = gone) of the way out. */
export function behindAt(progress: number): { x: number; opacity: number } {
  const p = Math.max(0, Math.min(1, progress));
  return { x: -BEHIND_PARALLAX_PCT * (1 - p), opacity: BEHIND_DIM + (1 - BEHIND_DIM) * p };
}

/** Pointer bindings for a page host. `onBack` fires at once on commit — the
 *  caller owns the visual exit (usePresence), so nothing is delayed.
 *
 *  The finger drives transforms straight on the two elements (`pageRef`, the page being dragged, and
 *  `behindRef`, the screen underneath) instead of through React state: a pointer move never re-renders the
 *  shell and the day tree inside it. State classes are toggled with classList for the same reason. */
export function useEdgeBackSwipe({
  enabled,
  onBack,
  pageRef,
  behindRef,
}: {
  enabled: boolean;
  onBack: () => void;
  pageRef: RefObject<HTMLElement | null>;
  behindRef: RefObject<HTMLElement | null>;
}) {
  const start = useRef<Start | null>(null);

  /** Class and variable state of the two elements while a finger is down. */
  function paint(dx: number, width: number) {
    const page = pageRef.current;
    const behind = behindRef.current;
    if (page) page.style.transform = dx ? `translateX(${dx}px)` : "";
    if (behind) {
      const at = behindAt(width > 0 ? dx / width : 0);
      behind.style.setProperty("--behind-x", `${at.x.toFixed(2)}%`);
      behind.style.setProperty("--behind-o", at.opacity.toFixed(3));
    }
  }
  function grab() {
    pageRef.current?.classList.add("is-dragging");
    behindRef.current?.classList.add("is-page-dragging");
  }
  /** Hand the elements back to the stylesheet; `keepVars` leaves the drag position as the exit's start. */
  function release(keepVars: boolean) {
    const page = pageRef.current;
    const behind = behindRef.current;
    page?.classList.remove("is-dragging");
    behind?.classList.remove("is-page-dragging");
    if (page) {
      page.style.transform = "";
      // The snap-back (or the exit) is a transition again: keep the layer promoted and the
      // page opaque for its length instead of demoting it the moment the finger lifts.
      flagMoving(page, MOTION_MS.sheet);
    }
    if (behind) flagMoving(behind, MOTION_MS.sheet);
    if (!keepVars) {
      behind?.style.removeProperty("--behind-x");
      behind?.style.removeProperty("--behind-o");
    }
  }

  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    if (!enabled || e.pointerType === "mouse") return;
    if (e.clientX > EDGE_ZONE_PX) return;
    // Never steal a gesture from text fields, dialogs or an existing row swipe.
    // A dialog's scrim is its sibling, so check the document as well.
    if ((e.target as Element).closest("input, textarea, select, [role='dialog'], [data-row-swipe]")) return;
    if (document.querySelector('[role="dialog"]')) return;
    if (start.current) return; // a second finger must not replace the first one
    start.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      at: performance.now(),
      axis: null,
      width: window.innerWidth,
    };
    grab();
    paint(0, window.innerWidth);
  }

  function onPointerMove(e: ReactPointerEvent<HTMLElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const state = resolveEdgeSwipe({
      width: s.width,
      startX: s.x,
      startY: s.y,
      x: e.clientX,
      y: e.clientY,
      axis: s.axis,
      pointerDown: true,
      elapsedMs: performance.now() - s.at,
    });
    if (state.axis === "y") {
      // Let the browser scroll: release capture and stop following the finger.
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      start.current = null;
      release(false);
      return;
    }
    s.axis = state.axis;
    if (state.axis === "x") {
      e.preventDefault();
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
    }
    paint(state.dx, s.width);
  }

  function onPointerUp(e: ReactPointerEvent<HTMLElement>) {
    const s = start.current;
    if (s && s.id !== e.pointerId) return;
    start.current = null;
    if (!s) {
      release(false);
      return;
    }
    const state = resolveEdgeSwipe({
      width: s.width,
      startX: s.x,
      startY: s.y,
      x: e.clientX,
      y: e.clientY,
      axis: s.axis,
      pointerDown: false,
      elapsedMs: performance.now() - s.at,
    });
    // Commit: the exit animation starts from where the finger left the page (the transition on `.page` and the
    // `--behind-*` variables carry the position). Otherwise both settle home on the iOS curve through the
    // same transitions, so the release is a continuation of the drag, not a restart.
    release(state.commit);
    if (state.commit) onBack();
  }

  function onPointerCancel(e: ReactPointerEvent<HTMLElement>) {
    const s = start.current;
    if (s && s.id !== e.pointerId) return;
    start.current = null;
    release(false);
  }

  return {
    bind: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel },
  };
}