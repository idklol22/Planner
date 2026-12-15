import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  memo,
  useDeferredValue,
  useSyncExternalStore,
} from "react";
import { createPortal, flushSync } from "react-dom";
import { Menu, SlidersHorizontal } from "lucide-react";
import {
  addDays,
  formatDayTitle,
  fromISODate,
  startOfWeek,
  todayISO,
  type ISODate,
} from "../domain/dates";
import { ghostsFor } from "../domain/habits";
import { type Habit } from "../domain/model";
import { CATEGORY_COLORS } from "../domain/palette";
import { catColor } from "../theme/store";
import type { SharedProfile } from "../shared/model";
import {
  activeCategories,
  sectionsForDay,
  tasksForDay,
  unfinishedTopLevelOn,
  type Section,
} from "../domain/tasks";
import {
  resolveSwipe,
  rubberBand,
  SWIPE_COMMIT_PX,
  SWIPE_MAX_PX,
  type SwipeState,
} from "../domain/swipe";
import {
  daySlideDirection,
  INBOX_KEY,
  partitionDaySections,
  sectionKey,
  type DaySectionRow,
} from "../domain/daySections";
import { dropIndex, groupFor, stepTarget } from "../domain/reorder";
import { useKeyboardInset } from "../lib/keyboard";
import { MOTION_MS, usePresence, usePresenceEntered } from "../lib/motion";
import { MotionRow, useFlipRows, useMotionRows, withMovedRow } from "../motion/dayMotion";
import { useStore } from "../state/store";
import { useToast } from "../state/toast";
import { Calendar, type CalendarMode } from "./Calendar";
import { CalorieBar } from "./CalorieBar";
import { ProfileSwitcher } from "./ProfileSwitcher";
import { NotesForYou } from "./NotesForYou";
import { DeadlinesCard } from "./DeadlinesCard";
import { TaskMark } from "./TaskMark";
import { HabitEditor } from "./HabitEditor";
import { CategoryGoals } from "./CategoryGoals";
import { WeekSummaryCard } from "./Summaries";
import { TaskRow } from "./TaskRow";
import { settleRow, useTaskDrag, type DropPosition } from "./useTaskDrag";
import {
  InlineAdd,
  type InlineAddKind,
  type InlineController,
  type InlineState,
} from "./InlineAdd";
import { outsideTapDecision } from "./inlineSave";
import { useMenuKeyboard } from "./shared/popup";

/** Pressing these must not blur the open add field before their click arrives. */
const keepFieldFocus = (event: { preventDefault(): void }) => event.preventDefault();

export type MenuPage = "categories" | "habits" | "archive" | "settings";

const MENU_ITEMS: readonly (readonly [MenuPage, string])[] = [
  ["categories", "Categories"],
  ["habits", "Habits"],
  ["archive", "Archive"],
  ["settings", "Settings"],
];

interface Prefs {
  showCompleted: boolean;
}
const PREFS_KEY = "planner.prefs";

function loadPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return { showCompleted: true, ...JSON.parse(raw) };
  } catch {
    // ignore: fall back to defaults
  }
  return { showCompleted: true };
}

/** A habit suggestion for the day: faded row with a dashed mark. Tap to make it a task. */
function GhostRow({
  habit,
  color,
  onAccept,
  onEdit,
}: {
  habit: Habit;
  color: string;
  onAccept: () => void;
  onEdit: () => void;
}) {
  return (
    <div className="group animate-fade flex min-h-11 items-center gap-1.5 opacity-70 transition-opacity duration-[var(--motion-fast)] ease-[var(--ease-out)] hover:opacity-100">
      <button onClick={onAccept} aria-label={`Add "${habit.title}" as a task`} className="mark-btn day-press">
        <TaskMark color={color} ghost />
      </button>
      <button onClick={onAccept} className="day-press flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left">
        <span className="min-w-0 flex-1 truncate text-[14.5px] leading-snug text-faint">{habit.title}</span>
        <span className="shrink-0 text-[12px] text-faint">habit</span>
      </button>
      <button
        onClick={onEdit}
        aria-label={`Edit habit ${habit.title}`}
        className="day-press flex h-11 w-11 shrink-0 items-center justify-center text-[14px] text-faint hover:text-ink"
      >
        ...
      </button>
    </div>
  );
}

const SWIPE_REST: SwipeState = { axis: null, dx: 0, action: null, settled: false };

/** One quiet, flat header: colour dot, name, count and a "+" at the right.
 *  Tapping the name opens a goals popover; swiping left still archives. */
