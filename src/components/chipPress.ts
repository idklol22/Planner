/**
 * Long-press click suppression for goal chips (GQ pass 1 follow-up).
 *
 * When a chip's long-press menu fires, the finger-up that follows produces a
 * click on the chip that must not also open the sheet behind the menu. The
 * suppression is therefore recorded against the chip that fired and the
 * moment it fired: only a click on that same chip, arriving promptly, is
 * swallowed. A bare boolean latch (the previous `pressFired` ref) survived a
 * press that ended outside the chip — no click ever arrived to clear it — and
 * then swallowed the next genuine activation, including a keyboard or
 * screen-reader click, which arrives with no pointer events to reset it.
 */
export interface ChipPressFire {
  /** Chip id (`data-goal-chip`) whose long-press fired; null when idle. */
  chipId: string | null;
  /** `Date.now()` when it fired; 0 when idle. */
  firedAt: number;
}

export const IDLE_CHIP_PRESS: ChipPressFire = { chipId: null, firedAt: 0 };

/** How long after a long-press its trailing click may still be swallowed. */
export const CHIP_CLICK_SUPPRESS_MS = 1000;

/** True only for the prompt click trailing this chip's own long-press. A
 *  backwards clock jump (NTP correction) must not leave the latch "in the
 *  future" and swallow a later genuine activation, so a negative elapsed
 *  time is treated as expired. */
export function chipClickSuppressed(fire: ChipPressFire, chipId: string, now: number): boolean {
  if (fire.chipId !== chipId || fire.firedAt <= 0) return false;
  const elapsed = now - fire.firedAt;
  return elapsed >= 0 && elapsed <= CHIP_CLICK_SUPPRESS_MS;
}

/**
 * Re-arm the suppression window when the finger/button is released. The menu
 * opens 500ms into the hold, but the trailing click only comes at release: a
 * hold longer than the window would otherwise leave it unsuppressed and the
 * click would open the sheet behind the just-opened menu. Other chips (and an
 * idle latch) are returned untouched. Pure.
 */
export function refreshedChipPress(fire: ChipPressFire, chipId: string, now: number): ChipPressFire {
  return fire.chipId === chipId ? { ...fire, firedAt: now } : fire;
}

/**
 * A context menu stands in for a long-press only on touch/pen. A mouse
 * right-click or the keyboard context-menu key must not arm the click
 * suppression latch: the activation that follows them (Enter, a screen-reader
 * click) has no pointerdown to reset it.
 */
export function contextMenuArmsSuppression(pointerType: string | null): boolean {
  return pointerType === "touch" || pointerType === "pen";
}
