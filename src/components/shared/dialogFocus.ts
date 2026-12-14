import { useEffect, type RefObject } from "react";

/** Focusable descendants we cycle through while a modal is open. Hidden or
 *  inert controls are skipped so a closing panel cannot take focus. */
export const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export function focusableIn(dialog: Element | null): Element[] {
  return Array.from(dialog?.querySelectorAll<Element>(FOCUSABLE_SELECTOR) ?? []).filter(
    (el) => el.getAttribute("aria-hidden") !== "true" && !el.hasAttribute("inert"),
  );
}

/** Pure Tab step: the element focus should move to, or null when the browser
 *  can handle Tab itself. Focus wraps at both ends and is pulled back inside
 *  if it ever escaped the dialog. */
export function tabTarget(
  event: { key: string; shiftKey: boolean },
  dialog: Element | null,
  active: Element | null,
): Element | null {
  if (event.key !== "Tab") return null;
  const focusable = focusableIn(dialog);
  if (focusable.length === 0) return dialog;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  // The dialog container itself is a valid initial focus (tabIndex=-1). Treat
  // it as sitting at the near edge so the first Tab enters the dialog and the
  // first Shift+Tab lands on the last control instead of leaking to the
  // backdrop.
  if (active === dialog) return event.shiftKey ? last : first;
  if (!dialog?.contains(active)) return event.shiftKey ? last : first;
  if (event.shiftKey && active === first) return last;
  if (!event.shiftKey && active === last) return first;
  return null;
}

/**
 * Whether a dialog's focus trap should be armed. `target` is what the dialog
 * shows *now*, never the last content kept around for its exit animation: once
 * the dialog is gone the hook must release, because its effect only re-runs
 * when this flag changes back to true. A flag that stayed true after a close
 * (the shown-content state outliving the sheet) left focus behind on reopen
 * and let Tab walk out of the dialog.
 */
export function dialogFocusActive(target: unknown, closing: boolean): boolean {
  return Boolean(target) && !closing;
}

/** Modal focus contract for the two sheets that own Escape: move focus in on
 *  open, keep Tab inside, and return focus to the trigger when the sheet
 *  closes (including the exit animation, hence `!closing` from callers).
 *  `returnRef` overrides the trigger for menus opened by touch, where the
 *  browser often left focus on `body` rather than the pressed button. */
export function useDialogFocus(
  open: boolean,
  dialogRef: RefObject<HTMLElement | null>,
  preferredRef?: RefObject<HTMLElement | null>,
  returnRef?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!open) return;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const dialog = dialogRef.current;
    const initial = preferredRef?.current ?? focusableIn(dialog)[0] ?? dialog;
    (initial as HTMLElement | null)?.focus();

    function onKeyDown(event: KeyboardEvent) {
      const target = tabTarget(event, dialog, document.activeElement);
      if (!target) return;
      event.preventDefault();
      (target as HTMLElement).focus();
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      const target = returnRef?.current ?? trigger;
      if (target?.isConnected) target.focus();
    };
  }, [open, dialogRef, preferredRef, returnRef]);
}
