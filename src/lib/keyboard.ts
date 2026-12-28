import { useEffect, useState } from "react";

/** Below this height difference we treat the change as browser chrome, not the keyboard. */
export const KEYBOARD_THRESHOLD = 80;

/**
 * Pure part of the keyboard measurement: how much of the layout viewport the
 * visual viewport has lost to the on-screen keyboard. `offsetTop` is the amount
 * the visual viewport has scrolled down, which eats into the hidden height.
 */
export function keyboardInset(innerHeight: number, height: number, offsetTop = 0): number {
  const hidden = innerHeight - height - offsetTop;
  return hidden > KEYBOARD_THRESHOLD ? Math.round(hidden) : 0;
}

/** Aliases kept short so call sites can read naturally. */
export const keyboardInsetFromViewport = keyboardInset;
export const measureKeyboardInset = keyboardInset;

/**
 * Whether the on-screen keyboard is up, judged ONLY from the visual viewport's
 * height. `offsetTop` is deliberately not part of this: WKWebView raises it
 * while the page scrolls with the keyboard open, which can drive the derived
 * inset to 0 mid-typing. Height does not change for that scroll, so it is the
 * reliable signal.
 */
export function keyboardOpenFromHeight(innerHeight: number, height: number): boolean {
  return innerHeight - height > KEYBOARD_THRESHOLD;
}

/**
 * How much of the layout viewport's bottom the keyboard actually covers for a
 * fixed overlay (the goal sheet): the visual viewport's lost height minus the
 * distance it has already scrolled (`offsetTop`). The sheet is anchored to the
 * layout viewport's bottom, so ignoring `offsetTop` over-lifted it by exactly
 * that scroll and squeezed its scroll area on a small phone.
 */
export function keyboardOverlap(innerHeight: number, height: number, offsetTop = 0): number {
  return keyboardInset(innerHeight, height, offsetTop);
}

/** WKWebView can shrink only the visual viewport. Android can resize the whole layout. */
export function taskKeyboardGeometry(
  layoutHeight: number,
  visualHeight: number,
  visualTop: number,
  restingHeight = layoutHeight,
): { open: boolean; overlap: number } {
  const open = keyboardOpenFromHeight(Math.max(restingHeight, layoutHeight), visualHeight);
  return { open, overlap: open ? Math.max(0, Math.round(layoutHeight - visualHeight - visualTop)) : 0 };
}

/**
 * Pure keyboard-dismissal decision.
 *
 * The keyboard is dismissed when it was observed open and the visual viewport
 * has since returned to the full layout height. `offsetTop` is accepted only
 * so tests can prove that scrolling/offset changes can never dismiss the
 * keyboard; the decision ignores it. `focused` matters because a field that
 * already blurred saved its draft on blur — only a still-focused field needs
 * the explicit keyboard-hide commit.
 */
export function keyboardDismissed(
  innerHeight: number,
  height: number,
  _offsetTop: number,
  wasOpen: boolean,
  focused: boolean,
): boolean {
  return focused && wasOpen && !keyboardOpenFromHeight(innerHeight, height);
}

/** Visible bounds for an editor with a fixed toolbar. On Android a resized
 * WebView needs the formatting row but no additional bottom offset. */
export function useEditorViewport() {
  const [bounds, setBounds] = useState({ open: false, overlap: 0, top: 0 });
  useEffect(() => {
    const viewport = window.visualViewport;
    const coarse = window.matchMedia("(pointer: coarse)");
    let width = window.innerWidth;
    let resting = window.innerHeight;
    const measure = () => {
      const height = window.innerHeight;
      const editing = document.activeElement?.matches("input, textarea, [contenteditable=true]");
      if (width !== window.innerWidth || !coarse.matches || !editing) resting = height;
      width = window.innerWidth;
      const top = Math.max(0, Math.round(viewport?.offsetTop ?? 0));
      const size = taskKeyboardGeometry(height, viewport?.height ?? height, top, resting);
      const next = size.open && (viewport?.scale ?? 1) === 1
        ? { ...size, top }
        : { open: false, top: 0, overlap: 0 };
      setBounds(prev => prev.open === next.open && prev.overlap === next.overlap && prev.top === next.top ? prev : next);
    };
    window.addEventListener("resize", measure);
    viewport?.addEventListener("resize", measure);
    viewport?.addEventListener("scroll", measure);
    measure();
    return () => {
      window.removeEventListener("resize", measure);
      viewport?.removeEventListener("resize", measure);
      viewport?.removeEventListener("scroll", measure);
    };
  }, []);
  return bounds;
}

/** Height of the on-screen keyboard, so a docked bar can sit just above it. */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const measure = () => setInset(keyboardInset(window.innerHeight, viewport.height, viewport.offsetTop));
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, []);
  return inset;
}

/** Bottom overlap for fixed overlays (see `keyboardOverlap`).
 *  Listens to both `resize` and `scroll`: the visual viewport's offsetTop moves
 *  when iOS pans the page under the keyboard, and that changes the overlap.
 *  `enabled` keeps the listeners (and the re-renders they cause) to the one
 *  overlay that is actually open. */
export function useKeyboardOverlap(enabled = true): number {
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    if (!enabled) {
      setOverlap(0);
      return;
    }
    const viewport = window.visualViewport;
    if (!viewport) return;
    const measure = () =>
      setOverlap(keyboardOverlap(window.innerHeight, viewport.height, viewport.offsetTop));
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, [enabled]);
  return overlap;
}

export default useKeyboardInset;
