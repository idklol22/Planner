/**
 * Fresh-open tap guard for the goal sheet (GQ pass 2).
 *
 * A double-tap on a chip opens the sheet on the first tap; the second tap
 * (typically 200-300 ms later, while the entrance animation is still running)
 * lands on whatever the sheet has just put under the finger: the backdrop,
 * the header's Close/Rename/Delete, a goal tick or title, the options button,
 * or the add field. The backdrop alone is not enough because the sheet panel
 * paints above it, so both the backdrop and the sheet surface ignore taps for
 * this short window after a fresh open.
 */
export const SHEET_DOUBLE_TAP_MS = 350;

/**
 * True while a sheet opened at `openedAt` is still inside its fresh-open
 * window at `now`. `openedAt` 0 (nothing opened yet) never ignores a tap.
 * Pure, so the window is testable without a DOM.
 */
export function sheetTapIgnored(openedAt: number, now: number): boolean {
  if (!openedAt) return false;
  const elapsed = now - openedAt;
  // A backwards clock jump must not lock the sheet: only a real, forward
  // elapsed time inside the window ignores the tap.
  return elapsed >= 0 && elapsed < SHEET_DOUBLE_TAP_MS;
}
