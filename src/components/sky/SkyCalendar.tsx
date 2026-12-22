import { useMemo, useRef, useState, type CSSProperties } from "react";
import { addDays, monthGrid, sameMonth, weekdayLabels, type ISODate } from "../../domain/dates";
import { dayTiles } from "../../domain/calendar";
import { activeCategories } from "../../domain/tasks";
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

/** The week strip that unfolds into the month. Geometry and gestures follow the prototype:
 *  a 42-cell grid translated to the selected week, clipped to one row when folded. */
export function SkyCalendar({
  selected,
  today,
  tasks,
  categories,
  folded,
  onFolded,
  onSelect,
}: {
  selected: ISODate;
  today: ISODate;
  tasks: Task[];
  categories: Category[];
  folded: boolean;
  onFolded: (folded: boolean) => void;
  onSelect: (date: ISODate) => void;
}) {
  const monthKey = selected.slice(0, 7);
  const grid = useMemo(() => monthGrid(`${monthKey}-01`, 1), [monthKey]);
  const week = Math.max(0, Math.floor(grid.indexOf(selected) / 7));
  const color = useCategoryColor();
  const labels = useMemo(() => weekdayLabels(1), []);
  const [dragging, setDragging] = useState(false);

  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const moved = useRef(false);

  function onDown(e: React.PointerEvent) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    moved.current = false;
    setDragging(true);
  }

  function onMove(e: React.PointerEvent) {
    const s = start.current;
    if (!s) return;
    if (!moved.current && (Math.abs(e.clientX - s.x) > 6 || Math.abs(e.clientY - s.y) > 6)) {
      moved.current = true;
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
  }

  function onUp(e: React.PointerEvent) {
    const s = start.current;
    start.current = null;
    setDragging(false);
    if (!s) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
      onSelect(addDays(selected, dx < 0 ? 7 : -7));
      return;
    }
    if (Math.abs(dy) > 10) onFolded(dy > 0);
  }

  const legend = useMemo(() => {
    const month = monthKey;
    return activeCategories(categories).map((c) => {
      const done = tasks.filter(
        (t) =>
          !t.deletedAt &&
          !t.archivedAt &&
          !t.parentId &&
          t.done &&
          t.categoryId === c.id &&
          t.date.startsWith(month),
      ).length;
      return { id: c.id, name: c.name, color: color(c.color), done };
    });
  }, [categories, tasks, monthKey, color]);

  return (
    <div className="sky-cal">
      <div className="sky-week-labels" aria-hidden="true">
        {labels.map((l) => (
          <span key={l}>{l.slice(0, 3)}</span>
        ))}
      </div>
      <div
        className="sky-cal-clip"
        style={{ height: folded ? ROW : ROW * ROWS }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          start.current = null;
          setDragging(false);
        }}
      >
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
                    <span key={t.id} style={markStyle(t.done, t.color ? color(t.color) : null)} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {!folded && (
        <div className="sky-legend sky-type" aria-hidden="true">
          <span className="sky-muted">Done</span>
          {legend.map((l) => (
            <span key={l.id} className="sky-legend-row">
              <span style={{ width: 7, height: 7, borderRadius: 2, background: l.color }} />
              {l.name} {l.done}
            </span>
          ))}
        </div>
      )}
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
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={() => {
          start.current = null;
          setDragging(false);
        }}
      >
        <span />
      </button>
    </div>
  );
}
