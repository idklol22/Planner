/** Shared motion helpers. Timings and easings match the CSS tokens in
 *  src/motion/index.css — this file and that stylesheet are the ONE place
 *  durations/easings are defined; every other file references them.
 *
 *  Tokens (MO-01): fast 150ms (presses, ticks, chips), base 220ms (content
 *  swaps, rows, popovers, toasts), sheet 280ms (bottom sheets, full-page
 *  pushes/pops, calendar settles). Layout-affecting animation is limited to
 *  transform/opacity plus the sanctioned grid-template-rows 0fr↔1fr collapse;
 *  no width/height/top/left/box-shadow transitions anywhere.
 *
 *  Two rules hold everywhere: reduced motion means no exit animation at all,
 *  and every timer / media-query listener is released on cleanup. Components
 *  that call `prefersReducedMotion()` directly can use `motionDelay()` instead
 *  of repeating the ternary.
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { holdScenes } from "../theme/scenes";

/** Canonical durations in ms. Mirrors --motion-fast / --motion / --motion-sheet
 *  plus the two small offsets --motion-stagger / --motion-tick-delay in CSS. */
export const MOTION_MS = { fast: 150, base: 220, sheet: 280, stagger: 20, tick: 40 } as const;

/** Canonical easings. Mirrors --ease-ios / --ease-out / --ease-in / --ease-spring in CSS. */
export const MOTION_EASE = {
  ios: "cubic-bezier(0.32, 0.72, 0, 1)",
  out: "cubic-bezier(0.2, 0.8, 0.2, 1)",
  in: "cubic-bezier(0.4, 0, 1, 1)",
  spring: "cubic-bezier(0.34, 1.3, 0.64, 1)",
} as const;

/** True one frame after the first paint of the component that calls it. Heavy children mount behind this so the
 *  commit that starts a slide stays small and the animation's first frame is not held up by their render. */
export function useAfterFirstPaint(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setReady(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, []);
  return ready;
}

/** `is-pre` companion for transition-based enter/exit (sheets, pages, popovers,
 *  toasts, photo viewer). False for the first painted frames after `mounted`
 *  becomes true, then true. Components render `is-pre` while this is false so
 *  the element starts at its hidden transform/opacity with `transition: none`;
 *  removing `is-pre` then transitions to the resting state. Because enter and
 *  exit are both transitions (not keyframes), reversing mid-flight — tapping
 *  Back during a push, closing during an enter, re-opening during an exit —
 *  continues from the current computed position instead of restarting.
 *  `mounted` going false resets it, so the next open replays the enter. Under
 *  reduced motion it is true immediately: no held blank frame. */
export function usePresenceEntered(mounted: boolean): boolean {
  const [entered, setEntered] = useState(() => mounted && prefersReducedMotion());
  useEffect(() => {
    if (!mounted) {
      setEntered(false);
      return;
    }
    if (prefersReducedMotion()) {
      setEntered(true);
      return;
    }
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [mounted]);
  return entered;
}

/** One pending `flagMoving` removal per element: re-flagging mid-animation
 *  cancels the earlier timer instead of letting it strip the class (and the
 *  will-change promotion) halfway through the new animation. */
const movingTimers = new WeakMap<HTMLElement, number>();

/** Marks `el` as moving for `ms` (the CSS promotes it with `will-change: transform` only while the class is on). */
export function flagMoving(el: HTMLElement | null, ms: number): void {
  if (!el) return;
  const previous = movingTimers.get(el);
  if (previous !== undefined) window.clearTimeout(previous);
  el.classList.add("is-moving");
  const timer = window.setTimeout(() => {
    movingTimers.delete(el);
    el.classList.remove("is-moving");
  }, ms + 60);
  movingTimers.set(el, timer);
}

/** Holds the animated theme scene still while a slide of `ms` runs. Mount it with the sliding thing. */
export function useSceneHold(ms: number, active = true): void {
  useEffect(() => {
    if (active) holdScenes(ms + 80);
  }, [ms, active]);
}

/** One-shot check, safe in tests and during server rendering. */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** `ms` normally, 0 when the OS asks for reduced motion. */
export function motionDelay(ms: number): number {
  return prefersReducedMotion() ? 0 : ms;
}

/** Reactive form of `prefersReducedMotion`: re-renders if the OS setting
 *  changes while a transition is running. The listener is always removed on
 *  unmount (both the standard and the legacy Safari API). */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(prefersReducedMotion);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, []);
  return reduced;
}

/** Pure view state for `usePresence`, exported so the reduced-motion rule can
 *  be tested without a DOM renderer. */
