import { describe, expect, it } from "vitest";
import {
  CHIP_POP_EDGE,
  CHIP_POP_GAP,
  CHIP_POP_MAX_FRACTION,
  CHIP_POP_MIN_HEIGHT,
  canClearChipPopSnapshots,
  placeChipPopover,
} from "./chipPopover";

const size = { width: 256, height: 120 };
const anchor = { top: 300, bottom: 344, left: 40 };

describe("chip popover placement (GQ pass 1)", () => {
  it("sits below the chip when there is room", () => {
    const placed = placeChipPopover(anchor, size, { top: 0, left: 0, width: 390, height: 844 });
    expect(placed.above).toBe(false);
    expect(placed.top).toBe(anchor.bottom + CHIP_POP_GAP);
    expect(placed.left).toBe(anchor.left);
  });

  it("flips above the chip when the bottom is cramped but the top is not", () => {
    const placed = placeChipPopover(anchor, size, { top: 0, left: 0, width: 390, height: 400 });
    expect(placed.above).toBe(true);
    expect(placed.top).toBe(anchor.top - CHIP_POP_GAP - size.height);
  });

  it("never flips above the visible viewport when the page is scrolled with the keyboard open", () => {
    // iOS keyboard: the visual viewport starts partway down the layout page
    // (offsetTop > 0). A chip near that origin has no room above it inside the
    // visible region, so flipping there would put the menu under the keyboard.
    const viewport = { top: 260, left: 0, width: 390, height: 320 };
    const placed = placeChipPopover({ top: 280, bottom: 324, left: 40 }, size, viewport);
    expect(placed.above).toBe(false);
    expect(placed.top).toBeGreaterThanOrEqual(viewport.top + CHIP_POP_EDGE);
  });

  it("keeps clear of the notch and the home indicator", () => {
    const viewport = { top: 0, left: 0, width: 390, height: 844 };
    const placed = placeChipPopover({ top: 40, bottom: 84, left: 40 }, size, viewport, {
      top: 47,
      bottom: 34,
    });
    expect(placed.top).toBeGreaterThanOrEqual(47 + CHIP_POP_EDGE);
    expect(placed.top + size.height).toBeLessThanOrEqual(844 - 34);
  });

  it("clamps horizontally inside the visual viewport and landscape safe areas", () => {
    const viewport = { top: 0, left: 44, width: 700, height: 390 };
    const insets = { left: 44, right: 44 };
    const right = placeChipPopover({ top: 100, bottom: 144, left: 690 }, size, viewport, insets);
    expect(right.left + size.width).toBeLessThanOrEqual(44 + 700 - 44);
    const left = placeChipPopover({ top: 100, bottom: 144, left: -20 }, size, viewport, insets);
    expect(left.left).toBeGreaterThanOrEqual(44 + 44 + CHIP_POP_EDGE);
  });

  it("keeps the menu on-screen even when it is taller than the visible area", () => {
    const placed = placeChipPopover(anchor, { width: 256, height: 500 }, {
      top: 0,
      left: 0,
      width: 390,
      height: 400,
    });
    expect(placed.top).toBeGreaterThanOrEqual(CHIP_POP_EDGE);
  });

  it("caps the menu height to the visual viewport so the keyboard cannot cover it", () => {
    const tall = { width: 256, height: 500 };
    // Full screen: the design cap (70%) still decides.
    const full = placeChipPopover(anchor, tall, { top: 0, left: 0, width: 390, height: 844 });
    expect(full.maxHeight).toBeLessThanOrEqual(Math.round(844 * CHIP_POP_MAX_FRACTION));
    expect(full.top + full.maxHeight).toBeLessThanOrEqual(844);

    // Keyboard open: the visible height wins and the box ends above it.
    const keyboard = placeChipPopover(anchor, tall, { top: 0, left: 0, width: 390, height: 320 });
    expect(keyboard.maxHeight).toBeLessThanOrEqual(320);
    expect(keyboard.top + keyboard.maxHeight).toBeLessThanOrEqual(320);

    // Notch and home indicator come off the visible box too.
    const notched = placeChipPopover(anchor, tall, { top: 0, left: 0, width: 390, height: 320 }, {
      top: 47,
      bottom: 34,
    });
    expect(notched.top + notched.maxHeight).toBeLessThanOrEqual(320 - 34);

    // A tiny viewport never collapses the menu to nothing.
    const tiny = placeChipPopover(anchor, size, { top: 0, left: 0, width: 390, height: 80 });
    expect(tiny.maxHeight).toBe(CHIP_POP_MIN_HEIGHT);
  });
});

