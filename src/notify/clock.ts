/** The notification code's clock. Real time unless the `?e2e=1` harness moves it. */
let offsetMs = 0;
export const notifyNow = (): Date => new Date(Date.now() + offsetMs);
/** Test harness only: shift "now" by `ms` (cumulative). */
export function advanceNotifyClock(ms: number): void {
  offsetMs += ms;
}
