import { useEffect } from "react";

/** Popovers mark themselves so a global Escape handler can leave them the
 *  first chance to close before a whole menu page is dismissed. */
export const POPUP_OPEN_ATTR = "data-popup-open";

export function hasOpenPopup(root: Document = document): boolean {
  return root.querySelector(`[${POPUP_OPEN_ATTR}]`) !== null;
}

/** Install a capture-phase Escape handler while a menu is open. Capture runs
 *  before the shell's bubble handler, and stopPropagation keeps that same
 *  keypress from also closing the page underneath. */
export function useEscapeCloses(open: boolean, close: () => void): void {
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, close]);
}
