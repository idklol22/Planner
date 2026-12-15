import { describe, expect, it } from "vitest";
import { MOTION_EASE, MOTION_MS } from "../lib/motion";
import {
  activeHeight,
  clampTrack,
  foldOffset,
  foldPaint,
  PAGE_COMMIT_RATIO,
  PAGE_FLICK,
  pageSettleStep,
  settleDuration,
  SHEET_CURVE,
  SHEET_MS,
  SHEET_MS_MIN,
  heightDiffers,
  isTapMovement,
  claimsModeDrag,
  dragProgress,
  MODE_FLICK,
  MODE_LOCK_PX,
  pageDirection,
  pageInFlow,
  PAGE_COMMIT_PX,
  PAGE_LOCK_PX,
  PAGE_MAX_PX,
  releaseVelocity,
  resolvePageGesture,
  selectedCellIndex,
  settleMode,
  shouldSuppressClick,
  TAP_SLOP_PX,
  validHeight,
  type PageGestureInput,
} from "./calendarMotion";

async function calendarCss(): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL("../motion/calendar.css", import.meta.url), "utf8").split("\r\n").join("\n");
}

const START_X = 200;
const START_Y = 100;

function sample(over: Partial<PageGestureInput> = {}) {
  return resolvePageGesture({
    pointerType: "touch",
    startX: START_X,
    startY: START_Y,
    x: START_X,
    y: START_Y,
    axis: null,
    pointerDown: true,
    ...over,
  });
}

describe("resolvePageGesture", () => {
  it("exports the documented thresholds", () => {
    expect(PAGE_LOCK_PX).toBe(8);
    expect(PAGE_COMMIT_PX).toBe(56);
    expect(PAGE_MAX_PX).toBe(160);
  });

  it("ignores mouse pointers and releases before an axis was locked", () => {
    expect(sample({ pointerType: "mouse", x: START_X - 100 })).toEqual({ axis: null, dx: 0, step: 0 });
    expect(sample({ pointerDown: false, x: START_X - 100 })).toEqual({ axis: null, dx: 0, step: 0 });
  });

  it("does not move below the lock threshold", () => {
    expect(sample({ x: START_X - 7 })).toEqual({ axis: null, dx: 0, step: 0 });
  });

  it("follows the finger 1:1 once locked horizontally", () => {
    expect(sample({ x: START_X - 12 })).toMatchObject({ axis: "x", dx: -12, step: 0 });
    // a locked axis cannot flip to vertical mid-gesture
    expect(sample({ x: START_X - 12, y: START_Y + 80, axis: "x" })).toMatchObject({
      axis: "x",
      dx: -12,
    });
  });

  it("clamps the offset without changing the commit threshold", () => {
    expect(sample({ x: START_X - 400 }).dx).toBe(-PAGE_MAX_PX);
    expect(sample({ x: START_X - 400, pointerDown: false, axis: "x" }).step).toBe(1);
  });

  it("lets a vertical gesture scroll the page instead of paging", () => {
    expect(sample({ x: START_X - 5, y: START_Y + 12 })).toMatchObject({ axis: "y", dx: 0, step: 0 });
    expect(sample({ x: START_X - 200, y: START_Y + 12, axis: "y", pointerDown: false })).toEqual({
      axis: "y",
      dx: 0,
      step: 0,
    });
  });

  it("springs back below the commit distance and commits past it", () => {
    expect(sample({ x: START_X - 55, pointerDown: false, axis: "x" }).step).toBe(0);
    expect(sample({ x: START_X - 56, pointerDown: false, axis: "x" }).step).toBe(1);
    expect(sample({ x: START_X + 56, pointerDown: false, axis: "x" }).step).toBe(-1);
  });
});

