/** Tiny haptic feedback. Android WebViews expose `navigator.vibrate`; iOS
 *  WKWebView does not, so every call is a safe no-op there (and under SSR,
 *  tests, or when the user has asked for reduced motion). No native plugin. */
function buzz(pattern: number | number[]): void {
  try {
    if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") return;
    navigator.vibrate(pattern);
  } catch {
    // Some WebViews throw when vibration is blocked; feedback is optional.
  }
}

/** A light tick: swipe threshold, drag pickup. */
export function tap(): void {
  buzz(6);
}

/** A slightly fuller double pulse: a task checked, a swipe committed. */
export function success(): void {
  buzz([8, 40, 12]);
}
