/**
 * Placement for the day-view chip popover (GQ pass 1).
 *
 * The popover is fixed-positioned and anchored to its chip, so it must be
 * clamped against the *visual* viewport: on iOS the keyboard shrinks what is
 * visible without resizing the layout viewport, and with `viewport-fit=cover`
 * the notch/home area still eats into the edges. Keeping this pure makes the
 * clamp (offset origin, flip decision, safe-area insets, height cap) testable
 * without a DOM.
 */
export interface ChipPopoverAnchor {
  top: number;
  bottom: number;
  left: number;
}

export interface ChipPopoverSize {
  width: number;
  /** Natural content height; the placement caps it to the visible area. */
  height: number;
}

/** Visible box: `visualViewport`'s offset origin and size when available. */
export interface ChipPopoverViewport {
  top: number;
  left: number;
  width: number;
  height: number;
}

/** Safe-area insets (notch, home indicator, landscape edges), in px. */
export interface ChipPopoverInsets {
  top?: number;
  right?: number;
  bottom?: number;
  left?: number;
}

export interface ChipPopoverPlacement {
  top: number;
  left: number;
  /** True when the popover was flipped above its anchor. */
  above: boolean;
  /** Inline max-height: the menu scrolls inside this instead of running under
   *  the keyboard (the visual viewport can be much shorter than the layout one). */
  maxHeight: number;
}

/** Space between the chip and the popover, and the minimum screen edge. */
export const CHIP_POP_GAP = 4;
export const CHIP_POP_EDGE = 8;

/** The menu never takes more than this share of the visible height. */
export const CHIP_POP_MAX_FRACTION = 0.7;

/** Even in an absurdly short viewport, keep a usable scrolling menu. */
export const CHIP_POP_MIN_HEIGHT = 120;

export function placeChipPopover(
  anchor: ChipPopoverAnchor,
  size: ChipPopoverSize,
  viewport: ChipPopoverViewport,
  insets: ChipPopoverInsets = {},
): ChipPopoverPlacement {
  const safeTop = insets.top ?? 0;
  const safeRight = insets.right ?? 0;
  const safeBottom = insets.bottom ?? 0;
  const safeLeft = insets.left ?? 0;

  const viewportBottom = viewport.top + viewport.height;
  const viewportRight = viewport.left + viewport.width;
  const minTop = Math.max(viewport.top, safeTop) + CHIP_POP_EDGE;
  const maxBottom = viewportBottom - safeBottom;
  const minLeft = viewport.left + safeLeft + CHIP_POP_EDGE;
  const maxRight = viewportRight - safeRight;

  // Cap the height to what is actually visible (the keyboard may leave far
  // less than the layout viewport), and keep the menu's own 70% design cap.
  const cap = Math.max(
    CHIP_POP_MIN_HEIGHT,
    Math.min(
      maxBottom - minTop,
      Math.round(viewport.height * CHIP_POP_MAX_FRACTION),
    ),
  );
  const height = Math.min(size.height, cap);

  const below = anchor.bottom + CHIP_POP_GAP;
  const above = anchor.top - CHIP_POP_GAP - height;
  // Only flip when the flipped box still starts inside the visible (and
  // safe) region; otherwise clamping below is the least-bad placement.
  const flip = below + height + CHIP_POP_EDGE > maxBottom && above >= minTop;
  const top = flip
    ? Math.max(minTop, above)
    : Math.max(minTop, Math.min(below, maxBottom - height - CHIP_POP_EDGE));
  const left = Math.max(minLeft, Math.min(anchor.left, maxRight - size.width - CHIP_POP_EDGE));
  // The flip decision may still leave the box past the bottom edge (its top is
  // inside the safe area but its capped height is not): trim to the space left
  // under it, never below the usable minimum.
  const maxHeight = Math.max(CHIP_POP_MIN_HEIGHT, Math.min(cap, maxBottom - top));

  return { top, left, above: flip, maxHeight };
}

/**
 * Whether the chip popover's exit snapshots may be dropped. The snapshots
 * (`shownChipMenu` / `shownConfirmFor` / `shownConfirmSubject` in
 * CategoryGoals) mirror the live menu/confirm state during render so the
 * closing popover can fade its real content out. Clearing them is only
 * safe once the popover has unmounted AND every live source is clear:
 * the goal sheet's own delete confirms set the live confirm state while
 * the popover is unmounted, so clearing on unmount alone re-set the
 * snapshot on the next pass and looped forever ("Too many re-renders").
 */
export interface ChipPopSnapshotLive {
  /** The popover presence is still mounted (open or exiting). */
  mounted: boolean;
  chipMenuFor: boolean;
  confirmDeleteFor: boolean;
  confirmDeleteSubject: boolean;
}

export function canClearChipPopSnapshots(live: ChipPopSnapshotLive): boolean {
  return !live.mounted && !live.chipMenuFor && !live.confirmDeleteFor && !live.confirmDeleteSubject;
}