function CategoryHeader({
  name,
  color,
  count,
  canArchive,
  onAddTask,
  onAddGoal,
  onArchive,
}: {
  name: string;
  color: string;
  count: string | null;
  canArchive: boolean;
  onAddTask: () => void;
  onAddGoal: () => void;
  onArchive: () => void;
}) {
  const [menu, setMenu] = useState(false);
  const menuShown = usePresence(menu, MOTION_MS.fast);
  const menuEntered = usePresenceEntered(menuShown.mounted);
  const nameButton = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0, above: false });
  // Escape closes the topmost menu; focus lands on the first item on open and
  // returns here on close. The hook also handles roving arrow navigation.
  const { close, onKeyDown } = useMenuKeyboard(menu, popover, nameButton, setMenu);

  // The popover is portalled to <body>: the header keeps a swipe transform and
  // the sheet blurs, either of which would re-anchor a fixed child on iOS.
  // Re-measure on scroll/resize so it stays glued to the header, and flip above
  // it when the viewport has no room below (the TaskRow menu does the same).
  useLayoutEffect(() => {
    if (!menu) return;
    const place = () => {
      const rect = nameButton.current?.getBoundingClientRect();
      const el = popover.current;
      if (!rect || !el) return;
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const gap = 4;
      const edge = 8;
      const below = rect.bottom + gap;
      const above = rect.top - gap - height;
      const flip = below + height + edge > window.innerHeight && above >= edge;
      setPopoverPos({
        top: flip ? above : below,
        left: Math.max(edge, Math.min(rect.left, window.innerWidth - width - edge)),
        above: flip,
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [menu]);

  const [swipe, setSwipe] = useState<SwipeState>(SWIPE_REST);
  const [rubber, setRubber] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null);
  const axis = useRef<"x" | "y" | null>(null);
  const swiped = useRef(false);

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    swiped.current = false;
    if (!canArchive || e.pointerType === "mouse") return;
    if (!e.currentTarget.contains(e.target as Node)) return;
    if ((e.target as Element).closest("input,textarea,select")) return;
    start.current = { x: e.clientX, y: e.clientY };
    axis.current = null;
    setRubber(0);
    setSwipe(
      resolveSwipe({
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        x: e.clientX,
        y: e.clientY,
        axis: null,
        pointerDown: true,
      }),
    );
    setDragging(true);
    // No capture yet: a plain tap must still reach the button under the finger.
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!start.current || e.pointerType === "mouse") return;
    const from = start.current;
    const next = resolveSwipe({
      pointerType: e.pointerType,
      startX: from.x,
      startY: from.y,
      x: e.clientX,
      y: e.clientY,
      axis: axis.current,
      pointerDown: true,
    });
    if (next.axis === "y") {
      // Vertical scroll wins: hand the gesture back to the browser.
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      start.current = null;
      setDragging(false);
      setRubber(0);
      setSwipe(SWIPE_REST);
      return;
    }
    if (next.axis === "x") {
      e.preventDefault();
      axis.current = "x";
      swiped.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setRubber(rubberBand(e.clientX - from.x));
    setSwipe(next);
  }

  function cancelSwipe() {
    start.current = null;
    axis.current = null;
    setDragging(false);
    setRubber(0);
    setSwipe(SWIPE_REST);
  }

  function endSwipe(e: ReactPointerEvent<HTMLDivElement>) {
    if (!start.current) return;
    const from = start.current;
    const locked = axis.current;
    start.current = null;
    axis.current = null;
    setDragging(false);
    setRubber(0);
    setSwipe(SWIPE_REST);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const resolved = resolveSwipe({
      pointerType: e.pointerType,
      startX: from.x,
      startY: from.y,
      x: e.clientX,
      y: e.clientY,
      axis: locked,
      pointerDown: false,
    });
    // The shared resolver calls a leftward commit "delete"; a category header
    // has no delete gesture, so a full left swipe archives it instead.
    if (resolved.action === "delete") onArchive();
  }

  function onClickCapture(e: ReactMouseEvent<HTMLDivElement>) {
    if (!swiped.current) return;
    swiped.current = false;
    e.preventDefault();
    e.stopPropagation();
  }

  const displayDx = dragging ? rubber : swipe.dx;
  const width = Math.min(Math.abs(displayDx), SWIPE_MAX_PX);
  const opacity = Math.min(1, Math.abs(displayDx) / SWIPE_COMMIT_PX);

  return (
    <>
    <div
      className="module-head day-fade-in relative touch-pan-y"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endSwipe}
      onPointerCancel={cancelSwipe}
      onClickCapture={onClickCapture}
    >
      {canArchive && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 z-0 flex items-center justify-end overflow-hidden"
          style={{ width: displayDx < 0 ? width : 0, opacity: displayDx < 0 ? opacity : 0 }}
        >
          <button
            type="button"
            tabIndex={-1}
            onClick={onArchive}
            className="day-press pointer-events-auto h-11 px-3 text-[13px] text-muted"
          >
            Archive
          </button>
        </div>
      )}
      <div
        className="relative z-10 flex w-full min-w-0 items-center gap-2"
        style={{
          transform: `translateX(${displayDx}px)`,
          transition: dragging ? "none" : "transform var(--motion) var(--ease-spring)",
        }}
      >
        <span aria-hidden className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ backgroundColor: color }} />
        {canArchive ? (
          <button
            ref={nameButton}
            type="button"
            onClick={() => setMenu((v) => !v)}
            aria-expanded={menu}
            aria-haspopup="menu"
            className="day-press min-h-11 min-w-0 truncate text-left text-[13px] font-semibold text-muted"
          >
            {name}
          </button>
        ) : (
          <span className="min-w-0 truncate text-[13px] font-semibold text-muted">{name}</span>
        )}
        {count && <span className="shrink-0 text-[12px] tabular-nums text-faint">{count}</span>}
        <span className="flex-1" />
        <button
          type="button"
          onClick={onAddTask}
          onMouseDown={keepFieldFocus}
          aria-label={`Add task to ${name}`}
          data-inline-add-keep-tap
          className="day-press inline-add-trigger flex h-11 w-11 shrink-0 items-center justify-center text-[20px] leading-none text-muted hover:text-ink"
        >
          <span aria-hidden>+</span>
        </button>
      </div>
    </div>
      {canArchive &&
        menuShown.mounted &&
        createPortal(
          <>
            <button
              aria-label={`Close ${name} menu`}
              className={`day-backdrop fixed inset-0 z-10 cursor-default ${menuShown.closing ? "closing" : menuEntered ? "" : "is-pre"}`}
              onClick={close}
            />
            <div
              ref={popover}
              role="menu"
              data-popup-open="true"
              onKeyDown={onKeyDown}
              style={{ top: popoverPos.top, left: popoverPos.left }}
              className={`day-pop fixed z-20 w-48 border border-line bg-[var(--pop)] py-1 ${
                popoverPos.above ? "origin-bottom-left" : "origin-top-left"
              } ${menuShown.closing ? "closing" : menuEntered ? "" : "is-pre"}`}
            >
              <button
                role="menuitem"
                aria-label={`Add goal to ${name}`}
                data-inline-add-keep-tap
                onMouseDown={keepFieldFocus}
                onClick={() => {
                  close();
                  onAddGoal();
                }}
                className="day-press flex min-h-11 w-full px-3 text-left text-[13px] text-ink hover:text-accent"
              >
                Add goal
              </button>
              <button
                role="menuitem"
                onClick={() => {
                  close();
                  onArchive();
                }}
                className="day-press flex min-h-11 w-full px-3 text-left text-[13px] text-ink hover:text-accent"
              >
                Archive
              </button>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

interface SectionShare {
  inline: InlineState | null;
  controllerRef: RefObject<InlineController | null>;
  onAdd: (target: string | null, kind: InlineAddKind) => void;
  onCloseInline: () => void;
  /** Header "Add goal": reveal + focus the category's persistent goal field
   *  (the one goal-adding path, GG-01 review 1) instead of opening InlineAdd. */
  goalFocus: { categoryId: string; seq: number } | null;
  onFocusGoal: (categoryId: string) => void;
  onOpenTask: (id: string) => void;
  onEditHabit: (habit: Habit) => void;
}

function CategorySection({
  section,
  ghosts,
  date,
  inline,
  controllerRef,
  onAdd,
  onCloseInline,
  goalFocus,
  onFocusGoal,
  onOpenTask,
  onEditHabit,
}: {
  section: Section;
  ghosts: Habit[];
  date: ISODate;
} & SectionShare) {
  const { actions } = useStore();
  const notify = useToast();
  const taskRows = useMotionRows(section.tasks);
  const flip = useFlipRows(taskRows.rows.map((row) => row.item.id));
  const cat = section.category;
  const color = cat ? catColor(cat.color) : "var(--accent)";
  const name = cat?.name ?? "Inbox";
  const target = cat?.id ?? null;
  const count = section.tasks.length
    ? `${section.tasks.filter((t) => t.done).length}/${section.tasks.length}`
    : null;
  const taskField = inline?.kind === "task" && inline.target === target ? inline : null;

  function archiveCategory() {
    if (!cat) return;
    actions.archiveCategory(cat.id, true);
    notify("Category archived", "success", {
      label: "Undo",
      onClick: () => actions.archiveCategory(cat.id, false),
      durationMs: 5000,
    });
  }

  return (
    <section aria-label={name} className="module" data-drop-category={target ?? ""}>
      <CategoryHeader
        name={name}
        color={color}
        count={count}
        canArchive={!!cat}
        onAddTask={() => onAdd(target, "task")}
        onAddGoal={() => cat && onFocusGoal(cat.id)}
        onArchive={archiveCategory}
      />
      {cat && (
        <CategoryGoals
          categoryId={cat.id}
          color={color}
          date={date}
          focusAddSignal={goalFocus?.categoryId === cat.id ? goalFocus.seq : 0}
          onOpenTask={onOpenTask}
        />
      )}
      <div data-drop-list>
        {taskRows.rows.map(({ item: task, present, entering }) => (
          <MotionRow
            key={task.id}
            present={present}
            entering={entering}
            exitMs={taskRows.exitMs}
            innerRef={flip(task.id)}
            onExited={() => taskRows.drop(task.id)}
          >
            <TaskRow task={task} color={color} onOpen={onOpenTask} />
          </MotionRow>
        ))}
        {ghosts.map((habit) => (
          <GhostRow
            key={habit.id}
            habit={habit}
            color={color}
            onAccept={() => actions.acceptGhost(habit.id, date)}
            onEdit={() => onEditHabit(habit)}
          />
        ))}
        {taskField && (
          <InlineAdd
            key={taskField.id}
            date={taskField.date}
            target={target}
            kind="task"
            placeholder="New task"
            onClose={onCloseInline}
            controllerRef={controllerRef}
          />
        )}
      </div>
    </section>
  );
}

// Everything below the day header is expensive to render and does not care
// about the calendar's mode or about a selection that is still settling, so
// each piece skips a render whose props are unchanged.
const DeadlinesCardM = memo(DeadlinesCard);
const WeekSummaryCardM = memo(WeekSummaryCard);
const CalorieBarM = memo(CalorieBar);

/** The calendar's week/month mode lives outside React state: the fold commits
 *  it at the end of every settle, and that must re-render only the calendar and
 *  the grabber, never the whole day. */
function createModeStore(initial: CalendarMode) {
  let mode = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => mode,
    set(next: CalendarMode) {
      if (next === mode) return;
      mode = next;
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
  };
}
type ModeStore = ReturnType<typeof createModeStore>;

function FoldCalendar({
  store,
  selected,
  onSelect,
  handleRef,
}: {
  store: ModeStore;
  selected: ISODate;
  onSelect: (date: ISODate) => void;
  handleRef: RefObject<HTMLElement | null>;
}) {
  const mode = useSyncExternalStore(store.subscribe, store.get);
  return (
    <Calendar selected={selected} onSelect={onSelect} mode={mode} onModeChange={store.set} handleRef={handleRef} />
  );
}

/** Drag it (or tap it) to fold the calendar between week and month. */
function FoldGrabber({ store, grabberRef }: { store: ModeStore; grabberRef: RefObject<HTMLButtonElement | null> }) {
  const mode = useSyncExternalStore(store.subscribe, store.get);
  return (
    <button
      ref={grabberRef}
      type="button"
      onClick={() => store.set(store.get() === "week" ? "month" : "week")}
      aria-label={mode === "week" ? "Switch to month view" : "Switch to week view"}
      aria-expanded={mode === "month"}
      className="sheet-grabber lg:hidden"
    >
      <span aria-hidden className="sheet-grabber-pill" />
    </button>
  );
}

const openTaskPage = (id: string) => {
  window.location.hash = `#/task/${id}`;
};

/** The day's sections live in their own keyed component so a day change starts
 *  a clean presence lifecycle: the whole list slides in, sections do not also
 *  animate as if they were new. */
const DaySectionList = memo(function DaySectionList({
  visible,
  selected,
  ...share
}: {
  visible: readonly DaySectionRow[];
  selected: ISODate;
} & SectionShare) {
  const items = visible.map((row) => ({ id: sectionKey(row.section), ...row }));
  const sections = useMotionRows(items);
  const { data, actions } = useStore();
  const list = useRef<HTMLDivElement>(null);
  const dragging = useTaskDrag(list, move);
  const hasInbox = visible.some((row) => !row.section.category);

  const rowOf = (id: string) =>
    list.current?.querySelector<HTMLElement>(`[data-task-row="${CSS.escape(id)}"]`);

  /** Commit a drop or a keyboard step and glide the row from `from`. */
  function move(id: string, to: DropPosition, from?: DOMRect) {
    const live = new Set(activeCategories(data.categories).map((c) => c.id));
    const group = groupFor(data.tasks, selected, to.categoryId, live).map((t) => t.id);
    const shown =
      visible.find((row) => (row.section.category?.id ?? null) === to.categoryId)?.section.tasks ?? [];
    const index = dropIndex(group, id, shown.map((t) => t.id), to.visibleIndex);
    // An Inbox that empties or appears with this move must not animate either.
    const commit = () => flushSync(() => actions.moveTask(id, to.categoryId, index));
    withMovedRow(INBOX_KEY, () => withMovedRow(id, commit));
    const row = rowOf(id);
    if (row && from) settleRow(row, from);
  }

  /** Alt+ArrowUp/Down moves the focused row one step. */
  function onReorderKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    // The portalled row menu bubbles here through React: not a row.
    if (!event.currentTarget.contains(event.target as Node)) return;
    const id = (event.target as Element).closest<HTMLElement>("[data-task-row]")?.dataset.taskRow;
    if (!id) return;
    event.preventDefault();
    event.stopPropagation();
    const groups = visible.map((row) => ({
      categoryId: row.section.category?.id ?? null,
      ids: row.section.tasks.map((t) => t.id),
    }));
    if (!hasInbox) groups.push({ categoryId: null, ids: [] });
    const to = stepTarget(groups, id, event.key === "ArrowUp" ? -1 : 1);
    if (!to) return;
    move(id, to, rowOf(id)?.getBoundingClientRect());
    const next = rowOf(id);
    next?.querySelector<HTMLElement>("button:not(.mark-btn)")?.focus();
    next?.scrollIntoView?.({ block: "nearest" });
  }

  return (
    <div ref={list} onKeyDown={onReorderKey} className="space-y-3.5">
      {sections.rows.map(({ item, present, entering }) => (
        <MotionRow
          key={item.id}
          present={present}
          entering={entering}
          exitMs={sections.exitMs}
          onExited={() => sections.drop(item.id)}
        >
          <CategorySection section={item.section} ghosts={item.ghosts} date={selected} {...share} />
        </MotionRow>
      ))}
      {/* An empty Inbox has no section of its own; offer one while dragging. */}
      {dragging && !hasInbox && (
        <section aria-label="Inbox" className="module" data-drop-category="">
          <div className="module-head min-h-11 text-[13px] font-semibold text-muted">Inbox</div>
          <div data-drop-list />
        </section>
      )}
    </div>
  );
});

const SUGGESTIONS = ["Study", "Work", "Health", "Personal"];

type EditorState = Habit | null;

/** The day's progress as a small ring beside the count: it fills as tasks get done. */
function DayRing({ done, total }: { done: number; total: number }) {
  const r = 7;
  const c = 2 * Math.PI * r;
  const part = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <svg aria-hidden width="18" height="18" viewBox="0 0 18 18" className="day-ring shrink-0">
      <circle cx="9" cy="9" r={r} className="day-ring-track" />
      <circle
        cx="9"
        cy="9"
        r={r}
        className="day-ring-fill"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - part)}
        data-full={part === 1}
      />
    </svg>
  );
}

