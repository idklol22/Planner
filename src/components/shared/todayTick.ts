import { useEffect, useState } from "react";
import { todayISO, type ISODate } from "../../domain/dates";

/** Re-render at local midnight (and on resume) so "Today", habit ghosts and
 *  the calendar's current-day mark follow the real day when the app stays open.
 *  Returns the current date so callers can key snapshots and rollovers off it. */
export function useTodayTick(): ISODate {
  const [today, setToday] = useState<ISODate>(todayISO);
  useEffect(() => {
    let timer = 0;
    let current = todayISO();
    const schedule = () => {
      window.clearTimeout(timer);
      const now = new Date();
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
      timer = window.setTimeout(check, Math.max(1000, midnight.getTime() - now.getTime()));
    };
    function check() {
      const next = todayISO();
      if (next !== current) {
        current = next;
        setToday(next);
      }
      schedule();
    }
    schedule();
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  return today;
}
