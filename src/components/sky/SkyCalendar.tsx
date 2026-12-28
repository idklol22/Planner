import { useLayoutEffect, useMemo, useRef, type MouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { CalendarDays, Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { formatMonth, sameMonth, weekdayLabels, type ISODate } from "../../domain/dates";
import type { Task } from "../../domain/model";
import { MOTION_EASE, MOTION_MS, prefersReducedMotion } from "../../lib/motion";
import { isIllustratedStyle, type StyleKind } from "../../theme/styles";
import { useThemeState } from "../../theme/store";
import { adjacentPage, calendarCounts, calendarPages, swipeStep, type DayCount } from "./calendarPaging";
import { CalendarScene } from "./CalendarScene";

type PageOptions = {
  selected: ISODate;
  folded: boolean;
  onSelect: (date: ISODate) => void;
  onFolded?: (folded: boolean) => void;
};

type Drag = { id: number; x: number; y: number; width: number; time: number; axis?: "x" | "y" };

/** Move the track directly during a drag. On commit the new middle panel replaces its
 * identical neighbour before paint, then travels only the remaining distance. */
export function useCalendarGesture({ selected, folded, onSelect, onFolded }: PageOptions) {
  const track = useRef<HTMLDivElement>(null);
  const start = useRef<Drag | null>(null);
  const moved = useRef(false);
  const settle = useRef<Animation | null>(null);
  const pending = useRef<{ target: string; offset: number } | null>(null);

  function rest(offset: number) {
    const el = track.current;
    if (!el) return;
    settle.current?.cancel();
    el.style.transform = "";
    if (!offset || prefersReducedMotion() || !el.animate) return;
    settle.current = el.animate([
      { transform: `translate3d(${offset}px,0,0)` },
      { transform: "translate3d(0,0,0)" },
    ], { duration: MOTION_MS.base, easing: MOTION_EASE.out });
  }

  useLayoutEffect(() => {
    const next = pending.current;
    pending.current = null;
    start.current = null;
    rest(next?.target === selected ? next.offset : 0);
    return () => settle.current?.cancel();
  }, [selected, folded]);

  function page(step: number, offset = 0) {
    const target = adjacentPage(selected, folded, step);
    const width = track.current?.clientWidth ?? 0;
    pending.current = { target, offset: step * width + offset };
    onSelect(target);
  }

  const handlers = {
    onPointerDown(e: ReactPointerEvent<HTMLElement>) {
      if (!e.isPrimary || e.button !== 0) return;
      moved.current = false;
      if ((e.target as Element).closest(".sky-header-actions, .calendar-control")) return;
      const width = track.current?.clientWidth;
      if (!width) return;
      start.current = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, width };
    },
    onPointerMove(e: ReactPointerEvent<HTMLElement>) {
      const s = start.current;
      if (!s || e.pointerId !== s.id) return;
      const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (!s.axis && Math.max(Math.abs(dx), Math.abs(dy)) > 8) {
        s.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        moved.current = true;
        e.currentTarget.setPointerCapture?.(s.id);
        settle.current?.cancel();
      }
      if (s.axis === "x" && track.current) {
        track.current.style.transform = `translate3d(${Math.max(-s.width, Math.min(s.width, dx))}px,0,0)`;
      }
    },
    onPointerUp(e: ReactPointerEvent<HTMLElement>) {
      const s = start.current;
      if (!s || e.pointerId !== s.id) return;
      start.current = null;
      const dx = e.clientX - s.x, dy = e.clientY - s.y;
      if (s.axis === "x") {
        const step = swipeStep(dx, dy, s.width, e.timeStamp - s.time);
        const offset = Math.max(-s.width, Math.min(s.width, dx));
        if (step) page(step, offset);
        else rest(offset);
      } else if (s.axis === "y" && Math.abs(dy) > 24) onFolded?.(dy < 0);
    },
    onPointerCancel() {
      start.current = null;
      rest(0);
    },
    onClickCapture(e: MouseEvent<HTMLElement>) {
      if (moved.current && e.detail > 0) {
        e.stopPropagation();
        e.preventDefault();
      }
      moved.current = false;
    },
  };
  return { handlers, page, track };
}

type CalendarGesture = ReturnType<typeof useCalendarGesture>;

function DayMark({ count, style }: { count?: DayCount; style: StyleKind }) {
  if (!count) return null;
  if (count.done === count.total && !isIllustratedStyle(style)) {
    return <Check size={14} strokeWidth={2.4} className="day-complete" />;
  }
  return (
    <svg width="24" height="9" viewBox="0 0 24 9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round">
      <path d="M2 5H22" opacity=".25" />
      {count.done > 0 && <path d={`M2 5H${2 + 20 * count.done / count.total}`} />}
    </svg>
  );
}

function ProgressRing({ done, total }: DayCount) {
  return (
    <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
      <circle cx="12" cy="12" r="9" opacity=".18" />
      {done > 0 && <circle cx="12" cy="12" r="9" pathLength="100" strokeLinecap="round"
        transform="rotate(-90 12 12)" strokeDasharray={`${100 * done / total} 100`} />}
    </svg>
  );
}

type CalendarProps = PageOptions & {
  today: ISODate;
  tasks: Task[];
  gesture: CalendarGesture;
  /** In a move sheet the month cursor and the task's date are independent. */
  taskDate?: ISODate;
};

export function SkyCalendar({ selected, today, tasks, folded, onFolded, onSelect, gesture, taskDate }: CalendarProps) {
  const pages = useMemo(() => calendarPages(selected, folded), [selected, folded]);
  const counts = useMemo(() => calendarCounts(tasks), [tasks]);
  const labels = useMemo(() => weekdayLabels(1), []);
  const { style } = useThemeState();
  const clip = useRef<HTMLDivElement>(null);
  // Short screens scroll the month independently. Keep the selected week
  // visible on opening, paging and rotation without moving the task list.
  useLayoutEffect(() => {
    const panel = clip.current;
    if (!panel || folded || taskDate) return;
    const reveal = () => {
      const day = panel.querySelector<HTMLElement>('.sky-cal-grid[aria-hidden="false"] .sky-day[data-sel="true"]');
      if (!day || panel.scrollHeight <= panel.clientHeight) return;
      const row = day.getBoundingClientRect();
      const bounds = panel.getBoundingClientRect();
      if (row.top < bounds.top) panel.scrollTop += row.top - bounds.top;
      else if (row.bottom > bounds.bottom) panel.scrollTop += row.bottom - bounds.bottom;
    };
    reveal();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(reveal);
    observer.observe(panel);
    return () => observer.disconnect();
  }, [selected, folded, taskDate]);

  function selectDay(date: ISODate) {
    onSelect(date);
    const panel = clip.current;
    if (!taskDate && !folded && panel && panel.scrollHeight > panel.clientHeight) onFolded?.(true);
  }

  const count = counts.get(selected);
  const unit = folded ? "week" : "month";
  const illustrated = isIllustratedStyle(style);
  const navigation = (
    <div className="calendar-nav" data-illustrated={illustrated && !taskDate}>
      <button type="button" className="calendar-control" aria-label={`Previous ${unit}`} onClick={() => gesture.page(-1)}>
        <ChevronLeft aria-hidden="true" size={20} />
      </button>
      {taskDate ? (
        <strong aria-live="polite">{formatMonth(selected)}</strong>
      ) : (
        <button type="button" className="calendar-fold" data-calendar-toggle=""
          aria-description={count ? `${count.done} of ${count.total} tasks done` : "No tasks"}
          aria-expanded={!folded} onClick={() => onFolded?.(!folded)}
          aria-label={folded ? "Unfold to month" : "Fold calendar to week"}>
          <span className="calendar-progress" aria-live="polite">
            {!count ? <CalendarDays size={18} aria-hidden="true" /> : illustrated ? (
              <><ProgressRing {...count} />{count.done} of {count.total}</>
            ) : (
              <><Check size={15} strokeWidth={2.5} aria-hidden="true" />{count.done}/{count.total}</>
            )}
          </span>
          <span className="calendar-mode">{!illustrated && (folded ? "Month" : "Week")}<ChevronDown size={15} aria-hidden="true" /></span>
        </button>
      )}
      <button type="button" className="calendar-control" aria-label={`Next ${unit}`} onClick={() => gesture.page(1)}>
        <ChevronRight aria-hidden="true" size={20} />
      </button>
      {illustrated && !taskDate && <CalendarScene key={style} style={style} date={selected} done={count?.done ?? 0} total={count?.total ?? 0} />}
    </div>
  );

  return (
    <div className="sky-cal" data-folded={folded}>
      {taskDate && navigation}
      <div className="sky-week-labels" aria-hidden="true">
        {labels.map((label, index) => <span key={index}>{label.slice(0, 3)}</span>)}
      </div>
      <div className="sky-cal-clip" ref={clip}>
        <div className="calendar-track" ref={gesture.track}>
          {pages.map(({ days, anchor }, index) => (
            <div key={index} className="sky-cal-grid" inert={index !== 1} aria-hidden={index !== 1}>
              {days.map((date) => {
                const tally = counts.get(date);
                const active = date === (taskDate ?? selected);
                return (
                  <button key={date} type="button" className="sky-day" data-sel={active}
                    data-today={date === today} data-dim={!folded && !sameMonth(date, anchor)}
                    aria-label={`${date}${tally ? `, ${tally.done} of ${tally.total} done` : ""}`}
                    aria-current={date === today ? "date" : undefined}
                    aria-pressed={active} onClick={() => selectDay(date)}>
                    {Number(date.slice(8))}
                    <span className="sky-marks" aria-hidden="true"><DayMark count={tally} style={style} /></span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {!taskDate && navigation}
    </div>
  );
}
