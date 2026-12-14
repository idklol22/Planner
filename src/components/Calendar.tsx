import {
  memo,
  useCallback,
  startTransition,
  useDeferredValue,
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
import { flushSync } from "react-dom";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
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
import { prefersReducedMotion } from "../lib/motion";
import { useStore } from "../state/store";
import { dayAriaLabel, dayMark } from "./calendarStatus";
import {
  claimsModeDrag,
  clampTrack,
  dragProgress,
  foldOffset,
  foldPaint,
  MODE_LOCK_PX,
  pageDirection,
  pageInFlow,
  pageSettleStep,
  releaseVelocity,
  resolvePageGesture,
  settleDuration,
  settleMode,
  SHEET_CURVE,
  SHEET_MS,
  shouldSuppressClick,
  validHeight,
  type CalendarMode,
  type SwipeAxis,
} from "./calendarMotion";
import { isTaskDragActive } from "./useTaskDrag";

export type { CalendarMode } from "./calendarMotion";

const labels = weekdayLabels(1);

/** Building a date formatter per cell was the slowest line of a grid mount. */
const dayNameFormat = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long" });
const dayNames = new Map<ISODate, string>();
function dayName(date: ISODate): string {
  let name = dayNames.get(date);
  if (name === undefined) {
    name = dayNameFormat.format(fromISODate(date));
    dayNames.set(date, name);
  }
  return name;
}

type CircleBox = { x: number; y: number; w: number; h: number; animate: boolean };

/** One flat grid of dates. The selected circle is a separate, measured layer so
 *  it can travel between cells; the marks cross-fade when a day changes state.
 *  Memoised: a pointer move never re-renders it, only a change of its own props. */
const CalendarGrid = memo(function CalendarGrid({
  dates,
  mode,
  selected,
  onSelect,
  interactive,
}: {
  dates: ISODate[];
  mode: CalendarMode;
  selected: ISODate;
  onSelect: (date: ISODate) => void;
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
    // A freshly mounted grid must not fly in from the previous origin.
    measure(!placed.current);
    placed.current = true;
  }, [measure]);

  useEffect(() => {
    const onResize = () => measure(true);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [measure]);

  const { data } = useStore();
  const today = todayISO();
  // One pass over the tasks for the whole grid, instead of a filter, a sort and
  // two maps per cell: a day's mark only needs how many tasks are done of how many.
  const counts = useMemo(() => {
    const map = new Map<ISODate, { total: number; done: number }>();
    for (const date of dates) map.set(date, { total: 0, done: 0 });
    for (const t of data.tasks) {
      if (t.parentId || t.deletedAt || t.archivedAt) continue;
      const c = map.get(t.date);
      if (!c) continue;
      c.total += 1;
      if (t.done) c.done += 1;
    }
    return map;
  }, [data.tasks, dates]);

  return (
    <div ref={gridRef} className="cal-grid grid grid-cols-[repeat(7,minmax(0,1fr))] gap-x-0.5 gap-y-0.5">
      {dates.map((date, index) => {
        const info = counts.get(date) ?? { total: 0, done: 0 };
        const mark = dayMark(info.total, info.done);
        const isSelected = date === selected;
        const isToday = date === today;
        const outside = !week && !sameMonth(date, selected);
        const name = dayName(date);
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
});

/** What the month arrows drive: slide the carousel one page, same as a swipe. */
interface Pager {
  slide: (step: 1 | -1) => void;
}

interface PageDates {
  prev: ISODate[];
  cur: ISODate[];
  next: ISODate[];
}

/** A page of dates as a three-panel carousel: previous, current, next. A
 *  horizontal drag moves the whole track 1:1 (a ref-driven transform, no React
 *  state per move); a release settles on the neighbour or back, then hands the
 *  new date to `onPaging` and re-centres the track in the same frame.
 *  Vertical gestures are handed straight back to the page scroll. */
function CalendarPage({
  mode,
  pages,
  selected,
  prevSelected,
  nextSelected,
  onSelect,
  onPaging,
  active,
  header,
  measureRef,
  pageRef,
  pagerRef,
}: {
  mode: CalendarMode;
  pages: PageDates;
  selected: ISODate;
  /** Where the selection lands on the neighbours (shown while they slide in). */
  prevSelected: ISODate;
  nextSelected: ISODate;
  onSelect: (date: ISODate) => void;
  onPaging: (step: 1 | -1) => void;
  active: boolean;
  header?: ReactNode;
  measureRef: RefObject<HTMLDivElement | null>;
  /** The page itself: the fold between week and month moves and fades it. */
  pageRef: RefObject<HTMLDivElement | null>;
  pagerRef: RefObject<Pager | null>;
}) {
  const dates = pages.cur;
  // Only the visible page's own panel must follow a tap at once. The panels
  // out of sight (neighbours, the other mode's page) catch up at low priority,
  // so choosing a day never re-renders a whole month grid in the same frame.
  const lazySelected = useDeferredValue(selected);
  const lazyPrev = useDeferredValue(prevSelected);
  const lazyNext = useDeferredValue(nextSelected);
  const centreSelected = active ? selected : lazySelected;
  // After a page the neighbour that slid in is already mounted and just moves
  // over; the one brand-new far neighbour is mounted at low priority instead of
  // inside the frame that finishes the slide.
  const lazyPages = useDeferredValue(pages);
  const mounted = useRef(new Set<string>());
  const rendered: string[] = [];
  const showNeighbour = (d: ISODate[]) => lazyPages === pages || mounted.current.has(d[0]);
  useLayoutEffect(() => {
    mounted.current = new Set(rendered);
  });
  const stageRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    w: number;
    axis: SwipeAxis;
    moved: boolean;
    samples: { y: number; t: number }[];
  } | null>(null);
  const suppressClick = useRef(false);
  const prev = useRef(dates);
  const run = useRef({ token: 0, busy: false, timer: 0, committing: false, end: null as ((e: TransitionEvent) => void) | null });
  const onPagingRef = useRef(onPaging);
  onPagingRef.current = onPaging;

  // The neighbours are mounted only while this page is the one on show, and a
  // beat after it becomes so: the frame that finishes a fold stays light.
  const [warm, setWarm] = useState(active);
  useEffect(() => {
    // A transition: mounting a month of neighbours may yield to a touch.
    const t = window.setTimeout(() => startTransition(() => setWarm(active)), active ? 120 : 600);
    return () => window.clearTimeout(t);
  }, [active]);

  /** Put the track `dx` px off centre; null returns it to the CSS rest spot. */
  const setX = useCallback((dx: number | null, ms: number) => {
    const el = trackRef.current;
    if (!el) return;
    el.style.transition = ms > 0 ? `transform ${ms}ms ${SHEET_CURVE}` : "none";
    el.style.transform = dx === null ? "" : `translate3d(calc(-100% + ${dx}px), 0, 0)`;
    el.dataset.moving = dx === null ? "false" : "true";
  }, []);

  /** Animate the track to `dx`, then call `done` once (transitionend, or a
   *  timeout if the browser never reports it). Only transform moves. */
  const animateTo = useCallback(
    (dx: number, ms: number, done: () => void) => {
      const el = trackRef.current;
      const r = run.current;
      const token = ++r.token;
      window.clearTimeout(r.timer);
      // An interrupted slide's listener would otherwise stay on the track
      // forever (its token is stale, so it can never remove itself).
      if (r.end) el?.removeEventListener("transitionend", r.end);
      r.busy = true;
      setX(dx, ms);
      let fired = false;
      const fin = () => {
        if (fired || token !== r.token) return;
        fired = true;
        window.clearTimeout(r.timer);
        el?.removeEventListener("transitionend", onEnd);
        if (r.end === onEnd) r.end = null;
        r.busy = false;
        done();
      };
      const onEnd = (e: TransitionEvent) => {
        if (e.target === el && e.propertyName === "transform") fin();
      };
      r.end = onEnd;
      el?.addEventListener("transitionend", onEnd);
      r.timer = window.setTimeout(fin, ms > 0 ? ms + 80 : 0);
    },
    [setX],
  );

  const finishStep = useCallback(
    (step: -1 | 0 | 1) => {
      if (step !== 0) {
        run.current.committing = true;
        // The new dates and the re-centred track must land in the same frame.
        flushSync(() => onPagingRef.current(step));
        run.current.committing = false;
      }
      setX(null, 0);
    },
    [setX],
  );

  const duration = () => (prefersReducedMotion() ? 0 : SHEET_MS);

  useEffect(() => {
    pagerRef.current = {
      slide: (step) => {
        const w = stageRef.current?.clientWidth ?? 0;
        if (run.current.busy || !w) {
          if (!run.current.busy) onPagingRef.current(step);
          return;
        }
        animateTo(-step * w, duration(), () => finishStep(step));
      },
    };
    return () => {
      pagerRef.current = null;
    };
  }, [animateTo, finishStep, pagerRef]);

  // A change of page nobody here asked for (a header swipe, a day step across a
  // week edge) slides in from the side instead of cutting.
  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = dates;
    if (before === dates || run.current.committing || !active) return;
    const step = pageDirection(before, dates);
    const w = stageRef.current?.clientWidth ?? 0;
    const adjacent = step === 1 ? pages.prev[0] === before[0] : step === -1 && pages.next[0] === before[0];
    if (!adjacent || !w || prefersReducedMotion()) return;
    setX(step * w, 0);
    void trackRef.current?.offsetWidth;
    animateTo(0, SHEET_MS, () => setX(null, 0));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dates]);

  useEffect(
    () => () => {
      window.clearTimeout(run.current.timer);
      if (run.current.end) trackRef.current?.removeEventListener("transitionend", run.current.end);
      run.current.end = null;
      run.current.token++;
    },
    [],
  );

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!active || e.pointerType === "mouse") return;
    // A second finger must not replace an in-flight paging gesture, and a
    // page that is still settling finishes before the next drag takes it.
    if (gesture.current || run.current.busy) return;
    // A drag whose click never arrived must not swallow the next real tap.
    suppressClick.current = false;
    gesture.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      w: stageRef.current?.clientWidth ?? 0,
      axis: null,
      moved: false,
      samples: [{ y: e.clientX, t: performance.now() }],
    };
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
      return;
    }
    if (state.axis === "x") {
      g.axis = "x";
      g.moved = true;
      suppressClick.current = shouldSuppressClick("x", e.clientX - g.x, e.clientY - g.y);
      g.samples.push({ y: e.clientX, t: performance.now() });
      if (g.samples.length > 10) g.samples.shift();
      // 1:1 with the finger, straight on the DOM.
      setX(clampTrack(e.clientX - g.x, g.w), 0);
    }
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    gesture.current = null;
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    suppressClick.current = shouldSuppressClick(g.axis, dx, dy);
    if (!g.moved) return;
    const v = releaseVelocity(g.samples);
    const step = pageSettleStep(clampTrack(dx, g.w), g.w, v);
    const ms = duration() === 0 ? 0 : settleDuration(Math.abs(-step * g.w - dx), v);
    animateTo(-step * g.w, ms, () => finishStep(step));
  }

  function onPointerCancel() {
    const g = gesture.current;
    gesture.current = null;
    suppressClick.current = false;
    if (g?.moved) animateTo(0, duration(), () => finishStep(0));
  }

  function onClickCapture(e: ReactMouseEvent<HTMLDivElement>) {
    // detail 0 means keyboard activation; never suppress that.
    if (!suppressClick.current || e.detail === 0) return;
    suppressClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  }

  const panel = (key: string, d: ISODate[], sel: ISODate, centre: boolean) => {
    rendered.push(key);
    return (
    <div
      key={key}
      className="cal-panel"
      data-centre={centre}
      aria-hidden={!centre || !active}
      inert={!centre || !active}
    >
      <CalendarGrid dates={d} mode={mode} selected={sel} onSelect={onSelect} interactive={centre} />
    </div>
    );
  };
  const placeholder = (key: string) => <div key={key} className="cal-panel" aria-hidden inert />;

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
        <div ref={stageRef} className="cal-grid-stage">
          {/* Keyed by each grid's first date: after a page, the neighbour that
              slid in simply becomes the centre, with nothing remounted. */}
          <div ref={trackRef} className="cal-track">
            {warm && showNeighbour(pages.prev) ? panel(pages.prev[0], pages.prev, lazyPrev, false) : placeholder("ph-prev")}
            {panel(dates[0], dates, centreSelected, true)}
            {warm && showNeighbour(pages.next) ? panel(pages.next[0], pages.next, lazyNext, false) : placeholder("ph-next")}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Dates of the previous, current and next page, stable per page so a tap on
 *  another day of the same page never rebuilds (or re-renders) any grid. */
