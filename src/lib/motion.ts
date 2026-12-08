/** Shared motion helpers. Timings match the CSS tokens in src/motion/index.css.
 *
 *  Two rules hold everywhere: reduced motion means no exit animation at all,
 *  and every timer / media-query listener is released on cleanup. Components
 *  that call `prefersReducedMotion()` directly can use `motionDelay()` instead
 *  of repeating the ternary.
 */
import { useEffect, useState } from "react";
import { holdScenes } from "../theme/scenes";

/** `push` is an iOS-style page push, `pop` a popover or toast: same names as the CSS tokens. */
export const MOTION_MS = { fast: 140, base: 240, slow: 340, push: 400, pop: 200 } as const;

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

/** Marks `el` as moving for `ms` (the CSS promotes it with `will-change: transform` only while the class is on). */
export function flagMoving(el: HTMLElement | null, ms: number): void {
  if (!el) return;
  el.classList.add("is-moving");
  window.setTimeout(() => el.classList.remove("is-moving"), ms + 60);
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