export function presenceState(
  open: boolean,
  mounted: boolean,
  reduced: boolean,
): { mounted: boolean; closing: boolean } {
  return { mounted: open || mounted, closing: !open && mounted && !reduced };
}

/**
 * Keeps something mounted while it animates out.
 * Render it while `mounted`; style the exit when `closing`. Re-opening during an exit cancels the exit.
 * Under reduced motion there is no `closing` frame: the node is removed on the next commit instead.
 */
export function usePresence(
  open: boolean,
  exitMs: number = MOTION_MS.base,
): { mounted: boolean; closing: boolean } {
  const reduced = useReducedMotion();
  const [mounted, setMounted] = useState(open);
  // Adjusting state during render keeps the first open frame free of a one-render delay.
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    if (reduced) {
      setMounted(false);
      return;
    }
    const timer = window.setTimeout(() => setMounted(false), exitMs);
    return () => window.clearTimeout(timer);
  }, [open, mounted, exitMs, reduced]);
  return presenceState(open, mounted, reduced);
}

/* ── FLIP for list moves ──────────────────────────────────────────────────── */

export interface FlipBox {
  top: number;
  left: number;
}

export interface FlipDelta {
  dx: number;
  dy: number;
}

/** Pure FLIP delta computation: for every id present before AND after, the
 *  translate that puts it back where it was (`before - after`). New ids (no
 *  before box) and sub-pixel moves are dropped, so a plain re-render never
 *  animates and entering rows are left to their enter fade. */
export function flipDeltas(
  before: ReadonlyMap<string, FlipBox>,
  after: ReadonlyMap<string, FlipBox>,
  minPx = 1,
): Map<string, FlipDelta> {
  const deltas = new Map<string, FlipDelta>();
  after.forEach((box, id) => {
    const prev = before.get(id);
    if (!prev) return;
    const dx = prev.left - box.left;
    const dy = prev.top - box.top;
    if (Math.abs(dx) >= minPx || Math.abs(dy) >= minPx) deltas.set(id, { dx, dy });
  });
  return deltas;
}

/* ── Bottom-sheet drag-to-dismiss ─────────────────────────────────────────── */

/** How far the sheet follows the finger: 1:1 downward, rubber-banded upward
 *  so a sheet can never be dragged into the surface above it. */
export function sheetDragOffset(dy: number): number {
  return dy >= 0 ? dy : dy * 0.3;
}

/** Backdrop opacity while dragged: fades linearly to clear over one sheet
 *  height of travel, never above 1 or below 0. */
export function sheetBackdropOpacity(dy: number, height: number): number {
  if (!(height > 0)) return dy > 0 ? 0.5 : 1;
  const o = 1 - Math.max(0, dy) / height;
  return Math.max(0, Math.min(1, o));
}

/** Release velocity (px/ms, down positive) from the last ~100ms of samples. */
export function sheetReleaseVelocity(samples: ReadonlyArray<{ y: number; t: number }>): number {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  let first = samples[samples.length - 2];
  for (let i = samples.length - 2; i >= 0; i--) {
    if (last.t - samples[i].t > 100) break;
    first = samples[i];
  }
  const dt = last.t - first.t;
  return dt > 0 ? (last.y - first.y) / dt : 0;
}

/** Dismiss on release: dragged past the greater of 72px / 35% of the sheet
 *  (capped at 120px), or a shorter drag flung downward faster than 0.45px/ms. */
export function sheetShouldDismiss(dy: number, velocity: number, height: number): boolean {
  if (dy > 48 && velocity > 0.45) return true;
  const threshold = Math.min(120, Math.max(72, height * 0.35));
  return dy > threshold;
}

interface SheetDragStart {
  id: number;
  y: number;
  /** Sheet offset already on screen when grabbed (a mid-settle grab resumes
   *  from there instead of jumping back to the finger's raw travel). */
  base: number;
  samples: { y: number; t: number }[];
}

/** Current translateY of an element from its computed transform (0 when none). */
function currentTranslateY(el: HTMLElement): number {
  if (typeof window === "undefined" || typeof window.getComputedStyle !== "function") return 0;
  const matrix = window.getComputedStyle(el).transform;
  if (!matrix || matrix === "none") return 0;
  const match = /matrix\(([^)]+)\)/.exec(matrix);
  if (!match) return 0;
  const parts = match[1].split(",").map((part) => Number.parseFloat(part));
  return Number.isFinite(parts[5]) ? parts[5] : 0;
}

