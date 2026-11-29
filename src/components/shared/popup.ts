import {
  useCallback,
  useEffect,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject,
} from "react";

/** Popovers mark themselves so a global Escape handler can leave them the
 *  first chance to close before a whole menu page is dismissed. */
export const POPUP_OPEN_ATTR = "data-popup-open";
export const MENU_ITEM_SELECTOR = '[role="menuitem"]';

/** True while an open popover is on screen. A node kept mounted for its exit
 *  animation carries `.closing` and no longer owns input. */
export function hasOpenPopup(root: Document = document): boolean {
  return root.querySelector(`[${POPUP_OPEN_ATTR}]:not(.closing)`) !== null;
}

/** Portalled popovers are appended in mount order, so the last non-closing
 *  node is the topmost one. Used to keep Escape from closing a lower menu. */
export function isTopmostPopup(node: Element | null, root: Document = document): boolean {
  if (!node) return false;
  const open = Array.from(root.querySelectorAll(`[${POPUP_OPEN_ATTR}]:not(.closing)`));
  return open.length === 0 || open[open.length - 1] === node;
}

/** Roving tabindex for `role="menu"`: arrows wrap, Home/End jump to the ends.
 *  Returns null for keys the menu does not own. Pure so it can be tested in the
 *  repo's node-only test suite. */
export function nextMenuIndex(key: string, current: number, count: number): number | null {
  if (count <= 0) return null;
  switch (key) {
    case "ArrowDown":
      return (current + 1 + count) % count;
    case "ArrowUp":
      return current <= 0 ? count - 1 : current - 1;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return null;
  }
}

function menuItems(root: HTMLElement | null): HTMLElement[] {
  return Array.from(root?.querySelectorAll<HTMLElement>(MENU_ITEM_SELECTOR) ?? []);
}

/** Capture-phase Escape handler while a menu is open. Capture runs before the
 *  shell's bubble handler; `stopImmediatePropagation` also stops any other open
 *  popup's handler on the same window, so only one menu closes per keypress. */
export function useEscapeCloses(
  open: boolean,
  close: () => void,
  nodeRef?: RefObject<Element | null>,
): void {
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      if (nodeRef && !isTopmostPopup(nodeRef.current)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, close, nodeRef]);
}

/** Keyboard contract shared by every `role="menu"` popover: focus the first
 *  item on open, move focus with arrows/Home/End (one tab stop), and put focus
 *  back on the trigger when the menu closes. Callers still close their menu
 *  from item/backdrop clicks through the returned `close`. */
export function useMenuKeyboard(
  open: boolean,
  popoverRef: RefObject<HTMLElement | null>,
  triggerRef: RefObject<HTMLElement | null>,
  setOpen: (next: boolean) => void,
): { close: () => void; onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void } {
  const close = useCallback(() => {
    triggerRef.current?.focus();
    setOpen(false);
  }, [setOpen, triggerRef]);

  useEscapeCloses(open, close, popoverRef);

  useEffect(() => {
    if (!open) return;
    const items = menuItems(popoverRef.current);
    items.forEach((item, i) => {
      item.tabIndex = i === 0 ? 0 : -1;
    });
    items[0]?.focus();
  }, [open, popoverRef]);

  const onKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>) => {
      const items = menuItems(popoverRef.current);
      if (items.length === 0) return;
      const current = items.indexOf(document.activeElement as HTMLElement);
      const next = nextMenuIndex(event.key, current, items.length);
      if (next === null) return;
      event.preventDefault();
      event.stopPropagation();
      items.forEach((item, i) => {
        item.tabIndex = i === next ? 0 : -1;
      });
      items[next].focus();
    },
    [popoverRef],
  );

  return { close, onKeyDown };
}
