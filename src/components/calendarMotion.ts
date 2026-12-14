/** Pure helpers behind the calendar's paging gesture and its moving selection.
 *  No DOM here, so the rules can be tested without a renderer. The settle
 *  curve/durations below are re-exports of the shared motion tokens
 *  (src/lib/motion.ts), never second definitions. */

import type { ISODate } from "../domain/dates";
import { MOTION_EASE, MOTION_MS } from "../lib/motion";

export type CalendarMode = "week" | "month";

export type SwipeAxis = "x" | "y" | null;
/** -1 = previous page, 1 = next page, 0 = stay on this page. */
export type PageStep = -1 | 0 | 1;

export const PAGE_LOCK_PX = 8;
export const PAGE_COMMIT_PX = 56;
export const PAGE_MAX_PX = 160;
/** A sloppy tap (a few pixels of finger travel) still counts as a tap. */
export const TAP_SLOP_PX = 12;
/** A deliberate mode swipe: well past a page-scroll twitch, mostly vertical. */

export interface PageGestureInput {
  pointerType: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  /** Axis locked by an earlier sample; null until the gesture starts. */
  axis: SwipeAxis;
  /** True while the finger is down, false on release. */
  pointerDown: boolean;
}

export interface PageGestureState {
  axis: SwipeAxis;
  /** 1:1 display offset, clamped to ±PAGE_MAX_PX. Zero for a vertical gesture. */
  dx: number;
  /** Non-zero only on release, once the gesture has crossed PAGE_COMMIT_PX. */
  step: PageStep;
}

const REST: PageGestureState = { axis: null, dx: 0, step: 0 };
const clamp = (n: number) => Math.max(-PAGE_MAX_PX, Math.min(PAGE_MAX_PX, n));

/**
 * Resolve one paging sample. The axis is sticky: a vertical lock always returns
 * dx 0 so the page keeps scrolling, and a horizontal lock cannot flip to y.
 * Mouse pointers are ignored; chevrons provide the desktop path.
 */
export function resolvePageGesture(input: PageGestureInput): PageGestureState {
  const { pointerType, startX, startY, x, y, pointerDown } = input;
  if (pointerType === "mouse" || (!pointerDown && !input.axis)) return REST;

  const rawDx = x - startX;
  const rawDy = y - startY;
  let axis = input.axis;
  if (!axis && Math.hypot(rawDx, rawDy) >= PAGE_LOCK_PX) {
    axis = Math.abs(rawDx) > Math.abs(rawDy) ? "x" : "y";
  }
  if (axis !== "x") return axis ? { axis, dx: 0, step: 0 } : REST;

  const dx = clamp(rawDx);
  if (pointerDown) return { axis, dx, step: 0 };
  const step: PageStep = rawDx <= -PAGE_COMMIT_PX ? 1 : rawDx >= PAGE_COMMIT_PX ? -1 : 0;
  return { axis, dx, step };
}

/** ISO dates compare lexicographically, so the first tile names the page.
 *  Within one page (a tap on another day) the first tile is unchanged. */
export function pageDirection(prev: readonly ISODate[], next: readonly ISODate[]): PageStep {
  if (!prev.length || !next.length) return 0;
  if (next[0] > prev[0]) return 1;
  if (next[0] < prev[0]) return -1;
  return 0;
}

export function selectedCellIndex(dates: readonly ISODate[], selected: ISODate): number {
  return dates.indexOf(selected);
}

/** A tap is a tap even when the finger drifted a few pixels on iOS. */
export function isTapMovement(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) <= TAP_SLOP_PX;
}

/** Only a real drag may swallow the click that follows it. A jittery tap, a
 *  vertical page scroll and a keyboard activation must all keep their click. */
export function shouldSuppressClick(axis: SwipeAxis, dx: number, dy: number): boolean {
  return axis !== null && !isTapMovement(dx, dy);
}

/** Finger travel before a vertical drag on the calendar is decided. */
export const MODE_LOCK_PX = 8;
/** A vertical drag must be this much steeper than it is wide to fold the calendar. */
export const MODE_DRAG_RATIO = 1.2;
/** Release speed (px/ms) that throws the calendar open or shut whatever its position. */
export const MODE_FLICK = 0.35;

/** Week = 0, month = 1. The finger moves the progress by its travel over the
 *  height difference of the two pages; past either end it rubber-bands. */
export function dragProgress(start: number, dy: number, range: number): number {
  if (!(range > 0)) return start;
  const raw = start + dy / range;
  const rubber = (over: number) => (over * 0.3) / (1 + over * 2);
  if (raw < 0) return -rubber(-raw);
  if (raw > 1) return 1 + rubber(raw - 1);
  return raw;
}

/** Which way the calendar settles when the finger lets go. */
export function settleMode(progress: number, velocity: number): CalendarMode {
  if (velocity >= MODE_FLICK) return "month";
  if (velocity <= -MODE_FLICK) return "week";
  return progress >= 0.5 ? "month" : "week";
}

