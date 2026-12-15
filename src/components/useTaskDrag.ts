/** Drag to reorder day tasks. One controller per day list, driven by native
 *  listeners so pointer moves never re-render React. The row swipe asks
 *  `isTaskDragActive()` and stands down once a drag has started. */
import { useEffect, useRef, useState, type RefObject } from "react";
import { tap } from "../lib/haptics";
import { MOTION_EASE, MOTION_MS, prefersReducedMotion } from "../lib/motion";
import { LONG_PRESS_MS, MOUSE_DRAG_THRESHOLD_PX, TOUCH_MOVE_TOLERANCE_PX } from "./constants";

const EDGE_PX = 64;
const MAX_SCROLL_STEP = 14;

export type HoldDecision = "drag" | "wait" | "cancel";

/** Pure: whether a touch/pen hold is now a drag, still pending, or belongs to
 *  scrolling and the swipes. */
export function classifyHold({ elapsedMs, distancePx }: { elapsedMs: number; distancePx: number }): HoldDecision {
  if (distancePx >= TOUCH_MOVE_TOLERANCE_PX) return "cancel";
  return elapsedMs >= LONG_PRESS_MS ? "drag" : "wait";
}

/** Pure: whether a mouse has moved far enough, with the primary button, to drag. */
export function mouseDragDecision({ button, distancePx }: { button: number; distancePx: number }): boolean {
  return button === 0 && distancePx >= MOUSE_DRAG_THRESHOLD_PX;
}

/** Pure: pixels to scroll this frame for a pointer near the top or bottom edge. */
export function edgeScrollStep(y: number, top: number, bottom: number): number {
  const speed = (depth: number) => Math.ceil((Math.min(depth, EDGE_PX) / EDGE_PX) * MAX_SCROLL_STEP);
  if (y < top + EDGE_PX) return -speed(top + EDGE_PX - y);
  if (y > bottom - EDGE_PX) return speed(y - (bottom - EDGE_PX));
  return 0;
}

let active = false;
/** True from the moment a drag starts until it ends. */
export function isTaskDragActive(): boolean {
  return active;
}

export interface DropPosition {
  categoryId: string | null;
  /** Position among the visible rows of that section, the dragged one excluded. */
  visibleIndex: number;
}

interface Target extends DropPosition {
  x: number;
  y: number;
  width: number;
}

const NO_DRAG = "input, textarea, select, [contenteditable='true'], [data-no-drag], [role='menu']";

/** Section and position under the pointer, read from the DOM. */
function targetAt(list: HTMLElement, y: number, dragged: HTMLElement): Target | null {
  let section: HTMLElement | undefined;
  let bestGap = Infinity;
  for (const candidate of list.querySelectorAll<HTMLElement>("[data-drop-category]")) {
    if (candidate.closest(".day-slot.leave")) continue;
    const r = candidate.getBoundingClientRect();
    const gap = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
    if (gap < bestGap) {
      section = candidate;
      bestGap = gap;
    }
  }
  if (!section) return null;
  // Habit ghosts carry no data-task-row, so they are never positions. Measure
  // each row's slot, which stays put while the dragged row moves.
  const rects = [...section.querySelectorAll<HTMLElement>("[data-task-row]")]
    .filter((row) => row !== dragged && !row.closest(".day-slot.leave"))
    .map((row) => row.parentElement!.getBoundingClientRect());
  const head = section.querySelector(".module-head")?.getBoundingClientRect();
  const index = head && y <= head.bottom ? 0 : rects.filter((r) => r.top + r.height / 2 < y).length;
  const box = section.getBoundingClientRect();
  const body = section.querySelector("[data-drop-list]")?.getBoundingClientRect();
  const lineY =
    index < rects.length
      ? rects[index].top
      : rects.length
        ? rects[rects.length - 1].bottom
        : (body?.top ?? box.bottom);
  return {
    categoryId: section.dataset.dropCategory || null,
    visibleIndex: index,
    x: box.left,
    y: lineY,
    width: box.width,
  };
}