describe("pageDirection", () => {
  it("recognises next/previous pages from the first tile", () => {
    expect(pageDirection(["2026-11-16"], ["2026-11-23"])).toBe(1);
    expect(pageDirection(["2026-11-23"], ["2026-11-16"])).toBe(-1);
  });

  it("reports no page change for a selection inside the same page", () => {
    expect(pageDirection(["2026-11-16"], ["2026-11-16"])).toBe(0);
    expect(pageDirection([], [])).toBe(0);
  });
});

describe("selectedCellIndex", () => {
  it("finds the selected date and reports -1 when it is off the page", () => {
    const dates = ["2026-11-16", "2026-11-17", "2026-11-18"];
    expect(selectedCellIndex(dates, "2026-11-17")).toBe(1);
    expect(selectedCellIndex(dates, "2026-12-01")).toBe(-1);
  });
});

describe("tap wiring on iOS", () => {
  it("counts a tap that moved a few pixels", () => {
    expect(TAP_SLOP_PX).toBeGreaterThan(PAGE_LOCK_PX);
    expect(isTapMovement(0, 0)).toBe(true);
    expect(isTapMovement(3, -4)).toBe(true);
    expect(isTapMovement(TAP_SLOP_PX, 0)).toBe(true);
    expect(isTapMovement(TAP_SLOP_PX + 1, 0)).toBe(false);
  });

  it("suppresses only a real drag, never a jittery tap or an untracked pointer", () => {
    expect(shouldSuppressClick(null, 80, 10)).toBe(false);
    expect(shouldSuppressClick("x", 4, 0)).toBe(false);
    expect(shouldSuppressClick("x", 40, 0)).toBe(true);
    expect(shouldSuppressClick("y", 0, 40)).toBe(true);
  });
});

describe("week/month drag", () => {
  it("follows the finger across the height difference and rubber-bands past the ends", () => {
    expect(dragProgress(0, 50, 200)).toBeCloseTo(0.25);
    expect(dragProgress(1, -100, 200)).toBeCloseTo(0.5);
    const over = dragProgress(0, 400, 200);
    expect(over).toBeGreaterThan(1);
    expect(over).toBeLessThan(1.15);
    expect(dragProgress(0, -400, 200)).toBeLessThan(0);
    expect(dragProgress(0, -400, 200)).toBeGreaterThan(-0.15);
    expect(dragProgress(1, 30, 0)).toBe(1);
  });

  it("settles by position, unless the release is a flick", () => {
    expect(settleMode(0.6, 0)).toBe("month");
    expect(settleMode(0.4, 0)).toBe("week");
    expect(settleMode(0.2, MODE_FLICK)).toBe("month");
    expect(settleMode(0.9, -MODE_FLICK)).toBe("week");
  });

  it("takes only the direction that changes the view, unless it starts on the grabber", () => {
    expect(claimsModeDrag("week", 0, 20, false)).toBe(true);
    expect(claimsModeDrag("week", 0, -20, false)).toBe(false);
    expect(claimsModeDrag("month", 0, -20, false)).toBe(true);
    expect(claimsModeDrag("month", 0, 20, false)).toBe(false);
    expect(claimsModeDrag("month", 0, 20, true)).toBe(true);
  });

  it("ignores taps and mostly-horizontal drags (those page the calendar)", () => {
    expect(claimsModeDrag("week", 0, MODE_LOCK_PX - 1, true)).toBe(false);
    expect(claimsModeDrag("week", 30, 20, false)).toBe(false);
  });

  it("measures release speed over the last 100ms only", () => {
    expect(releaseVelocity([{ y: 0, t: 0 }])).toBe(0);
    expect(releaseVelocity([{ y: 0, t: 0 }, { y: 0, t: 300 }, { y: 50, t: 400 }])).toBeCloseTo(0.5);
    expect(releaseVelocity([{ y: 100, t: 0 }, { y: 60, t: 40 }, { y: 20, t: 80 }])).toBeCloseTo(-1);
  });
});