/** Should this drag fold the calendar, or stay an ordinary page scroll?
 *  The grabber always folds. On the calendar itself only the direction that
 *  changes the view is taken: down opens a week, up closes a month. */
export function claimsModeDrag(mode: CalendarMode, dx: number, dy: number, fromHandle: boolean): boolean {
  if (Math.hypot(dx, dy) < MODE_LOCK_PX) return false;
  if (Math.abs(dy) < Math.abs(dx) * MODE_DRAG_RATIO) return false;
  if (fromHandle) return true;
  return mode === "week" ? dy > 0 : dy < 0;
}

/** Release velocity from the last ~100ms of samples, in px/ms (down positive). */
export function releaseVelocity(samples: ReadonlyArray<{ y: number; t: number }>): number {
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

export interface CalendarHeights {
  week: number | null;
  month: number | null;
}

/** An unmeasurable page must not get an inline height: the flow/stack layout is
 *  already correct before measurement, so no failed read can leave it open. */
export function validHeight(px: number | null | undefined): number | null {
  if (typeof px !== "number" || !Number.isFinite(px) || px <= 0) return null;
  return Math.ceil(px);
}

/** Only the active page's measured height drives the container. */
export function activeHeight(mode: CalendarMode, heights: CalendarHeights): number | null {
  return validHeight(mode === "week" ? heights.week : heights.month);
}

/** ResizeObserver jitter below a pixel must not restart the height transition. */
export function heightDiffers(a: number | null, b: number | null): boolean {
  if (a === b) return false;
  if (a === null || b === null) return true;
  return Math.abs(a - b) >= 1;
}

/** Exactly one page is in normal flow; the other is stacked out of the layout. */
export function pageInFlow(mode: CalendarMode, page: CalendarMode): boolean {
  return mode === page;
}

/* ── Pull-the-sheet fold and the paging carousel ──────────────────────────── */

/** The iOS sheet curve: quick to start, a long soft landing. Every settle uses it. */
export const SHEET_CURVE = MOTION_EASE.ios;
/** Duration of an unhurried settle (the shared sheet token); a flick shortens it. */
export const SHEET_MS = MOTION_MS.sheet;
/** The quickest a settle may be, however hard the flick (the shared base token). */
export const SHEET_MS_MIN = MOTION_MS.base;
/** A carousel release faster than this (px/ms) pages even a short drag. */
export const PAGE_FLICK = 0.35;
/** A carousel drag past this share of the width pages without a flick. */
export const PAGE_COMMIT_RATIO = 0.25;

/** How long a settle takes: the full sheet duration, or less when the finger
 *  was already moving that way, so the release carries its speed on. */
export function settleDuration(distance: number, velocity: number): number {
  const speed = Math.abs(velocity);
  if (speed < MODE_FLICK || !(distance > 0)) return SHEET_MS;
  return Math.round(Math.min(SHEET_MS, Math.max(SHEET_MS_MIN, distance / speed)));
}

/** Pixels the sheet sits away from its laid-out spot while the fold is at
 *  `progress` (0 = week, 1 = month). The layout stays frozen until the settle
 *  ends, so only this offset moves, and it is a compositor-only transform. */
export function foldOffset(progress: number, layoutProgress: number, range: number): number {
  return range > 0 ? (progress - layoutProgress) * range : 0;
}

export interface FoldPaint {
  weekY: number;
  weekOpacity: number;
  /** Opacity of the week strip's own weekday letters. */
  weekLetters: number;
  monthY: number;
  monthOpacity: number;
}

/** What the two pages look like at fold progress `p`. The week's row slides
 *  down into its month row (`offset` px) while the other weeks fade in around
 *  it. Overshoot from a rubber-banded drag is clamped: pages never leave 0..1. */
export function foldPaint(p: number, offset: number): FoldPaint {
  const q = Math.min(1, Math.max(0, p));
  return {
    weekY: offset * q,
    weekOpacity: 1 - Math.min(1, q * 1.6),
    weekLetters: Math.max(0, 1 - q * 6),
    monthY: -offset * (1 - q),
    monthOpacity: Math.min(1, Math.max(0, (q - 0.1) / 0.9)),
  };
}

/** A carousel drag moves the track 1:1, but never further than one page. */
export function clampTrack(dx: number, width: number): number {
  return Math.max(-width, Math.min(width, dx));
}

/** Where a released carousel drag lands: -1 previous, 1 next, 0 back to centre.
 *  A flick decides by direction; otherwise it takes a quarter of the width. */
export function pageSettleStep(dx: number, width: number, velocity: number): PageStep {
  if (!(width > 0)) return 0;
  if (Math.abs(velocity) >= PAGE_FLICK && dx !== 0) return velocity < 0 ? 1 : -1;
  if (Math.abs(dx) >= width * PAGE_COMMIT_RATIO) return dx < 0 ? 1 : -1;
  return 0;
}