function scrollerOf(node: HTMLElement): HTMLElement {
  for (let n = node.parentElement; n && n !== document.body; n = n.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(n).overflowY)) return n;
  }
  return (document.scrollingElement ?? document.documentElement) as HTMLElement;
}

function safeAreas(): { top: number; bottom: number } {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;padding:var(--safe-top,0px) 0 var(--safe-bottom,0px)";
  document.body.appendChild(probe);
  const style = getComputedStyle(probe);
  const areas = { top: parseFloat(style.paddingTop) || 0, bottom: parseFloat(style.paddingBottom) || 0 };
  probe.remove();
  return areas;
}

/** Swallow the click or context menu that trails a drag. Returns a function to
 *  call once the pointer is up; the next press removes the guard at once. */
function guardClicks(): () => void {
  const swallow = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  const remove = () => {
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("contextmenu", swallow, true);
    window.removeEventListener("pointerdown", remove, true);
  };
  window.addEventListener("click", swallow, true);
  window.addEventListener("contextmenu", swallow, true);
  window.addEventListener("pointerdown", remove, true);
  return () => void setTimeout(remove, 350);
}

export function useTaskDrag(
  listRef: RefObject<HTMLElement | null>,
  onDrop: (taskId: string, position: DropPosition, releasedAt: DOMRect) => void,
): boolean {
  const [dragging, setDragging] = useState(false);
  const drop = useRef(onDrop);
  drop.current = onDrop;

  useEffect(() => {
    const found = listRef.current;
    if (!found) return;
    const list: HTMLElement = found;
    /** Ends the current gesture without moving anything. */
    let cancel: (() => void) | null = null;

    function onPointerDown(down: PointerEvent) {
      if (cancel || !down.isPrimary || down.button !== 0) return;
      const from = down.target as Element;
      const pressed = from.closest<HTMLElement>("[data-task-row]");
      if (!pressed || from.closest(NO_DRAG) || pressed.closest(".day-slot.leave")) return;
      const row: HTMLElement = pressed;
      const mouse = down.pointerType === "mouse";
      let y = down.clientY;
      let frame = 0;
      let timer = 0;
      let startTop = 0;
      let line: HTMLElement | null = null;
      let target: Target | null = null;
      /** Set once the drag has started. */
      let releaseClicks: (() => void) | null = null;

      function paint() {
        const slotTop = row.parentElement!.getBoundingClientRect().top;
        const lift = prefersReducedMotion() ? "" : " scale(1.02)";
        row.style.transform = `translateY(${y - down.clientY - (slotTop - startTop)}px)${lift}`;
        target = targetAt(list, y, row);
        if (line && target) {
          line.style.transform = `translate(${target.x}px, ${target.y - 1}px)`;
          line.style.width = `${target.width}px`;
        }
      }

      function begin() {
        if (!row.isConnected) return finish();
        active = true;
        tap();
        clearTimeout(timer);
        releaseClicks = guardClicks();
        startTop = row.parentElement!.getBoundingClientRect().top;
        row.setAttribute("data-dragging", "");
        list.setAttribute("data-drag-list", "");
        line = document.createElement("div");
        line.className = "day-drop-line";
        line.setAttribute("aria-hidden", "true");
        document.body.appendChild(line);
        window.getSelection()?.removeAllRanges();
        setDragging(true);
        const scroller = scrollerOf(list);
        const page = scroller === document.scrollingElement || scroller === document.documentElement;
        const safe = safeAreas();
        const tick = () => {
          // A sync can remove the row under the finger.
          if (!row.isConnected) return finish();
          const r = scroller.getBoundingClientRect();
          const top = Math.max(page ? 0 : r.top, safe.top);
          const bottom = Math.min(page ? window.innerHeight : r.bottom, window.innerHeight - safe.bottom);
          // A press that starts inside an edge zone scrolls only once it moves.
          const step = Math.abs(y - down.clientY) > TOUCH_MOVE_TOLERANCE_PX ? edgeScrollStep(y, top, bottom) : 0;
          if (step) scroller.scrollTop += step;
          paint();
          frame = requestAnimationFrame(tick);
        };
        tick();
      }

      /** Remove every listener, timer and visual; the data is not touched. */
      function finish() {
        cancel = null;
        clearTimeout(timer);
        cancelAnimationFrame(frame);
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKey, true);
        window.removeEventListener("blur", finish);
        document.removeEventListener("visibilitychange", finish);
        window.removeEventListener("contextmenu", onMenu, true);
        const release = releaseClicks;
        if (!release) return;
        releaseClicks = null;
        active = false;
        row.removeAttribute("data-dragging");
        row.style.transform = "";
        list.removeAttribute("data-drag-list");
        line?.remove();
        setDragging(false);
        // After Escape or blur the button may still be down.
        window.addEventListener("pointerup", release, { once: true });
      }

      function onMove(e: PointerEvent) {
        if (e.pointerId !== down.pointerId) return;
        if (mouse && !(e.buttons & 1)) return finish();
        y = e.clientY;
        if (!releaseClicks) {
          const distancePx = Math.hypot(e.clientX - down.clientX, y - down.clientY);
          if (mouse) {
            if (mouseDragDecision({ button: down.button, distancePx })) begin();
          } else if (classifyHold({ elapsedMs: e.timeStamp - down.timeStamp, distancePx }) === "cancel") {
            finish();
          }
          return;
        }
        e.preventDefault();
        // The frame loop paints once per frame; painting here too re-measured every row on each move event.
      }

      function onUp(e: PointerEvent) {
        if (e.pointerId !== down.pointerId) return;
        const release = releaseClicks;
        if (!release) return finish();
        y = e.clientY;
        paint();
        const to = target;
        const releasedAt = row.getBoundingClientRect();
        finish();
        // This pointerup is already being dispatched, so release directly.
        window.removeEventListener("pointerup", release);
        release();
        if (to) drop.current(row.dataset.taskRow!, to, releasedAt);
      }

      function onCancel(e: PointerEvent) {
        if (e.pointerId !== down.pointerId) return;
        const release = releaseClicks;
        finish();
        if (!release) return;
        // No pointerup or click follows a cancelled pointer.
        window.removeEventListener("pointerup", release);
        release();
      }
      function onKey(e: KeyboardEvent) {
        if (e.key !== "Escape") return;
        if (releaseClicks) {
          e.preventDefault();
          e.stopPropagation();
        }
        finish();
      }
      function onMenu(e: Event) {
        // A long touch press raises contextmenu on some platforms.
        if (!mouse) e.preventDefault();
      }

      cancel = finish;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKey, true);
      window.addEventListener("blur", finish);
      document.addEventListener("visibilitychange", finish);
      window.addEventListener("contextmenu", onMenu, true);
      if (!mouse) timer = window.setTimeout(begin, LONG_PRESS_MS);
    }

    // Registered up front and non-passive: iOS WebKit decides at touchstart
    // whether a touch may be cancelled, and ignores touch-action changes later.
    const blockScroll = (e: TouchEvent) => {
      if (active && e.cancelable) e.preventDefault();
    };
    list.addEventListener("pointerdown", onPointerDown);
    list.addEventListener("touchmove", blockScroll, { passive: false });
    return () => {
      cancel?.();
      list.removeEventListener("pointerdown", onPointerDown);
      list.removeEventListener("touchmove", blockScroll);
    };
  }, [listRef]);

  return dragging;
}

/** Glide a just-dropped row from where it was released into its new slot.
 *  Any FLIP/glides already running on the row are cancelled first, so a
 *  rapid re-drop continues from the current position instead of stacking. */
export function settleRow(row: HTMLElement, from: DOMRect) {
  if (prefersReducedMotion()) return;
  const dy = from.top - row.getBoundingClientRect().top;
  row.getAnimations?.().forEach((anim) => anim.cancel());
  row.animate?.([{ transform: `translateY(${dy}px)` }, { transform: "translateY(0)" }], {
    duration: MOTION_MS.base,
    easing: MOTION_EASE.out,
  });
}