/**
 * Drag-to-dismiss for a bottom sheet, bound to its grabber handle.
 * The sheet follows the finger through the `--sheet-drag-y` CSS variable and
 * the backdrop through `--sheet-backdrop-o` (both written straight to the DOM,
 * so a move never re-renders): `.panel-sheet.is-dragging` reads the variable
 * with `transition: none`, and `.is-closing` closes to
 * `translateY(100% + var(--sheet-drag-y))`, so a committed release continues
 * from the finger position over the sheet token instead of restarting.
 * A non-committing release settles back to 0 through the base transition.
 * `will-change: transform` is applied only via `.is-dragging` while held.
 * Spread the returned props on the handle element; `disabled` (the owner is
 * already closing) makes every handler a no-op. `phoneOnly` ignores drags at
 * ≥768px, where the same component is a centred dialog / side panel.
 */
export function useSheetDrag(
  sheetRef: RefObject<HTMLElement | null>,
  opts: {
    onClose: () => void;
    disabled?: boolean;
    backdropRef?: RefObject<HTMLElement | null>;
    phoneOnly?: boolean;
  },
) {
  const start = useRef<SheetDragStart | null>(null);
  const snapTimer = useRef<number | undefined>(undefined);
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const clearDragVars = (afterMs: number) => {
    window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(() => {
      sheetRef.current?.style.removeProperty("--sheet-drag-y");
      optsRef.current.backdropRef?.current?.style.removeProperty("--sheet-backdrop-o");
    }, afterMs);
  };

  // Re-opening mid-close (owner flips `disabled` back off) must not leave a
  // stale drag offset or a dimmed backdrop behind on the resting sheet.
  useEffect(() => {
    if (opts.disabled) return;
    sheetRef.current?.style.removeProperty("--sheet-drag-y");
    const backdrop = opts.backdropRef?.current;
    backdrop?.style.removeProperty("--sheet-backdrop-o");
    backdrop?.classList.remove("is-dragging");
  }, [opts.disabled, sheetRef, opts.backdropRef]);

  useEffect(
    () => () => {
      window.clearTimeout(snapTimer.current);
    },
    [],
  );

  function paint(totalDy: number) {
    const sheet = sheetRef.current;
    if (!sheet) return;
    const offset = sheetDragOffset(totalDy);
    sheet.classList.add("is-dragging");
    sheet.style.setProperty("--sheet-drag-y", `${offset}px`);
    const backdrop = optsRef.current.backdropRef?.current;
    if (backdrop) {
      backdrop.classList.add("is-dragging");
      backdrop.style.setProperty(
        "--sheet-backdrop-o",
        String(sheetBackdropOpacity(offset, sheet.offsetHeight)),
      );
    }
  }

  function endDrag(commit: boolean) {
    const sheet = sheetRef.current;
    sheet?.classList.remove("is-dragging");
    optsRef.current.backdropRef?.current?.classList.remove("is-dragging");
    if (commit) {
      // Keep --sheet-drag-y: the closing transition starts from it.
      optsRef.current.onClose();
      return;
    }
    // Settle home through the base transition, then drop the variables.
    sheet?.style.setProperty("--sheet-drag-y", "0px");
    optsRef.current.backdropRef?.current?.style.setProperty("--sheet-backdrop-o", "1");
    clearDragVars(motionDelay(MOTION_MS.sheet) + 40);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLElement>) {
    const { disabled, phoneOnly } = optsRef.current;
    if (disabled || start.current) return;
    if (phoneOnly && typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches) return;
    window.clearTimeout(snapTimer.current);
    const base = sheetRef.current ? Math.max(0, currentTranslateY(sheetRef.current)) : 0;
    start.current = { id: e.pointerId, y: e.clientY, base, samples: [{ y: e.clientY, t: e.timeStamp }] };
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.setPointerCapture(e.pointerId);
    }
  }

  function onPointerMove(e: ReactPointerEvent<HTMLElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    s.samples.push({ y: e.clientY, t: e.timeStamp });
    if (Math.abs(e.clientY - s.y) < 2 && s.base === 0) return;
    paint(s.base + (e.clientY - s.y));
  }

  function release(e: ReactPointerEvent<HTMLElement>, commitDecision: boolean) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    start.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const sheet = sheetRef.current;
    const dy = s.base + (e.clientY - s.y);
    if (!commitDecision) {
      endDrag(false);
      return;
    }
    const velocity = sheetReleaseVelocity(s.samples);
    endDrag(sheetShouldDismiss(dy, velocity, sheet?.offsetHeight ?? 0));
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: (e: ReactPointerEvent<HTMLElement>) => release(e, true),
    onPointerCancel: (e: ReactPointerEvent<HTMLElement>) => release(e, false),
  };
}
