/** The profile circles are one tab stop: plain navigation keys move and select.
 *  Modified arrows belong to the browser or OS (back/forward, word movement),
 *  so they must never switch profiles underneath the day view. */
const NAV_KEYS = new Set(["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"]);

export function isPlainProfileKey(
  event: {
    key: string;
    altKey?: boolean;
    metaKey?: boolean;
    ctrlKey?: boolean;
    shiftKey?: boolean;
  },
): boolean {
  if (event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return false;
  return NAV_KEYS.has(event.key);
}