/**
 * Regression (PF review): the chip popover exit snapshots are synced from
 * the live menu/confirm state during render. Clearing them whenever the
 * popover was unmounted looped forever when a confirm was opened from
 * inside the goal sheet (live state set, popover unmounted): sync set the
 * snapshot, clear dropped it, sync set it again — "Too many re-renders".
 * The harness below replays CategoryGoals' sync + guarded clear passes
 * until a pass changes nothing; the old unguarded clear never settles.
 */
describe("chip popover snapshot clear guard (PF review)", () => {
  interface Live {
    chipMenuFor: string | null;
    confirmDeleteFor: string | null;
    confirmDeleteSubject: boolean;
  }
  interface Snapshot {
    shownChipMenu: string | null;
    shownConfirmFor: string | null;
    shownConfirmSubject: boolean;
  }
  const EMPTY: Snapshot = { shownChipMenu: null, shownConfirmFor: null, shownConfirmSubject: false };
  const CLEARED: Live = { chipMenuFor: null, confirmDeleteFor: null, confirmDeleteSubject: false };

  function settle(live: Live, mounted: boolean, initial: Snapshot): Snapshot {
    const shown = { ...initial };
    for (let pass = 0; pass < 10; pass++) {
      let changed = false;
      if (live.chipMenuFor && live.chipMenuFor !== shown.shownChipMenu) {
        shown.shownChipMenu = live.chipMenuFor;
        changed = true;
      }
      if (live.confirmDeleteFor && live.confirmDeleteFor !== shown.shownConfirmFor) {
        shown.shownConfirmFor = live.confirmDeleteFor;
        changed = true;
      }
      if (live.confirmDeleteSubject && !shown.shownConfirmSubject) {
        shown.shownConfirmSubject = true;
        changed = true;
      }
      if (
        canClearChipPopSnapshots({
          mounted,
          chipMenuFor: !!live.chipMenuFor,
          confirmDeleteFor: !!live.confirmDeleteFor,
          confirmDeleteSubject: live.confirmDeleteSubject,
        })
      ) {
        if (shown.shownChipMenu) {
          shown.shownChipMenu = null;
          changed = true;
        }
        if (shown.shownConfirmFor) {
          shown.shownConfirmFor = null;
          changed = true;
        }
        if (shown.shownConfirmSubject) {
          shown.shownConfirmSubject = false;
          changed = true;
        }
      }
      if (!changed) return shown;
    }
    throw new Error("chip popover snapshots never settled (render loop)");
  }

  it("only clears snapshots once unmounted with every live source clear", () => {
    const base = { mounted: false, chipMenuFor: false, confirmDeleteFor: false, confirmDeleteSubject: false };
    expect(canClearChipPopSnapshots(base)).toBe(true);
    expect(canClearChipPopSnapshots({ ...base, mounted: true })).toBe(false);
    expect(canClearChipPopSnapshots({ ...base, chipMenuFor: true })).toBe(false);
    expect(canClearChipPopSnapshots({ ...base, confirmDeleteFor: true })).toBe(false);
    expect(canClearChipPopSnapshots({ ...base, confirmDeleteSubject: true })).toBe(false);
  });

  it("settles with the confirm showing for the goal sheet's Delete subject", () => {
    // Sheet mounted, popover unmounted, live subject confirm set by the
    // sheet header's Delete button.
    const shown = settle({ ...CLEARED, confirmDeleteSubject: true }, false, EMPTY);
    expect(shown.shownConfirmSubject).toBe(true);
    // Cancel (and closeSheet) clear the live state: the guarded clear then
    // runs and the snapshot drops instead of fighting the sync.
    expect(settle(CLEARED, false, shown)).toEqual(EMPTY);
  });

  it("settles with the confirm showing for the heading sheet's Delete heading", () => {
    // Sheet mounted, popover unmounted (the confirm is anchored to the
    // sheet's own heading), live heading confirm set by Delete heading.
    const shown = settle({ ...CLEARED, confirmDeleteFor: "group-1" }, false, EMPTY);
    expect(shown.shownConfirmFor).toBe("group-1");
    // Cancel returns: live state cleared, snapshot cleared on the next pass.
    expect(settle(CLEARED, false, shown)).toEqual(EMPTY);
  });

  it("settles for a chip menu opened behind the sheet", () => {
    const shown = settle({ ...CLEARED, chipMenuFor: "standalone:cat-1" }, false, EMPTY);
    expect(shown.shownChipMenu).toBe("standalone:cat-1");
    expect(settle(CLEARED, false, shown)).toEqual(EMPTY);
  });

  it("keeps the snapshot through the popover exit, then drops it", () => {
    const open = settle({ ...CLEARED, chipMenuFor: "standalone:cat-1" }, true, EMPTY);
    // Live state cleared by the close, but the exit is still mounted.
    expect(settle(CLEARED, true, open)).toEqual(open);
    // Fully unmounted with live state clear: snapshots drop.
    expect(settle(CLEARED, false, open)).toEqual(EMPTY);
  });
});