export function DayView({
  selected,
  onSelect,
  addSignal,
  onOpenPage,
  onManageCategories,
  active = true,
  profile,
  self,
  onProfile,
}: {
  selected: ISODate;
  onSelect: (date: ISODate) => void;
  addSignal: number;
  onOpenPage: (page: MenuPage) => void;
  onManageCategories: () => void;
  /** False while a menu page or the task document covers the day. */
  active?: boolean;
  /** Profile circles live in this header; the shared view renders its own. */
  profile?: SharedProfile;
  /** Device owner, so the circles read "self"/"other" on either device. */
  self?: SharedProfile;
  onProfile?: (profile: SharedProfile) => void;
}) {
  const { data, actions } = useStore();
  const notify = useToast();
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [inline, setInline] = useState<InlineState | null>(null);
  const [goalFocus, setGoalFocus] = useState<{ categoryId: string; seq: number } | null>(null);
  const inlineRef = useRef(inline);
  inlineRef.current = inline;
  const inlineController = useRef<InlineController | null>(null);
  const suppressClick = useRef(false);
  const inlineSeq = useRef(0);
  const keyboard = useKeyboardInset();
  const [listMenu, setListMenu] = useState(false);
  const [mainMenu, setMainMenu] = useState(false);
  const modeStore = useMemo(
    () =>
      createModeStore(
        typeof window !== "undefined" && window.matchMedia?.("(min-width: 1024px)").matches ? "month" : "week",
      ),
    [],
  );
  const setMode = modeStore.set;
  // Follow viewport changes (resize, rotation, desktop window snapping) the
  // same way the initial media query does, with both listener APIs covered.
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(min-width: 1024px)");
    const update = () => setMode(query.matches ? "month" : "week");
    update();
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", update);
      return () => query.removeEventListener("change", update);
    }
    query.addListener(update);
    return () => query.removeListener(update);
  }, [setMode]);
  // The sheet's grabber folds the calendar between week and month.
  const grabber = useRef<HTMLButtonElement>(null);
  const [editor, setEditor] = useState<EditorState>(null);
  const editorKey = useRef(0);
  const [shownEditor, setShownEditor] = useState<EditorState>(null);
  const editorShown = usePresence(!!editor, MOTION_MS.sheet);
  if (editor && editor !== shownEditor) setShownEditor(editor);
  const [listMenuPos, setListMenuPos] = useState({ top: 0, left: 0 });
  const listButton = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const mainPopover = useRef<HTMLDivElement>(null);
  const listPopover = useRef<HTMLDivElement>(null);
  const mainShown = usePresence(mainMenu, MOTION_MS.fast);
  const optionsShown = usePresence(listMenu, MOTION_MS.fast);
  const mainEntered = usePresenceEntered(mainShown.mounted);
  const optionsEntered = usePresenceEntered(optionsShown.mounted);
  // Each menu keeps its own focus/arrow handling. The topmost one owns Escape,
  // so the shell never closes a page under an open menu.
  const mainKeys = useMenuKeyboard(mainMenu, mainPopover, mainButton, setMainMenu);
  const listKeys = useMenuKeyboard(listMenu, listPopover, listButton, setListMenu);
  // The calendar and the header follow `selected` at once; the heavy list
  // follows `day`, which React renders at low priority, so a tap or a page in
  // the calendar never waits on it. The list's slide-in starts when it commits.
  const day = useDeferredValue(selected);
  const lastSelected = useRef(day);
  const direction = useRef<ReturnType<typeof daySlideDirection>>(null);
  if (lastSelected.current !== day) {
    direction.current = daySlideDirection(lastSelected.current, day);
    lastSelected.current = day;
  }

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [prefs]);

  // The Options popover lives in a portal (the sheet blurs, so a fixed child
  // would otherwise be positioned against the sheet instead of the viewport).
  useLayoutEffect(() => {
    if (!listMenu) return;
    const place = () => {
      const rect = listButton.current?.getBoundingClientRect();
      if (!rect) return;
      setListMenuPos({
        top: rect.bottom + 4,
        left: Math.max(8, Math.min(window.innerWidth - 264, rect.right - 256)),
      });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [listMenu]);

  const closeInline = useCallback(() => setInline(null), []);

  /** Open a field inside the very tap that triggered it. flushSync mounts the
   *  row now; InlineAdd focuses in its layout effect, before iOS yields. */
  function openInline(target: string | null, kind: InlineAddKind) {
    // Switching lists saves the old draft to the day it was typed for.
    inlineController.current?.commit("switch");
    flushSync(() => {
      setInline({ id: ++inlineSeq.current, date: day, target, kind });
    });
  }

  // A tap above the keyboard should only dismiss it: save, then swallow the
  // click so nothing under the finger fires. Controls marked
  // `data-inline-add-keep-tap` (other "+" buttons and "Add goal") still work
  // in that one tap. These listeners live here so they outlive the field.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      // The persistent goal field (GG-01 review 1) is a field too: taps on
      // it — or on any keep-tap control — are never outside taps.
      if (el?.closest?.("[data-inline-add-field]") || el?.closest?.("[data-goal-add-field]")) {
        suppressClick.current = false;
        return;
      }
      const decision = outsideTapDecision(
        !!inlineRef.current,
        !!el?.closest?.("[data-inline-add-keep-tap]"),
      );
      // A drag that dismissed the field produces no click, leaving the old
      // suppression set. Every fresh pointerdown clears it before deciding.
      suppressClick.current = decision.suppress;
      if (!decision.commit) return;
      inlineController.current?.commit("outside");
      const focused = document.activeElement as HTMLElement | null;
      if (decision.blur && focused?.matches?.("[data-inline-add-field],[data-goal-add-field]")) focused.blur();
    };
    const onClickCapture = (e: MouseEvent) => {
      if (!suppressClick.current) return;
      suppressClick.current = false;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("click", onClickCapture, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("click", onClickCapture, true);
    };
  }, []);

  const today = todayISO();

  const visible = useMemo(() => {
    const base = sectionsForDay(data.tasks, data.categories, day, {
      showCompleted: prefs.showCompleted,
    });
    // Habit ghosts are suggestions for today and the future, never for past days.
    const ghosts = day >= today ? ghostsFor(day, data.habits, data.tasks) : [];
    const live = new Set(base.map((s) => s.category?.id).filter(Boolean));
    const forSection = (s: Section) =>
      ghosts.filter((h) =>
        s.category ? h.categoryId === s.category.id : !h.categoryId || !live.has(h.categoryId),
      );
    const looseGhosts = ghosts.some((h) => !h.categoryId || !live.has(h.categoryId));
    const needsInbox =
      !base.some((s) => !s.category) && (looseGhosts || !base.some((s) => s.category));
    const withInbox = needsInbox ? [...base, { category: null, tasks: [] } as Section] : base;
    const rows: DaySectionRow[] = withInbox.map((section) => ({ section, ghosts: forSection(section) }));
    return partitionDaySections(rows, data.goals);
  }, [data.tasks, data.categories, data.habits, data.goals, day, today, prefs.showCompleted]);

  const dayTasks = tasksForDay(data.tasks, day);
  const open = dayTasks.filter((t) => !t.done).length;
  const canMoveAllToToday = day < today && unfinishedTopLevelOn(data.tasks, day).length > 0;
  const hasCategories = data.categories.some((c) => !c.archived && !c.deletedAt);

  const openInlineRef = useRef(openInline);
  openInlineRef.current = openInline;
  const onAdd = useCallback(
    (target: string | null, kind: InlineAddKind) => openInlineRef.current(target, kind),
    [],
  );
  // Reveal + focus the category's persistent goal field in this tap (GG-01
  // review 1): no InlineAdd commit happens here — focusing the goal field
  // blurs any open task field, whose own blur saves its draft.
  const onFocusGoal = useCallback(
    (categoryId: string) =>
      setGoalFocus((prev) => ({
        categoryId,
        seq: (prev?.categoryId === categoryId ? prev.seq : 0) + 1,
      })),
    [],
  );
  const onEditHabit = useCallback((habit: Habit) => {
    editorKey.current += 1;
    setEditor(habit);
  }, []);

  // `n` (or a nav signal) opens the field of the first category, or Inbox.
  const lastSignal = useRef(addSignal);
  useEffect(() => {
    if (addSignal === lastSignal.current) return;
    lastSignal.current = addSignal;
    openInline(activeCategories(data.categories)[0]?.id ?? null, "task");
  }, [addSignal]);

  // A day change saves to the day the text was typed for: the field carries
  // its own frozen date, and InlineAdd's unmount cleanup is a last safety net.
  useEffect(() => {
    if (!inlineRef.current) return;
    inlineController.current?.commit("day-change");
    setInline(null);
  }, [selected]);

  // Covering the day with a task document or a menu page saves the draft.
  useEffect(() => {
    if (active || !inlineRef.current) return;
    inlineController.current?.commit("navigation");
    setInline(null);
  }, [active]);

  const rel =
    selected === today
      ? "Today"
      : selected === addDays(today, 1)
        ? "Tomorrow"
        : selected === addDays(today, -1)
          ? "Yesterday"
          : fromISODate(selected).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  const showWeekSummary = fromISODate(day).getDay() === 0;

  function moveAllToToday() {
    const { moved, undo } = actions.moveUnfinishedToToday(day);
    notify(`Moved ${moved} unfinished task${moved === 1 ? "" : "s"} to today`, "success", {
      label: "Undo",
      onClick: undo,
    });
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-3 pt-[calc(8px+var(--safe-top))] md:px-6 lg:px-8">
        <div className="flex flex-col gap-2 lg:sticky lg:top-6">
          <header className="flex items-center justify-between gap-3 px-1 lg:contents">
            <div className="min-w-0 lg:hidden">
              <h1 className="truncate text-[20px] font-bold leading-tight tracking-tight">{formatDayTitle(selected)}</h1>
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-faint">{rel}</div>
            </div>
            <div className="relative flex shrink-0 items-center gap-2 lg:fixed lg:right-6 lg:top-5 lg:z-30">
              {profile && self && onProfile && (
                <ProfileSwitcher value={profile} onChange={onProfile} />
              )}
              {selected !== today && (
                <button
                  onClick={() => onSelect(today)}
                  className="day-press animate-fade min-h-11 px-2 text-[13px] text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Today
                </button>
              )}
              <button
                ref={mainButton}
                onClick={() => setMainMenu((v) => !v)}
                aria-label="Menu"
                aria-expanded={mainMenu}
                aria-haspopup="menu"
                className="day-press flex h-11 w-11 items-center justify-center text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Menu size={20} />
              </button>
              {mainShown.mounted && (
                <>
                  <button
                    aria-label="Close menu"
                    className={`day-backdrop fixed inset-0 z-30 cursor-default ${mainShown.closing ? "closing" : mainEntered ? "" : "is-pre"}`}
                    onClick={mainKeys.close}
                  />
                  <div
                    ref={mainPopover}
                    role="menu"
                    data-popup-open="true"
                    onKeyDown={mainKeys.onKeyDown}
                    className={`day-pop absolute right-0 top-12 z-40 w-44 origin-top-right overflow-hidden border border-line bg-[var(--pop)] ${
                      mainShown.closing ? "closing" : mainEntered ? "" : "is-pre"
                    }`}
                  >
                    {MENU_ITEMS.map(([page, label]) => (
                      <button
                        key={page}
                        role="menuitem"
                        onClick={() => {
                          mainKeys.close();
                          onOpenPage(page);
                        }}
                        className="day-press min-h-11 w-full px-4 text-left text-[13px] text-ink hover:text-accent focus-visible:ring-2 focus-visible:ring-accent"
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </header>

          {/* At lg the profile/menu cluster is fixed; reserve room for it so
              the month/week nav buttons stay tappable. */}
          <div aria-hidden className="hidden lg:block lg:h-14" />

          <FoldCalendar store={modeStore} selected={selected} onSelect={onSelect} handleRef={grabber} />
        </div>
      </div>

      <div className="sheet mt-3 flex-1">
        {/* Drag it (or tap it) to fold the calendar between week and month. */}
        <FoldGrabber store={modeStore} grabberRef={grabber} />
        <div
          className="keyboard-smooth-pad mx-auto w-full max-w-[560px] px-3 pb-[calc(104px+var(--safe-bottom))] pt-5 md:px-6 lg:max-w-[1200px] lg:px-8 lg:pt-3"
          style={
            inline
              ? { paddingBottom: `calc(${keyboard + 104}px + var(--safe-bottom))` }
              : undefined
          }
        >
          <div
            key={day}
            className={
              direction.current === "next"
                ? "day-list-next"
                : direction.current === "prev"
                  ? "day-list-prev"
                  : undefined
            }
          >
            <div className="day-fade-in relative mb-1.5 flex items-center justify-between gap-2 px-1">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <div className="flex min-h-11 items-center gap-2 text-[12.5px] text-muted">
                  {dayTasks.length > 0 && (
                    <DayRing done={dayTasks.length - open} total={dayTasks.length} />
                  )}
                  <span>
                    {dayTasks.length === 0
                      ? "Nothing planned"
                      : open === 0
                        ? "All done. Nice work."
                        : `${open} left of ${dayTasks.length}`}
                  </span>
                </div>
                {canMoveAllToToday && (
                  <button
                    onClick={moveAllToToday}
                    className="day-press animate-fade min-h-11 px-1 text-[13px] text-muted hover:text-ink"
                  >
                    Move all to today
                  </button>
                )}
              </div>
              {hasCategories && (
                <>
                  <button
                    ref={listButton}
                    onClick={() => setListMenu((v) => !v)}
                    aria-expanded={listMenu}
                    aria-label="List menu"
                    title="List menu"
                    className="day-press -mr-2 flex h-11 w-11 items-center justify-center text-faint hover:text-ink"
                  >
                    <SlidersHorizontal size={17} strokeWidth={1.75} />
                  </button>
                  {optionsShown.mounted &&
                    createPortal(
                      <>
                        <button
                          aria-label="Close list menu"
                          className={`day-backdrop fixed inset-0 z-10 cursor-default ${optionsShown.closing ? "closing" : optionsEntered ? "" : "is-pre"}`}
                          onClick={listKeys.close}
                        />
                        <div
                          ref={listPopover}
                          role="menu"
                          data-popup-open="true"
                          onKeyDown={listKeys.onKeyDown}
                          style={{ top: listMenuPos.top, left: listMenuPos.left }}
                          className={`day-pop fixed z-20 w-64 origin-top-right border border-line bg-[var(--pop)] py-1 ${
                            optionsShown.closing ? "closing" : optionsEntered ? "" : "is-pre"
                          }`}
                        >
                          <button
                            role="menuitem"
                            onClick={() => setPrefs((p) => ({ ...p, showCompleted: !p.showCompleted }))}
                            aria-pressed={prefs.showCompleted}
                            className="day-press flex min-h-11 w-full items-center justify-between px-3 text-left text-[13px] hover:text-ink"
                          >
                            Show completed
                            <span className="ml-3 text-[12px] text-faint">{prefs.showCompleted ? "On" : "Off"}</span>
                          </button>
                          {day === today && (
                            <button
                              role="menuitem"
                              onClick={() => {
                                const n = actions.moveUnfinishedToTomorrow(day);
                                listKeys.close();
                                notify(
                                  n ? `Moved ${n} task${n === 1 ? "" : "s"} to tomorrow` : "No unfinished tasks to move",
                                  n ? "success" : "info",
                                );
                              }}
                              className="day-press min-h-11 w-full px-3 text-left text-[13px] hover:text-ink"
                            >
                              Move unfinished to tomorrow
                            </button>
                          )}
                          <button
                            role="menuitem"
                            onClick={() => {
                              listKeys.close();
                              onManageCategories();
                            }}
                            className="day-press min-h-11 w-full border-t border-line px-3 text-left text-[13px] hover:text-ink"
                          >
                            Reorder categories
                          </button>
                        </div>
                      </>,
                      document.body,
                    )}
                </>
              )}
            </div>

            {!hasCategories && (
              <div className="day-fade-in">
                <h2 className="text-[16px] font-semibold">Start with a few categories</h2>
                <p className="mt-1 max-w-[19rem] text-[13px] leading-relaxed text-muted">
                  Categories group your tasks each day. Pick some to begin, change them any time.
                </p>
                <div className="mt-3 flex flex-col items-start">
                  {SUGGESTIONS.map((name, i) => (
                    <button
                      key={name}
                      onClick={() => actions.addCategory(name, CATEGORY_COLORS[[8, 4, 0, 6][i]])}
                      className="day-press flex min-h-11 items-center gap-1 text-[13px] text-muted hover:text-ink"
                    >
                      <span aria-hidden>+</span> {name}
                    </button>
                  ))}
                </div>
                <button
                  onClick={onManageCategories}
                  className="day-press mt-1 min-h-11 px-1 text-[13px] text-muted underline underline-offset-4 hover:text-ink"
                >
                  Or create your own
                </button>
              </div>
            )}

            <DaySectionList
              visible={visible}
              selected={day}
              inline={inline}
              controllerRef={inlineController}
              onAdd={onAdd}
              onCloseInline={closeInline}
              goalFocus={goalFocus}
              onFocusGoal={onFocusGoal}
              onOpenTask={openTaskPage}
              onEditHabit={onEditHabit}
            />
          </div>

          <DeadlinesCardM date={day} />

          {showWeekSummary && (
            <div className="mt-3">
              <WeekSummaryCardM start={startOfWeek(day)} />
            </div>
          )}

          <div className="mt-3">
            <CalorieBarM date={day} />
          </div>

          <NotesForYou />
        </div>
      </div>

      {editorShown.mounted && shownEditor && (
        <HabitEditor
          key={editorKey.current}
          habit={shownEditor}
          date={day < today ? today : day}
          closing={editorShown.closing}
          onClose={() => setEditor(null)}
        />
      )}
    </div>
  );
}
