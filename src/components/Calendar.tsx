import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { dayTiles } from "../domain/calendar";
import {
  addDays,
  addMonths,
  formatMonth,
  fromISODate,
  monthGrid,
  sameMonth,
  todayISO,
  weekDates,
  weekdayLabels,
  type ISODate,
} from "../domain/dates";
import { MOTION_MS, prefersReducedMotion } from "../lib/motion";
import { useStore } from "../state/store";
import { dayAriaLabel, dayMark } from "./calendarStatus";
import {
  activeHeight,
  heightDiffers,
  pageDirection,
  claimsModeDrag,
  dragProgress,
  MODE_LOCK_PX,
  pageInFlow,
  releaseVelocity,
  resolvePageGesture,
  settleMode,
  shouldSuppressClick,
  validHeight,
  type CalendarHeights,
  type CalendarMode,
  type SwipeAxis,
} from "./calendarMotion";

export type { CalendarMode } from "./calendarMotion";

const WEEK_TILES = 5;
const MONTH_TILES = 4;
const labels = weekdayLabels(1);

type CircleBox = { x: number; y: number; w: number; h: number; animate: boolean };
type Drag = { dx: number; phase: "idle" | "drag" | "settle" };

/** One flat grid of dates. The selected circle is a separate, measured layer so
 *  it can travel between cells; the marks cross-fade when a day changes state. */
