/** The app is a fixed full-screen frame: it must never be panned sideways.
 *  `overflow: hidden` still lets focus(), scrollIntoView and iOS keyboard handling
 *  scroll the root by a few pixels, which leaves the whole app shifted left with a
 *  gap on the right until it is restarted. Anything that scrolls a root-level
 *  element is snapped straight back. */
export function installNoPan(): () => void {
  const reset = () => {
    const root = document.getElementById("root");
    for (const el of [document.documentElement, document.body, root]) {
      if (el && (el.scrollLeft !== 0 || el.scrollTop !== 0)) {
        el.scrollLeft = 0;
        el.scrollTop = 0;
      }
    }
    if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
  };
  const onScroll = (e: Event) => {
    const t = e.target as Node | null;
    if (t === document || t === document.documentElement || t === document.body) return reset();
    if (t instanceof HTMLElement && (t.id === "root" || t.classList.contains("app-viewport"))) {
      t.scrollLeft = 0;
      t.scrollTop = 0;
    }
  };
  const vv = window.visualViewport;
  document.addEventListener("scroll", onScroll, true);
  window.addEventListener("scroll", reset, { passive: true });
  window.addEventListener("resize", reset);
  window.addEventListener("focusin", () => requestAnimationFrame(reset));
  window.addEventListener("pageshow", reset);
  document.addEventListener("visibilitychange", reset);
  vv?.addEventListener("scroll", reset);
  vv?.addEventListener("resize", reset);
  return () => {
    document.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("scroll", reset);
    window.removeEventListener("resize", reset);
    window.removeEventListener("pageshow", reset);
    document.removeEventListener("visibilitychange", reset);
    vv?.removeEventListener("scroll", reset);
    vv?.removeEventListener("resize", reset);
  };
}
