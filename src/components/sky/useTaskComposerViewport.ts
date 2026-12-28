import { useCallback, useEffect, useLayoutEffect, useState, type CSSProperties } from "react";
import { taskKeyboardGeometry } from "../../lib/keyboard";

const CLOSED = { open: false, overlap: 0 };

/** Reveal the entire composer in its own scroller. The app frame never needs to pan. */
export function useTaskComposerViewport(day?: string) {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [keyboard, setKeyboard] = useState(CLOSED);
  const focusedComposer = useCallback(() => {
    const field = document.activeElement;
    return (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && scroller?.contains(field)
      ? field.closest<HTMLElement>("[data-sky-task-composer], [data-sky-entry]") ?? field
      : null;
  }, [scroller]);

  const reveal = useCallback(() => {
    const composer = focusedComposer();
    if (!scroller || !composer) return;
    const viewport = window.visualViewport;
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
    const bounds = scroller.getBoundingClientRect();
    const top = Math.max(bounds.top, viewportTop) + 6;
    const bottom = Math.min(bounds.bottom, viewportBottom) - 6;
    if (bottom <= top) return;
    const row = composer.getBoundingClientRect();
    if (row.top < top) scroller.scrollTop += row.top - top;
    else if (row.bottom > bottom) scroller.scrollTop += row.bottom - bottom;
  }, [focusedComposer, scroller]);

  useEffect(() => {
    if (!scroller) return;
    const viewport = window.visualViewport;
    const coarsePointer = window.matchMedia("(pointer: coarse)");
    let restingHeight = window.innerHeight;
    let layoutWidth = window.innerWidth;
    let frame = 0;
    const measure = () => {
      const height = window.innerHeight;
      const composer = focusedComposer();
      if (!composer || layoutWidth !== window.innerWidth) restingHeight = height;
      layoutWidth = window.innerWidth;
      const next = composer && (viewport?.scale ?? 1) === 1
        ? taskKeyboardGeometry(height, viewport?.height ?? height, viewport?.offsetTop ?? 0, coarsePointer.matches ? restingHeight : height)
        : CLOSED;
      setKeyboard((previous) => previous.open === next.open && previous.overlap === next.overlap ? previous : next);
      if (composer) reveal();
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    // Adding a row above a focused field moves it without a focus or resize event.
    // Only follow insertions while editing, leaving normal touch scrolling alone.
    const changes = new MutationObserver(() => {
      if (focusedComposer()) schedule();
    });
    changes.observe(scroller, { childList: true, subtree: true });
    scroller.addEventListener("focusin", schedule);
    scroller.addEventListener("focusout", schedule);
    window.addEventListener("resize", schedule);
    viewport?.addEventListener("resize", schedule);
    viewport?.addEventListener("scroll", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      scroller.removeEventListener("focusin", schedule);
      scroller.removeEventListener("focusout", schedule);
      window.removeEventListener("resize", schedule);
      viewport?.removeEventListener("resize", schedule);
      viewport?.removeEventListener("scroll", schedule);
    };
  }, [focusedComposer, reveal, scroller]);

  // Keep position through edits, but start each new day at its first task.
  useLayoutEffect(() => {
    if (scroller && day) scroller.scrollTop = 0;
  }, [day, scroller]);

  useLayoutEffect(reveal, [keyboard, reveal]);

  return {
    setScroller,
    scrollToTop: () => scroller?.scrollTo({ top: 0 }),
    open: keyboard.open,
    style: { "--sky-task-keyboard-overlap": `${keyboard.overlap}px` } as CSSProperties,
  };
}