describe("measured calendar height", () => {
  it("rejects readings that cannot be trusted and rounds up real ones", () => {
    expect(validHeight(undefined)).toBe(null);
    expect(validHeight(null)).toBe(null);
    expect(validHeight(0)).toBe(null);
    expect(validHeight(-5)).toBe(null);
    expect(validHeight(Number.NaN)).toBe(null);
    expect(validHeight(Number.POSITIVE_INFINITY)).toBe(null);
    expect(validHeight(120.2)).toBe(121);
  });

  it("takes the height only from the active page", () => {
    const heights = { week: 112, month: 340 };
    expect(activeHeight("week", heights)).toBe(112);
    expect(activeHeight("month", heights)).toBe(340);
    // An unmeasured page never makes the calendar fall back to the tall page.
    expect(activeHeight("week", { week: null, month: 340 })).toBe(null);
    expect(activeHeight("month", { week: 112, month: null })).toBe(null);
  });

  it("ignores subpixel observer jitter but notices a real change or a lost reading", () => {
    expect(heightDiffers(112, 112.4)).toBe(false);
    expect(heightDiffers(112, 113)).toBe(true);
    expect(heightDiffers(112, null)).toBe(true);
    expect(heightDiffers(null, null)).toBe(false);
  });

  it("puts exactly one page in flow", () => {
    expect(pageInFlow("week", "week")).toBe(true);
    expect(pageInFlow("week", "month")).toBe(false);
    expect(pageInFlow("month", "month")).toBe(true);
    expect(pageInFlow("month", "week")).toBe(false);
  });
});

describe("calendar stylesheet", () => {
  it("does not use fr rows to collapse the calendar, and never animates its height", async () => {
    const styles = await calendarCss();
    const pages = /\.cal-pages\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(pages).not.toMatch(/\b\d+(?:\.\d+)?fr\b/);
    expect(styles).not.toMatch(/\.cal-pages\[data-mode[^\]]*\]\s*\{[^}]*\b\d+(?:\.\d+)?fr\b/);
    expect(pages).toContain("position: relative");
    expect(pages).toContain("isolation: isolate");
    expect(styles).not.toMatch(/transition:\s*height/);
    expect(styles).not.toContain("data-measured");
  });

  it("lifts the clip only while the fold runs, and keeps the header uncovered", async () => {
    const styles = await calendarCss();
    const fold = /\.cal-pages\[data-fold\]\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(fold).toContain("overflow: visible");
    expect(fold).toContain("clip-path: inset(0 0 -100vh 0)");
    const promoted = /\.cal-pages\[data-fold\] \.cal-page\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(promoted).toContain("will-change: transform, opacity");
    // Layers are not promoted at rest.
    const page = /\.cal-page\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(page).not.toContain("will-change");
  });

  it("pages as a three-panel carousel moved by transform alone, with no fade", async () => {
    const styles = await calendarCss();
    const track = /\.cal-track\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(track).toContain("display: flex");
    expect(track).toContain("translate3d(-100%, 0, 0)");
    expect(/\.cal-panel\s*\{([^}]*)\}/.exec(styles)?.[1]).toContain("flex: 0 0 100%");
    expect(styles).not.toContain("cal-enter");
    expect(styles).not.toContain("cal-exit");
  });

  it("takes the inactive page out of flow, hit testing and the accessibility tree", async () => {
    const styles = await calendarCss();
    const active = /\.cal-page\[data-active="true"\]\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    const inactive = /\.cal-page\[data-active="false"\]\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(active).toContain("position: relative");
    expect(inactive).toContain("position: absolute");
    expect(inactive).toContain("pointer-events: none");
    expect(inactive).toContain("visibility: hidden");
  });
});