function CalendarGrid({
  dates,
  mode,
  selected,
  onSelect,
  animate,
  interactive,
}: {
  dates: ISODate[];
  mode: CalendarMode;
  selected: ISODate;
  onSelect: (date: ISODate) => void;
  animate: boolean;
  interactive: boolean;
}) {
  const week = mode === "week";
  const gridRef = useRef<HTMLDivElement>(null);
  const numRefs = useRef(new Map<string, HTMLSpanElement>());
  const [circle, setCircle] = useState<CircleBox | null>(null);
  const placed = useRef(false);

  const measure = useCallback(
    (instant: boolean) => {
      const grid = gridRef.current;
      const number = numRefs.current.get(selected);
      if (!grid || !number) {
        setCircle(null);
        return;
      }
      const g = grid.getBoundingClientRect();
      const n = number.getBoundingClientRect();
      setCircle({ x: n.left - g.left, y: n.top - g.top, w: n.width, h: n.height, animate: !instant });
    },
    [selected],
  );

  useLayoutEffect(() => {
    // A freshly mounted page must not fly in from the previous origin.
    measure(!placed.current || !animate);
    placed.current = true;
  }, [measure, animate]);

  useEffect(() => {
    const onResize = () => measure(true);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [measure]);

  const { data } = useStore();
  const today = todayISO();

  return (
    <div ref={gridRef} className="cal-grid grid grid-cols-[repeat(7,minmax(0,1fr))] gap-x-0.5 gap-y-0.5">
      {dates.map((date, index) => {
        const info = dayTiles(data.tasks, data.categories, date, week ? WEEK_TILES : MONTH_TILES);
        const mark = dayMark(info.total, info.done);
        const isSelected = date === selected;
        const isToday = date === today;
        const outside = !week && !sameMonth(date, selected);
        const name = fromISODate(date).toLocaleDateString("en-GB", {
          weekday: "long",
          day: "numeric",
          month: "long",
        });
        return (
          <button
            key={date}
            type="button"
            data-date={date}
            onClick={() => interactive && onSelect(date)}
            aria-label={dayAriaLabel(name, info.total, info.done)}
            aria-pressed={isSelected}
            aria-current={isToday ? "date" : undefined}
            className={`cal-cell cal-press flex min-h-11 flex-col items-center justify-center ${
              week ? "pb-0.5 pt-0.5" : ""
            } ${outside ? "opacity-30" : ""}`}
          >
            {week && (
              <span className="cal-wk-letter text-[11px] font-medium uppercase leading-none text-faint">
                {labels[index].slice(0, 1)}
              </span>
            )}
            <span
              ref={(el) => {
                if (el) numRefs.current.set(date, el);
                else numRefs.current.delete(date);
              }}
              data-selected={isSelected}
              className={`cal-num flex h-7 w-7 items-center justify-center rounded-full tabular-nums ${
                week ? "text-[15px]" : "text-[14px]"
              } ${
                isSelected
                  ? "font-semibold text-canvas"
                  : isToday
                    ? "font-semibold text-accent"
                    : "text-ink"
              }`}
            >
              {Number(date.slice(-2))}
            </span>
            <span aria-hidden className="cal-dots mt-0.5 h-1 w-1">
              <span className={`cal-dot cal-dot--open ${mark === "open" ? "is-on" : ""}`} />
              <span className={`cal-dot cal-dot--done ${mark === "done" ? "is-on" : ""}`} />
            </span>
          </button>
        );
      })}
      {circle && (
        <span
          aria-hidden
          className="cal-select"
          data-week={week}
          data-animate={circle.animate}
          style={{
            transform: `translate3d(${circle.x}px, ${circle.y}px, 0)`,
            width: circle.w,
            height: circle.h,
          }}
        >
          {Number(selected.slice(-2))}
        </span>
      )}
    </div>
  );
}

/** A page of dates: follows the finger horizontally, then slides or springs
 *  back. Vertical gestures are handed straight back to the page scroll. */
function CalendarPage({
  mode,
  dates,
  selected,
  onSelect,
  onPaging,
  active,
  header,
  measureRef,
  pageRef,
}: {
  mode: CalendarMode;
  dates: ISODate[];
  selected: ISODate;
  onSelect: (date: ISODate) => void;
  onPaging: (step: 1 | -1) => void;
  active: boolean;
  header?: ReactNode;
  measureRef: RefObject<HTMLDivElement | null>;
  /** The page itself: the fold between week and month moves and fades it. */
  pageRef: RefObject<HTMLDivElement | null>;
}) {
  const [outgoing, setOutgoing] = useState<{ dates: ISODate[]; selected: ISODate; step: 1 | -1 } | null>(
    null,
  );
  const [drag, setDrag] = useState<Drag>({ dx: 0, phase: "idle" });
  const gesture = useRef<{ id: number; x: number; y: number; axis: SwipeAxis; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const prev = useRef({ dates, selected });
  const settleTimer = useRef(0);
  const exitTimer = useRef(0);

  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = { dates, selected };
    if (before.dates === dates) return;
    const step = pageDirection(before.dates, dates);
    if (step === 0) return; // a tap inside the same page
    // A later selection inside the new page must not cancel this visual exit.
    window.clearTimeout(exitTimer.current);
    setOutgoing({ dates: before.dates, selected: before.selected, step });
    exitTimer.current = window.setTimeout(
      () => setOutgoing(null),
      prefersReducedMotion() ? 0 : MOTION_MS.slow,
    );
  }, [dates, selected]);

  useEffect(
    () => () => {
      window.clearTimeout(settleTimer.current);
      window.clearTimeout(exitTimer.current);
    },
    [],
  );

  function settle() {
    setDrag({ dx: 0, phase: "settle" });
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(
      () => setDrag((d) => (d.phase === "settle" ? { dx: 0, phase: "idle" } : d)),
      prefersReducedMotion() ? 0 : MOTION_MS.base,
    );
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!active || e.pointerType === "mouse") return;
    // A second finger must not replace an in-flight paging gesture.
    if (gesture.current) return;
    // A drag whose click never arrived must not swallow the next real tap.
    suppressClick.current = false;
    gesture.current = { id: e.pointerId, x: e.clientX, y: e.clientY, axis: null, moved: false };
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const state = resolvePageGesture({
      pointerType: e.pointerType,
      startX: g.x,
      startY: g.y,
      x: e.clientX,
      y: e.clientY,
      axis: g.axis,
      pointerDown: true,
    });
    if (state.axis === "y") {
      // Vertical scroll wins: hand it back to the browser. Touch pointers are
      // implicitly captured, so no explicit capture is ever taken or released
      // here — that keeps the chevron's own tap out of this gesture's way.
      gesture.current = null;
      suppressClick.current = shouldSuppressClick("y", e.clientX - g.x, e.clientY - g.y);
      setDrag({ dx: 0, phase: "idle" });
      return;
    }
    if (state.axis === "x") {
      g.axis = "x";
      g.moved = true;
      suppressClick.current = shouldSuppressClick("x", e.clientX - g.x, e.clientY - g.y);
      setDrag({ dx: state.dx, phase: "drag" });
    }
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    const state = resolvePageGesture({
      pointerType: e.pointerType,
      startX: g.x,
      startY: g.y,
      x: e.clientX,
      y: e.clientY,
      axis: g.axis,
      pointerDown: false,
    });
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    if (state.step !== 0) {
      suppressClick.current = shouldSuppressClick(g.axis, dx, dy);
      // The selection changes now; the sliding layers are purely visual.
      setDrag({ dx: 0, phase: "idle" });
      onPaging(state.step);
    } else if (g.moved) {
      suppressClick.current = shouldSuppressClick(g.axis, dx, dy);
      settle();
    } else {
      suppressClick.current = false;
      setDrag({ dx: 0, phase: "idle" });
    }
  }

  function onPointerCancel() {
    gesture.current = null;
    suppressClick.current = false;
    settle();
  }

  function onClickCapture(e: ReactMouseEvent<HTMLDivElement>) {
    // detail 0 means keyboard activation; never suppress that.
    if (!suppressClick.current || e.detail === 0) return;
    suppressClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  }

  const rangeKey = `${dates[0]}|${dates[dates.length - 1]}`;
  const direction = outgoing?.step === 1 ? "next" : "prev";
  const dragStyle = drag.phase === "idle" ? undefined : { transform: `translate3d(${drag.dx}px, 0, 0)` };

  return (
    <div ref={pageRef} className="cal-page" data-active={active} aria-hidden={!active} inert={!active}>
      <div
        ref={measureRef}
        className="cal-page-inner touch-pan-y"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onClickCapture={onClickCapture}
      >
        {header}
        <div className="cal-grid-stage">
          {outgoing && (
            <div
              key={`out-${outgoing.dates[0]}`}
              className={`cal-layer cal-layer--out cal-exit-${direction}`}
              aria-hidden
              inert
            >
              <CalendarGrid
                dates={outgoing.dates}
                mode={mode}
                selected={outgoing.selected}
                onSelect={onSelect}
                animate={false}
                interactive={false}
              />
            </div>
          )}
          <div
            key={`in-${rangeKey}`}
            className={`cal-layer cal-layer--in ${drag.phase !== "idle" ? `cal-drag-${drag.phase}` : ""}`}
            style={dragStyle}
          >
            {/* The slide lives one level in so a drag can transform the layer
                at the same time without the animation overriding the finger. */}
            <div className={outgoing ? `cal-slide cal-enter-${direction}` : undefined}>
              <CalendarGrid
                dates={dates}
                mode={mode}
                selected={selected}
                onSelect={onSelect}
                animate={!outgoing}
                interactive={active}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Flat, text-first calendar: one number, one mark, no boxes or coloured tiles.
 *
 *  Week and month are one fold: a vertical drag on the calendar, or on the
 *  sheet's grabber (`handleRef`), opens the week into its month under the
 *  finger. The selected week slides into its row while the other weeks fade
 *  in around it; on release it settles by position or by a flick. The fold is
 *  driven straight on the DOM, so a drag never re-renders the grids. */
export function Calendar({
  selected,
  onSelect,
  mode,
  onModeChange,
  handleRef,
}: {
  selected: ISODate;
  onSelect: (date: ISODate) => void;
  mode: CalendarMode;
  onModeChange: (mode: CalendarMode) => void;
  /** A grabber outside the calendar (the sheet's top edge) that also folds it. */
  handleRef?: RefObject<HTMLElement | null>;
}) {
  const { data, ready, actions } = useStore();
  const week = mode === "week";

  const weekDatesList = useMemo(() => weekDates(selected), [selected]);
  const monthDatesList = useMemo(() => {
    const grid = monthGrid(selected);
    // Drop a trailing week that is entirely next month.
    return sameMonth(grid[35], selected) ? grid : grid.slice(0, 35);
  }, [selected]);

  // A week is always inside its month grid, so one materialise range covers both pages.
  const rangeKey = `${monthDatesList[0]}|${monthDatesList[monthDatesList.length - 1]}`;
  const ruleSig = data.tasks
    .filter((t) => t.rrule && !t.deletedAt && !t.archivedAt)
    .map((t) => `${t.id}${t.rrule}${t.date}`)
    .join();
  useEffect(() => {
    if (ready) actions.materialize(monthDatesList);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey, ruleSig, ready]);

  // Both pages stay mounted, but only their measurements drive the container
  // height. The CSS flow/stack rule is already correct without a measurement,
  // so an invalid read can only remove the inline height, never leave it open.
  const sectionRef = useRef<HTMLElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const weekRef = useRef<HTMLDivElement>(null);
  const monthRef = useRef<HTMLDivElement>(null);
  const weekPageRef = useRef<HTMLDivElement>(null);
  const monthPageRef = useRef<HTMLDivElement>(null);
  const [heights, setHeights] = useState<CalendarHeights>({ week: null, month: null });
  /** Latest measurements for the fold: page heights and how far the selected
   *  week's row sits below the week strip inside the month page. */
  const metrics = useRef<{ week: number | null; month: number | null; offset: number }>({
    week: null,
    month: null,
    offset: 0,
  });
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const onModeRef = useRef(onModeChange);
  onModeRef.current = onModeChange;
  const dragging = useRef(false);

  const measure = useCallback(() => {
    const weekHeight = validHeight(weekRef.current?.getBoundingClientRect().height);
    const monthHeight = validHeight(monthRef.current?.getBoundingClientRect().height);
    const numberTop = (page: HTMLDivElement | null) => {
      const num = page?.querySelector(`.cal-layer--in [data-date="${selectedRef.current}"] .cal-num`);
      return page && num ? num.getBoundingClientRect().top - page.getBoundingClientRect().top : null;
    };
    const weekTop = numberTop(weekRef.current);
    const monthTop = numberTop(monthRef.current);
    metrics.current = {
      week: weekHeight,
      month: monthHeight,
      offset: weekTop !== null && monthTop !== null ? monthTop - weekTop : 0,
    };
    setHeights((prev) =>
      heightDiffers(prev.week, weekHeight) || heightDiffers(prev.month, monthHeight)
        ? { week: weekHeight, month: monthHeight }
        : prev,
    );
  }, []);

  /** Paint the fold at `p` (0 = week, 1 = month; a drag may overshoot a little). */
  const apply = useCallback((p: number, animate: boolean) => {
    const pages = pagesRef.current;
    const weekPage = weekPageRef.current;
    const monthPage = monthPageRef.current;
    if (!pages || !weekPage || !monthPage) return;
    pages.dataset.dragging = animate ? "false" : "true";
    const { week: wh, month: mh, offset } = metrics.current;
    pages.style.height = wh !== null && mh !== null ? `${Math.max(0, wh + (mh - wh) * p)}px` : "";
    const q = Math.min(1, Math.max(0, p));
    weekPage.style.transform = q === 0 ? "" : `translate3d(0, ${(offset * q).toFixed(2)}px, 0)`;
    weekPage.style.opacity = String(1 - Math.min(1, q * 1.6));
    // The week's own weekday letters vanish early so they never ghost over the month's header row.
    weekPage.style.setProperty("--wk-letter", String(Math.max(0, 1 - q * 6)));
    monthPage.style.transform = q === 1 ? "" : `translate3d(0, ${(-offset * (1 - q)).toFixed(2)}px, 0)`;
    monthPage.style.opacity = String(Math.min(1, Math.max(0, (q - 0.1) / 0.9)));
  }, []);

  // No dependency list: every render (mode flip, month change, theme change)
  // re-reads both pages after the DOM has settled, then settles the fold.
  useLayoutEffect(() => {
    measure();
    if (!dragging.current) apply(modeRef.current === "month" ? 1 : 0, true);
  });

  useEffect(() => {
    const remeasure = () => {
      measure();
      if (!dragging.current) apply(modeRef.current === "month" ? 1 : 0, true);
    };
    window.addEventListener("resize", remeasure);
    window.addEventListener("orientationchange", remeasure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(remeasure);
    if (observer) {
      if (weekRef.current) observer.observe(weekRef.current);
      if (monthRef.current) observer.observe(monthRef.current);
    }
    let live = true;
    document.fonts?.ready
      .then(() => {
        if (live) remeasure();
      })
      .catch(() => {});
    // Theme changes that shift type or spacing resize the pages; watch the root
    // too so a token-only change still triggers a synchronous re-measure.
    const themes = typeof MutationObserver === "undefined" ? null : new MutationObserver(remeasure);
    themes?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "class", "style"],
    });
    return () => {
      window.removeEventListener("resize", remeasure);
      window.removeEventListener("orientationchange", remeasure);
      observer?.disconnect();
      themes?.disconnect();
      live = false;
    };
  }, [measure, apply]);

  // The fold gesture. Native listeners: React's touch listeners are passive,
  // and a claimed drag must stop the page from scrolling under the finger.
  // Touch, not pointer, events: WebKit cancels the pointer stream on pan-y.
  useEffect(() => {
    type Gesture = {
      x: number;
      y: number;
      p0: number;
      p: number;
      handle: boolean;
      claimed: boolean | null;
      samples: { y: number; t: number }[];
    };
    let g: Gesture | null = null;
    let draggedAt = -Infinity;
    const range = () => {
      const { week: wh, month: mh } = metrics.current;
      return wh !== null && mh !== null ? mh - wh : 0;
    };
    const start = (e: TouchEvent, handle: boolean) => {
      if (e.touches.length !== 1) {
        g = null;
        return;
      }
      // A scrolled page owns the calendar's drags; the grabber always folds.
      const scroller = sectionRef.current?.closest("main");
      if (!handle && scroller && scroller.scrollTop > 2) {
        g = null;
        return;
      }
      const t = e.touches[0];
      const p0 = modeRef.current === "month" ? 1 : 0;
      g = { x: t.clientX, y: t.clientY, p0, p: p0, handle, claimed: null, samples: [{ y: t.clientY, t: performance.now() }] };
    };
    const move = (e: TouchEvent) => {
      if (!g || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      if (g.claimed === null) {
        if (Math.hypot(dx, dy) < MODE_LOCK_PX) {
          if (g.handle && e.cancelable) e.preventDefault();
          return;
        }
        g.claimed = claimsModeDrag(modeRef.current, dx, dy, g.handle);
        if (!g.claimed) {
          g = null;
          return;
        }
        dragging.current = true;
      }
      if (e.cancelable) e.preventDefault();
      g.p = dragProgress(g.p0, dy, range());
      g.samples.push({ y: t.clientY, t: performance.now() });
      if (g.samples.length > 10) g.samples.shift();
      apply(g.p, false);
    };
    const finish = (commit: boolean) => {
      const cur = g;
      g = null;
      if (!cur?.claimed) return;
      dragging.current = false;
      draggedAt = performance.now();
      const target = commit ? settleMode(cur.p, releaseVelocity(cur.samples)) : modeRef.current;
      apply(target === "month" ? 1 : 0, true);
      if (target !== modeRef.current) onModeRef.current(target);
    };
    const end = () => finish(true);
    const cancel = () => finish(false);
    // A drag that ends over a day or the grabber must not also tap it.
    const swallowClick = (e: MouseEvent) => {
      if (performance.now() - draggedAt > 450) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const targets: [HTMLElement, boolean][] = [];
    if (sectionRef.current) targets.push([sectionRef.current, false]);
    if (handleRef?.current) targets.push([handleRef.current, true]);
    const offs = targets.map(([el, handle]) => {
      const onStart = (e: TouchEvent) => start(e, handle);
      el.addEventListener("touchstart", onStart, { passive: true });
      el.addEventListener("touchmove", move, { passive: false });
      el.addEventListener("touchend", end);
      el.addEventListener("touchcancel", cancel);
      el.addEventListener("click", swallowClick, true);
      return () => {
        el.removeEventListener("touchstart", onStart);
        el.removeEventListener("touchmove", move);
        el.removeEventListener("touchend", end);
        el.removeEventListener("touchcancel", cancel);
        el.removeEventListener("click", swallowClick, true);
      };
    });
    return () => {
      offs.forEach((off) => off());
      if (dragging.current) {
        dragging.current = false;
        apply(modeRef.current === "month" ? 1 : 0, true);
      }
    };
  }, [apply, handleRef]);

  const height = activeHeight(mode, heights);

  function go(step: 1 | -1) {
    onSelect(week ? addDays(selected, 7 * step) : addMonths(selected, step));
  }

  const arrow = "cal-press flex h-11 w-11 items-center justify-center text-muted hover:text-ink";

  return (
    <section ref={sectionRef} aria-label="Calendar" className="select-none !px-1.5 !pb-0 !pt-1.5">
      <div ref={pagesRef} className="cal-pages" data-mode={mode} data-measured={height !== null}>
        <CalendarPage
          mode="week"
          dates={weekDatesList}
          selected={selected}
          onSelect={onSelect}
          onPaging={go}
          active={pageInFlow(mode, "week")}
          measureRef={weekRef}
          pageRef={weekPageRef}
        />
        <CalendarPage
          mode="month"
          dates={monthDatesList}
          selected={selected}
          onSelect={onSelect}
          onPaging={go}
          active={pageInFlow(mode, "month")}
          measureRef={monthRef}
          pageRef={monthPageRef}
          header={
            <>
              <div className="flex items-center justify-between pb-1 pl-2">
                <h2 className="text-[14px] font-semibold">{formatMonth(selected)}</h2>
                <div className="flex">
                  <button type="button" onClick={() => go(-1)} aria-label="Previous month" className={arrow}>
                    <ChevronLeft size={18} />
                  </button>
                  <button type="button" onClick={() => go(1)} aria-label="Next month" className={arrow}>
                    <ChevronRight size={18} />
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-[repeat(7,minmax(0,1fr))] pb-0.5 text-center">
                {labels.map((label, i) => (
                  <div key={label + i} className="text-[11px] font-medium text-faint">
                    {label.slice(0, 1)}
                  </div>
                ))}
              </div>
            </>
          }
        />
      </div>

      {/* On a phone the sheet's grabber is the toggle; wide layouts keep this one. */}
      <button
        type="button"
        onClick={() => onModeChange(week ? "month" : "week")}
        aria-label={week ? "Switch to month view" : "Switch to week view"}
        className={`cal-press min-h-11 w-full items-center justify-center text-faint hover:text-ink ${
          handleRef ? "hidden lg:flex" : "flex"
        }`}
      >
        <ChevronDown size={16} className="cal-mode-chevron" data-month={!week} />
      </button>
    </section>
  );
}