function usePageDates(mode: CalendarMode, selected: ISODate): PageDates {
  const key = mode === "week" ? weekDates(selected)[0] : selected.slice(0, 7);
  return useMemo(() => {
    if (mode === "week") {
      return {
        prev: weekDates(addDays(key, -7)),
        cur: weekDates(key),
        next: weekDates(addDays(key, 7)),
      };
    }
    const anchor = `${key}-15`;
    return {
      prev: monthGrid(addMonths(anchor, -1)),
      cur: monthGrid(anchor),
      next: monthGrid(addMonths(anchor, 1)),
    };
  }, [mode, key]);
}

function isEditable(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !!target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
  );
}

/** Flat, text-first calendar: one number, one mark, no boxes or coloured tiles.
 *
 *  Week and month are one fold, and the sheet of tasks below is the handle: a
 *  vertical drag anywhere on the sheet (page scrolled to the top), on the
 *  calendar, or on the grabber (`handleRef`) moves the sheet 1:1 and uncovers
 *  or covers the month under it. The layout stays frozen while the finger is
 *  down and while the sheet settles, so only transforms and opacity move; one
 *  frame after the settle the real layout flips and the transforms are cleared.
 *  The fold is driven straight on the DOM, so a drag never re-renders a grid. */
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
  /** A grabber at the sheet's top edge; it also folds the calendar. */
  handleRef?: RefObject<HTMLElement | null>;
}) {
  const { data, ready, actions } = useStore();
  const week = mode === "week";

  const weekPages = usePageDates("week", selected);
  const monthPages = usePageDates("month", selected);

  // A week is always inside its month grid, so one materialise range covers
  // both pages, and the neighbour months slide in with their marks.
  const rangeKey = `${monthPages.prev[0]}|${monthPages.next[monthPages.next.length - 1]}`;
  const ruleSig = data.tasks
    .filter((t) => t.rrule && !t.deletedAt && !t.archivedAt)
    .map((t) => `${t.id}${t.rrule}${t.date}`)
    .join();
  useEffect(() => {
    if (ready) actions.materialize([...monthPages.prev, ...monthPages.cur, ...monthPages.next]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rangeKey, ruleSig, ready]);

  const sectionRef = useRef<HTMLElement>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const weekRef = useRef<HTMLDivElement>(null);
  const monthRef = useRef<HTMLDivElement>(null);
  const weekPageRef = useRef<HTMLDivElement>(null);
  const monthPageRef = useRef<HTMLDivElement>(null);
  const chevronRef = useRef<HTMLButtonElement>(null);
  const weekPager = useRef<Pager | null>(null);
  const monthPager = useRef<Pager | null>(null);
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
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const select = useCallback((date: ISODate) => onSelectRef.current(date), []);
  /** The fold's state. `layoutP` is the progress the layout currently matches
   *  (0 week, 1 month); `visualP` what is painted; both differ only mid-fold. */
  const fold = useRef({
    layoutP: mode === "month" ? 1 : 0,
    visualP: mode === "month" ? 1 : 0,
    token: 0,
    busy: false,
    timer: 0,
    end: null as ((e: TransitionEvent) => void) | null,
  });

  const measure = useCallback(() => {
    const weekHeight = validHeight(weekRef.current?.getBoundingClientRect().height);
    const monthHeight = validHeight(monthRef.current?.getBoundingClientRect().height);
    const numberTop = (page: HTMLDivElement | null) => {
      const num = page?.querySelector(`.cal-panel[data-centre="true"] [data-date="${selectedRef.current}"] .cal-num`);
      return page && num ? num.getBoundingClientRect().top - page.getBoundingClientRect().top : null;
    };
    const weekTop = numberTop(weekRef.current);
    const monthTop = numberTop(monthRef.current);
    metrics.current = {
      week: weekHeight,
      month: monthHeight,
      offset: weekTop !== null && monthTop !== null ? monthTop - weekTop : 0,
    };
  }, []);

  const getSheet = useCallback(
    () => handleRef?.current?.closest<HTMLElement>(".sheet") ?? null,
    [handleRef],
  );
  /** Everything below the calendar that rides with the fold. */
  const movers = useCallback(
    () => [getSheet(), chevronRef.current].filter((el): el is HTMLElement => !!el),
    [getSheet],
  );

  /** Paint the fold at progress `p` — transform and opacity only. */
  const paint = useCallback(
    (p: number) => {
      const f = fold.current;
      const weekPage = weekPageRef.current;
      const monthPage = monthPageRef.current;
      if (!weekPage || !monthPage) return;
      f.visualP = p;
      const { week: wh, month: mh, offset } = metrics.current;
      const range = wh !== null && mh !== null ? mh - wh : 0;
      const s = foldPaint(p, offset);
      weekPage.style.transform = s.weekY === 0 ? "" : `translate3d(0, ${s.weekY.toFixed(2)}px, 0)`;
      weekPage.style.opacity = String(s.weekOpacity);
      // The week's own weekday letters vanish early so they never ghost over the month's header row.
      weekPage.style.setProperty("--wk-letter", String(s.weekLetters));
      monthPage.style.transform = s.monthY === 0 ? "" : `translate3d(0, ${s.monthY.toFixed(2)}px, 0)`;
      monthPage.style.opacity = String(s.monthOpacity);
      const y = foldOffset(p, f.layoutP, range);
      for (const el of movers()) el.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0)`;
    },
    [movers],
  );

  const setTransitions = useCallback(
    (ms: number) => {
      const pageT = ms > 0 ? `transform ${ms}ms ${SHEET_CURVE}, opacity ${ms}ms ${SHEET_CURVE}` : "none";
      const moverT = ms > 0 ? `transform ${ms}ms ${SHEET_CURVE}` : "none";
      for (const page of [weekPageRef.current, monthPageRef.current]) if (page) page.style.transition = pageT;
      for (const el of movers()) el.style.transition = moverT;
    },
    [movers],
  );

  const beginFold = useCallback(
    (phase: "drag" | "settle") => {
      if (pagesRef.current) pagesRef.current.dataset.fold = phase;
      const sheet = getSheet();
      if (sheet) sheet.dataset.folding = "true";
    },
    [getSheet],
  );

  /** Back to the plain layout: no transforms, no transitions, the CSS rules own the look. */
  const resetStyles = useCallback(() => {
    const f = fold.current;
    f.visualP = f.layoutP;
    f.busy = false;
    const sheet = getSheet();
    // An interrupted settle's listener is stale forever otherwise.
    if (f.end) sheet?.removeEventListener("transitionend", f.end);
    f.end = null;
    const pages = pagesRef.current;
    if (pages) delete pages.dataset.fold;
    for (const page of [weekPageRef.current, monthPageRef.current]) {
      if (!page) continue;
      page.style.transform = "";
      page.style.opacity = "";
      page.style.transition = "";
      page.style.removeProperty("--wk-letter");
    }
    for (const el of movers()) {
      el.style.transform = "";
      el.style.transition = "";
    }
    if (sheet) delete sheet.dataset.folding;
  }, [movers, getSheet]);

  /** Ease to progress `toP`, then commit: flip the real layout in one frame. */
  const settle = useCallback(
    (toP: number, ms: number) => {
      const f = fold.current;
      window.clearTimeout(f.timer);
      const token = ++f.token;
      f.busy = true;
      beginFold("settle");
      setTransitions(ms);
      paint(toP);
      const sheet = getSheet();
      // Reversing mid-settle must not leave the previous listener behind.
      if (f.end) sheet?.removeEventListener("transitionend", f.end);
      let fired = false;
      const fin = () => {
        if (fired || token !== f.token) return;
        fired = true;
        window.clearTimeout(f.timer);
        sheet?.removeEventListener("transitionend", onEnd);
        if (f.end === onEnd) f.end = null;
        f.busy = false;
        const target: CalendarMode = toP >= 0.5 ? "month" : "week";
        if (target !== modeRef.current) flushSync(() => onModeRef.current(target));
        // Mode unchanged (or the parent declined): put the plain layout back.
        if (pagesRef.current?.dataset.fold) resetStyles();
      };
      const onEnd = (e: TransitionEvent) => {
        if (e.target === sheet && e.propertyName === "transform") fin();
      };
      f.end = onEnd;
      sheet?.addEventListener("transitionend", onEnd);
      f.timer = window.setTimeout(fin, ms > 0 ? ms + 80 : 0);
    },
    [beginFold, getSheet, paint, resetStyles, setTransitions],
  );

  // Re-read both pages when the selection or the mode changes (the selected
  // row moves), before the fold effect below uses the numbers. A size change
  // (fonts, theme, rotation) is the resize/mutation observers' job: reading
  // layout after every render forced a full reflow each time.
  useLayoutEffect(() => {
    measure();
  }, [selected, mode, measure]);

  // The mode changed. After our own settle the screen already shows it: just
  // drop the transforms. After a tap on the grabber, nothing has moved yet:
  // flip the layout, put everything back where it was with transforms, and
  // play the fold from there.
  useLayoutEffect(() => {
    const f = fold.current;
    const to = mode === "month" ? 1 : 0;
    if (to === f.layoutP) return;
    f.layoutP = to;
    f.token++; // a settle still pending belongs to the old layout
    window.clearTimeout(f.timer);
    if (Math.abs(f.visualP - to) < 0.001) {
      resetStyles();
      return;
    }
    const from = f.visualP;
    beginFold("settle");
    setTransitions(0);
    paint(from);
    void pagesRef.current?.offsetHeight; // commit the start before easing away from it
    settle(to, prefersReducedMotion() ? 0 : SHEET_MS);
  }, [mode, beginFold, paint, resetStyles, setTransitions, settle]);

  useEffect(() => {
    const remeasure = () => measure();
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
  }, [measure]);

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
    const handle = handleRef?.current ?? null;
    const start = (e: TouchEvent) => {
      g = null;
      if (e.touches.length !== 1 || fold.current.busy) return;
      // Typing, a long-press reorder and a row's own swipe keep their finger.
      if (isEditable(e.target) || isTaskDragActive()) return;
      const onHandle = !!handle && e.target instanceof Node && handle.contains(e.target);
      // A scrolled page owns the drag; the grabber always folds.
      const scroller = sectionRef.current?.closest("main");
      if (!onHandle && scroller && scroller.scrollTop > 1) return;
      const t = e.touches[0];
      const p0 = fold.current.layoutP;
      g = { x: t.clientX, y: t.clientY, p0, p: p0, handle: onHandle, claimed: null, samples: [{ y: t.clientY, t: performance.now() }] };
    };
    const move = (e: TouchEvent) => {
      if (!g || e.touches.length !== 1) return;
      if (isTaskDragActive()) {
        cancel();
        return;
      }
      const t = e.touches[0];
      const dx = t.clientX - g.x;
      const dy = t.clientY - g.y;
      if (g.claimed === null) {
        if (Math.hypot(dx, dy) < MODE_LOCK_PX) {
          if (g.handle && e.cancelable) e.preventDefault();
          return;
        }
        // Axis lock, decided once: vertical clearly dominant and the direction
        // that changes the view. Anything else is left to scroll or page.
        g.claimed = claimsModeDrag(modeRef.current, dx, dy, g.handle);
        if (!g.claimed) {
          g = null;
          return;
        }
        beginFold("drag");
        setTransitions(0);
      }
      if (e.cancelable) e.preventDefault();
      g.p = dragProgress(g.p0, dy, range());
      g.samples.push({ y: t.clientY, t: performance.now() });
      if (g.samples.length > 10) g.samples.shift();
      paint(g.p);
    };
    const finish = (commit: boolean) => {
      const cur = g;
      g = null;
      if (!cur?.claimed) return;
      draggedAt = performance.now();
      const v = releaseVelocity(cur.samples);
      const target = commit ? settleMode(cur.p, v) : modeRef.current;
      const toP = target === "month" ? 1 : 0;
      const ms = prefersReducedMotion() ? 0 : settleDuration(Math.abs(toP - cur.p) * range(), v);
      settle(toP, ms);
    };
    const end = () => finish(true);
    const cancel = () => finish(false);
    // A drag that ends over a day or the grabber must not also tap it.
    const swallowClick = (e: MouseEvent) => {
      if (performance.now() - draggedAt > 450) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const targets: HTMLElement[] = [];
    if (sectionRef.current) targets.push(sectionRef.current);
    const sheet = getSheet();
    if (sheet) targets.push(sheet);
    else if (handle) targets.push(handle);
    const offs = targets.map((el) => {
      el.addEventListener("touchstart", start, { passive: true });
      el.addEventListener("touchmove", move, { passive: false });
      el.addEventListener("touchend", end);
      el.addEventListener("touchcancel", cancel);
      el.addEventListener("click", swallowClick, true);
      return () => {
        el.removeEventListener("touchstart", start);
        el.removeEventListener("touchmove", move);
        el.removeEventListener("touchend", end);
        el.removeEventListener("touchcancel", cancel);
        el.removeEventListener("click", swallowClick, true);
      };
    });
    return () => {
      offs.forEach((off) => off());
      g = null;
      window.clearTimeout(fold.current.timer);
      fold.current.token++;
      resetStyles();
    };
  }, [handleRef, getSheet, beginFold, paint, resetStyles, setTransitions, settle]);

  function go(step: 1 | -1) {
    const pager = week ? weekPager.current : monthPager.current;
    if (pager) pager.slide(step);
    else onSelect(week ? addDays(selected, 7 * step) : addMonths(selected, step));
  }

  /** What a page lands on: a week or month away, same weekday or day number. */
  const stepSelected = (step: 1 | -1, kind: CalendarMode) =>
    kind === "week" ? addDays(selected, 7 * step) : addMonths(selected, step);

  const paged = useCallback(
    (step: 1 | -1) => onSelectRef.current(modeRef.current === "week" ? addDays(selectedRef.current, 7 * step) : addMonths(selectedRef.current, step)),
    [],
  );

  const arrow = "cal-press flex h-11 w-11 items-center justify-center text-muted hover:text-ink";

  return (
    <section ref={sectionRef} aria-label="Calendar" className="select-none !px-1.5 !pb-0 !pt-1.5">
      <div ref={pagesRef} className="cal-pages" data-mode={mode}>
        <CalendarPage
          mode="week"
          pages={weekPages}
          selected={selected}
          prevSelected={stepSelected(-1, "week")}
          nextSelected={stepSelected(1, "week")}
          onSelect={select}
          onPaging={paged}
          active={pageInFlow(mode, "week")}
          measureRef={weekRef}
          pageRef={weekPageRef}
          pagerRef={weekPager}
        />
        <CalendarPage
          mode="month"
          pages={monthPages}
          selected={selected}
          prevSelected={stepSelected(-1, "month")}
          nextSelected={stepSelected(1, "month")}
          onSelect={select}
          onPaging={paged}
          active={pageInFlow(mode, "month")}
          measureRef={monthRef}
          pageRef={monthPageRef}
          pagerRef={monthPager}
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
        ref={chevronRef}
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