describe("fold paint and settle", () => {
  it("uses the shared iOS sheet curve and the shared sheet token", () => {
    expect(SHEET_CURVE).toBe("cubic-bezier(0.32, 0.72, 0, 1)");
    expect(SHEET_CURVE).toBe(MOTION_EASE.ios);
    expect(SHEET_MS).toBe(MOTION_MS.sheet);
    expect(SHEET_MS_MIN).toBe(MOTION_MS.base);
  });

  it("settles in full time unless the release was a flick, which carries its speed on", () => {
    expect(settleDuration(200, 0)).toBe(SHEET_MS);
    expect(settleDuration(200, MODE_FLICK - 0.01)).toBe(SHEET_MS);
    expect(settleDuration(0, 2)).toBe(SHEET_MS);
    const flick = settleDuration(200, 1);
    expect(flick).toBeLessThan(SHEET_MS);
    expect(flick).toBeGreaterThanOrEqual(SHEET_MS_MIN);
    expect(settleDuration(200, -1)).toBe(flick);
    expect(settleDuration(10, 5)).toBe(SHEET_MS_MIN);
  });

  it("moves the sheet by the progress it has travelled from the laid-out spot", () => {
    expect(foldOffset(0.5, 0, 280)).toBeCloseTo(140);
    expect(foldOffset(1, 0, 280)).toBeCloseTo(280);
    // Laid out as a month: closing pulls the sheet up (negative).
    expect(foldOffset(0, 1, 280)).toBeCloseTo(-280);
    expect(foldOffset(1, 1, 280)).toBe(0);
    expect(foldOffset(0.5, 0, 0)).toBe(0);
    // A rubber-banded drag overshoots a little.
    expect(foldOffset(1.1, 0, 200)).toBeCloseTo(220);
  });

  it("slides the week row into its month row while the month fades in", () => {
    const week = foldPaint(0, 80);
    expect(week).toMatchObject({ weekY: 0, weekOpacity: 1, weekLetters: 1, monthOpacity: 0 });
    expect(week.monthY).toBeCloseTo(-80);
    const month = foldPaint(1, 80);
    expect(month.weekY).toBeCloseTo(80);
    expect(month.weekOpacity).toBe(0);
    expect(month.weekLetters).toBe(0);
    expect(month.monthY).toBeCloseTo(0);
    expect(month.monthOpacity).toBe(1);
    const mid = foldPaint(0.5, 80);
    expect(mid.weekY).toBeCloseTo(40);
    expect(mid.monthOpacity).toBeGreaterThan(0);
    expect(mid.monthOpacity).toBeLessThan(1);
  });

  it("never paints the pages outside week..month, even when the drag overshoots", () => {
    expect(foldPaint(1.2, 80)).toEqual(foldPaint(1, 80));
    expect(foldPaint(-0.2, 80)).toEqual(foldPaint(0, 80));
  });
});

describe("carousel paging", () => {
  const W = 390;

  it("keeps the track within one page of centre", () => {
    expect(clampTrack(120, W)).toBe(120);
    expect(clampTrack(-900, W)).toBe(-W);
    expect(clampTrack(900, W)).toBe(W);
  });

  it("commits past a quarter of the width, and springs back below it", () => {
    expect(PAGE_COMMIT_RATIO).toBe(0.25);
    expect(pageSettleStep(-(W * 0.25), W, 0)).toBe(1);
    expect(pageSettleStep(-(W * 0.25 - 1), W, 0)).toBe(0);
    expect(pageSettleStep(W * 0.25, W, 0)).toBe(-1);
    expect(pageSettleStep(W * 0.1, W, 0)).toBe(0);
  });

  it("pages a short drag on a flick, in the direction of the flick", () => {
    expect(pageSettleStep(-20, W, -PAGE_FLICK)).toBe(1);
    expect(pageSettleStep(20, W, PAGE_FLICK)).toBe(-1);
    expect(pageSettleStep(-20, W, -(PAGE_FLICK - 0.05))).toBe(0);
  });

  it("does nothing without a width or a drag", () => {
    expect(pageSettleStep(-100, 0, -1)).toBe(0);
    expect(pageSettleStep(0, W, -1)).toBe(0);
  });
});
