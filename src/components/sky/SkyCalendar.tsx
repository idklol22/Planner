import { useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { addDays, addMonths, monthGrid, sameMonth, weekdayLabels, type ISODate } from "../../domain/dates";
import { dayTiles } from "../../domain/calendar";
import type { Category, Task } from "../../domain/model";
import { useCategoryColor } from "../../theme/store";

const ROW = 44;
const ROWS = 6;

function markStyle(done: boolean, color: string | null): CSSProperties {
  return {
    width: 5,
    height: 5,
    borderRadius: 1,
    background: done ? (color ?? "var(--ui-ink)") : "color-mix(in srgb, var(--ui-ink) 30%, transparent)",
  };
}

export type CalendarGesture = ReturnType<typeof useCalendarGesture>;

/** One gesture for the whole top block (header + week strip + handle):
 *  swipe left/right = next/previous week (or month when unfolded),
 *  drag the strip down/up = unfold/fold the month, tap the handle = toggle.
 *  The pointer is only captured once a real swipe starts, so plain taps keep working. */
export function useCalendarGesture({
  selected,
  folded,
  onSelect,
  onFolded,
}: {
  selected: ISODate;
  folded: boolean;
  onSelect: (date: ISODate) => void;
  onFolded: (folded: boolean) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; inCal: boolean } | null>(null);
  const moved = useRef(false);

  const handlers = {
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      start.current = {
        x: e.clientX,
        y: e.clientY,
        inCal: Boolean((e.target as Element).closest(".sky-cal")),
      };
      moved.current = false;
      setDragging(true);
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const s = start.current;
      if (!s || moved.current) return;
      if (Math.abs(e.clientX - s.x) > 8 || Math.abs(e.clientY - s.y) > 8) {
        moved.current = true;
        e.currentTarget.setPointerCapture?.(e.pointerId);
      }
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>) {
      const s = start.current;
      start.current = null;
      setDragging(false);
      if (!s) return;
      const dx = e.clientX - s.x;
      const dy = e.clientY - s.y;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) {
        const dir = dx < 0 ? 1 : -1;
        onSelect(folded ? addDays(selected, 7 * dir) : addMonths(selected, dir));
        return;
      }
      // Dragging down unfolds the month (as in the prototype); dragging up folds it.
      if (s.inCal && Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) onFolded(dy < 0);
    },
    onPointerCancel() {
      start.current = null;
      setDragging(false);
    },
  };
  return { handlers, moved, dragging };
}

/** The week strip that unfolds into the month. Geometry follows the prototype:
 *  a 42-cell grid translated to the selected week, clipped to one row when folded. */
export function SkyCalendar({
  selected,
  today,
  tasks,
  categories,
  folded,
  onFolded,
  onSelect,
  gesture,
}: {
  selected: ISODate;
  today: ISODate;
  tasks: Task[];
  categories: Category[];
  folded: boolean;
  onFolded: (folded: boolean) => void;
  onSelect: (date: ISODate) => void;
  gesture: CalendarGesture;
}) {
  const monthKey = selected.slice(0, 7);
  const grid = useMemo(() => monthGrid(`${monthKey}-01`, 1), [monthKey]);
  const week = Math.max(0, Math.floor(grid.indexOf(selected) / 7));
  const color = useCategoryColor();
  const labels = useMemo(() => weekdayLabels(1), []);
  const { moved, dragging } = gesture;

  return (
    <div className="sky-cal">
      <div className="sky-week-labels" aria-hidden="true">
        {labels.map((l) => (
          <span key={l}>{l.slice(0, 3)}</span>
        ))}
      </div>
      <div className="sky-cal-clip" style={{ height: folded ? ROW : ROW * ROWS }}>
        <div
          className={`sky-cal-grid ${dragging ? "is-dragging" : ""}`}
          style={{ transform: `translateY(${folded ? -week * ROW : 0}px)` }}
        >
          {grid.map((date) => {
            const tiles = dayTiles(tasks, categories, date, 10);
            const isSelected = date === selected;
            const dim = !sameMonth(date, selected);
            return (
              <button
                key={date}
                type="button"
                className="sky-day"
                data-sel={isSelected}
                data-today={date === today}
                data-dim={dim}
                aria-label={`${date}${tiles.total ? `, ${tiles.done} of ${tiles.total} done` : ""}`}
                aria-pressed={isSelected}
                onClick={() => {
                  if (moved.current) {
                    moved.current = false;
                    return;
                  }
                  onSelect(date);
                }}
              >
                {Number(date.slice(8))}
                <span className="sky-marks" aria-hidden="true">
                  {tiles.tiles.map((t) => (
                    <span key={t.id} data-done={t.done} style={markStyle(t.done, t.color ? color(t.color) : null)} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <button
        type="button"
        className="sky-handle"
        aria-label={folded ? "Unfold to month" : "Fold calendar to week"}
        aria-expanded={!folded}
        onClick={() => {
          if (moved.current) {
            moved.current = false;
            return;
          }
          onFolded(!folded);
        }}
      >
        <span />
      </button>
    </div>
  );
}
