import { Archive, Trash2, ArrowLeftRight, ChartColumn, Flame, Inbox, CalendarClock, Ellipsis, Palette } from "lucide-react";
import { otherProfile, profileLabel } from "../../shared/model";
import { flushSync } from "react-dom";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { isComposingKey } from "../inlineSave";
import { addDays, fromISODate, startOfWeek, type ISODate } from "../../domain/dates";
import { dayKcal, dayProtein, entriesForDay } from "../../domain/calories";
import { ghostsFor } from "../../domain/habits";
import { CATEGORY_COLORS } from "../../domain/palette";
import type { Category, Habit, Task } from "../../domain/model";
import { activeCategories, sectionsForDay, subtaskProgress } from "../../domain/tasks";
import { weekSummary } from "../../domain/summaries";
import { deadlinesForCategory } from "../../sync/mirror-view";
import { useHealth } from "../../state/health";
import { useStore } from "../../state/store";
import { useSync } from "../../state/sync";
import { useToast } from "../../state/toast";
import { cycleStyle, useThemeState, useCategoryColor } from "../../theme/store";
import { isIllustratedStyle } from "../../theme/styles";
import { ReceivedHeart } from "../shared/TaskHeart";
import { NotesForYou, type ReceivedHearts } from "../NotesForYou";
import { SkyCalendar, useCalendarGesture } from "./SkyCalendar";
import { SkyDock } from "./SkyDock";
import { SkyTaskComposer } from "./SkyTaskComposer";
import { useTaskComposerViewport } from "./useTaskComposerViewport";
import {
  CalendarIcon,
  DotsIcon,
  MoreIcon,
  PixelIcon,
  PlusIcon,
  SkyCheck,
  SkyLayer,
  SkySubjectIcon,
  SkyRound,
  styleIcon,
  subjectIcon,
} from "./SkyPrimitives";

const LONG_PRESS_MS = 450;
const SWIPE_COMMIT_PX = 96;
function canCommitSwipe(dx: number, dy: number) {
  return Math.abs(dx) >= SWIPE_COMMIT_PX && Math.abs(dx) > 1.4 * Math.abs(dy);
}

function SkyPlannerHeader({
  onSwitchProfile,
  selected,
  onStyle,
  onMore,
}: {
  onSwitchProfile: () => void;
  selected: ISODate;
  onStyle: () => void;
  onMore: () => void;
}) {
  const { style } = useThemeState();
  const illustrated = isIllustratedStyle(style);
  const target = profileLabel(otherProfile(useSync().currentProfile()));
  const date = fromISODate(selected);
  const weekday = date.toLocaleDateString(undefined, { weekday: "long" });
  const sameYear = date.getFullYear() === new Date().getFullYear();
  const month = date.toLocaleDateString(undefined, sameYear ? { month: "long" } : { month: "short", year: "numeric" }).toUpperCase();
  const held = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const styleDown = () => {
    held.current = false;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      held.current = true;
      onStyle();
    }, LONG_PRESS_MS);
  };
  const styleUp = () => window.clearTimeout(timer.current);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <header className="sky-planner-header">
      <div className="sky-date-block">
        <div className="sky-date-row">
          {!illustrated && <span className="sky-dots sky-day-number">{date.getDate()}</span>}
          <span className="sky-date-labels">
            <span className="sky-weekday">{weekday}</span>
            <span className="sky-type sky-muted">
              {illustrated ? date.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }) : month}
            </span>
          </span>
        </div>
      </div>
      <div className="sky-header-actions">
        <SkyRound className="sky-switch-day" label={`View ${target}'s day`} onClick={onSwitchProfile}>
          <ArrowLeftRight size={14} aria-hidden="true" />{target}
        </SkyRound>
        <SkyRound
          label={`Style: ${style}. Tap for the next one, hold to see all`}
          onClick={() => {
            if (held.current) {
              held.current = false;
              return;
            }
            cycleStyle();
          }}
          onPointerDown={styleDown}
          onPointerUp={styleUp}
          onPointerLeave={styleUp}
          onPointerCancel={styleUp}
        >
          {/* Only replace the artwork. Focus and the long-press target stay on the same button. */}
          <span key={style} className="sky-style-mark" aria-hidden="true">
            {illustrated ? <Palette size={22} strokeWidth={1.75} /> : <PixelIcon path={styleIcon(style)} />}
          </span>
        </SkyRound>
        <SkyRound label="More" onClick={onMore}>
          {illustrated ? <Ellipsis size={24} aria-hidden="true" /> : <MoreIcon />}
        </SkyRound>
      </div>
    </header>
  );
}

const HeartsContext = createContext<ReceivedHearts>(new Map());

function SkyTaskRow({
  task,
  onOpen,
  onMove,
}: {
  task: Task;
  onOpen: () => void;
  onMove: () => void;
}) {
  const { data, actions } = useStore();
  const toast = useToast();
  const heart = useContext(HeartsContext).get(task.id);
  const [dx, setDx] = useState(0);
  const [ready, setReady] = useState(false);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const moved = useRef(false);
  const held = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);
  const progress = subtaskProgress(data.tasks ?? [], task.id);

  function commitAction(dir: "left" | "right") {
    const remove = dir === "left";
    const undo = actions.runTaskChange(() => remove ? actions.deleteTask(task.id) : actions.archiveTask(task.id));
    if (undo) toast(remove ? "Task deleted" : "Task archived", "success", { label: "Undo", run: undo });
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest("button.sky-check, button[data-no-swipe], input, select")) return;
    held.current = false;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    moved.current = false;
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId || held.current) return;
    const deltaX = e.clientX - s.x;
    const deltaY = e.clientY - s.y;
    if (Math.max(Math.abs(deltaX), Math.abs(deltaY)) > 8) window.clearTimeout(timer.current);
    if (!moved.current && Math.abs(deltaX) > 10 && Math.abs(deltaX) > Math.abs(deltaY)) {
      moved.current = true;
      // Capture only once a horizontal swipe is under way, so plain taps still reach the title/button.
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
    if (moved.current) {
      setDx(deltaX);
      setReady(canCommitSwipe(deltaX, deltaY));
    }
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    window.clearTimeout(timer.current);
    start.current = null;
    setReady(false);
    const distance = e.clientX - s.x;
    if (moved.current && !held.current && canCommitSwipe(distance, e.clientY - s.y)) {
      commitAction(distance < 0 ? "left" : "right");
    }
    setDx(0);
  }

  const down = () => {
    held.current = false;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      held.current = true;
      onMove();
    }, LONG_PRESS_MS);
  };
  const up = () => window.clearTimeout(timer.current);

  return (
    <div
      className="sky-row sky-task-row"
      data-dragging={dx !== 0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        window.clearTimeout(timer.current);
        start.current = null;
        setReady(false);
        setDx(0);
      }}
      style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dx ? "none" : undefined }}
    >
      {dx !== 0 && (
        <span className="sky-swipe-hint" data-ready={ready} data-delete={dx < 0} aria-hidden="true"
          style={{ width: Math.abs(dx), [dx < 0 ? "left" : "right"]: "100%" }}>
          {dx < 0 ? <Trash2 size={18} /> : <Archive size={18} />}
          {Math.abs(dx) > 56 && (dx < 0 ? "Delete" : "Archive")}
        </span>
      )}
      <SkyCheck
        done={task.done}
        onToggle={() => actions.toggleTask(task.id)}
        label={`Mark ${task.title} ${task.done ? "not done" : "done"}`}
      />
      <button
        type="button"
        className="sky-title sky-task-title"
        data-done={task.done}
        onClick={() => {
          if (held.current) {
            held.current = false;
            return;
          }
          if (moved.current) {
            moved.current = false;
            return;
          }
          onOpen();
        }}
        onPointerDown={down}
        onPointerUp={up}
        onPointerLeave={up}
        onPointerCancel={up}
      >
        <span>{task.title}</span>
      </button>
      {task.done && heart && (task.completedAt ?? null) === (heart.completedAt ?? null) && (
        <ReceivedHeart author={heart.author} />
      )}
      {progress.total > 0 ? (
        <span className="sky-type sky-muted sky-task-meta">
          {progress.done}/{progress.total}
        </span>
      ) : null}
      {task.time ? <span className="sky-type sky-muted sky-task-meta">{task.time}</span> : null}
      {task.deadline ? <span className="sky-task-due" title="Deadline" aria-label="Deadline" /> : null}
      <button type="button" className="sky-ic sky-soft" aria-label={`Move ${task.title}`} data-no-swipe onClick={onMove}>
        <CalendarIcon />
      </button>
    </div>
  );
}

function SkyGhostRow({ habit, onAccept, onEdit }: { habit: Habit; onAccept: () => void; onEdit: () => void }) {
  return (
    <div className="sky-row sky-ghost-row">
      <SkyCheck done={false} onToggle={onAccept} label={`Add ${habit.title} as a task`} ghost />
      <button type="button" className="sky-title sky-task-title sky-ghost-title" onClick={onAccept}>
        {habit.title}
      </button>
      <span className="sky-type sky-muted">habit</span>
      <button type="button" className="sky-ic sky-soft" aria-label={`Edit habit ${habit.title}`} onClick={onEdit}>
        <DotsIcon />
      </button>
    </div>
  );
}

function SubjectPanel({
  category,
  tasks,
  ghosts,
  index,
  date,
  onOpenSubject,
  onOpenTask,
  onMove,
  onEditHabit,
  open,
  onToggleAdd,
  onCloseAdd,
}: {
  category: Category;
  tasks: Task[];
  ghosts: Habit[];
  index: number;
  date: ISODate;
  onOpenSubject: () => void;
  onOpenTask: (id: string) => void;
  onMove: (id: string) => void;
  onEditHabit: (habit: Habit) => void;
  open: boolean;
  onToggleAdd: () => void;
  onCloseAdd: () => void;
}) {
  const { actions } = useStore();
  const colorOf = useCategoryColor();
  const tone = colorOf(category.color);
  const icon = subjectIcon(category, index);
  const openCount = tasks.filter((t) => !t.done).length;
  return (
    <section className="sky-panel sky-subject-panel" aria-label={category.name}>
      <div className="sky-panel-head">
        <button type="button" className="sky-subject-open" onClick={onOpenSubject}>
          <SkySubjectIcon path={icon} color={tone} />
          <span className="sky-subject-name">{category.name}</span>
        </button>
        <span className="sky-type sky-muted sky-left">{openCount ? `${openCount} left` : ""}</span>
        <button type="button" className="sky-ic" aria-label={`Add task to ${category.name}`} aria-expanded={open} onClick={onToggleAdd}>
          <PlusIcon />
        </button>
      </div>
      {open && (
        <SkyTaskComposer className="sky-inline-add"
          onAdd={(text) => actions.addTask(date, text, category.id)} onDismiss={onCloseAdd} />
      )}
      {tasks.map((task) => (
        <SkyTaskRow
          key={task.id}
          task={task}
          onOpen={() => onOpenTask(task.id)}
          onMove={() => onMove(task.id)}
        />
      ))}
      {ghosts.map((habit) => (
        <SkyGhostRow
          key={habit.id}
          habit={habit}
          onAccept={() => actions.acceptGhost(habit.id, date)}
          onEdit={() => onEditHabit(habit)}
        />
      ))}
    </section>
  );
}

function SkyCalories({ date, openSignal }: { date: ISODate; openSignal: number }) {
  const { data, actions } = useStore();
  const health = useHealth();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (openSignal) setOpen(true);
  }, [openSignal]);
  const [k, setK] = useState("");
  const [p, setP] = useState("");
  const kcalInput = useRef<HTMLInputElement>(null);
  const proteinInput = useRef<HTMLInputElement>(null);
  const openInput = (protein: boolean) => {
    flushSync(() => setOpen(true));
    (protein ? proteinInput : kcalInput).current?.focus();
  };
  const value = Number(k.trim());
  const grams = Number(p.trim().replace(",", "."));
  const valid = Number.isFinite(value) && Number.isFinite(grams) && value >= 0 && grams >= 0 && (value > 0 || grams > 0);
  const entries = entriesForDay(data.calories, date);
  const kcal = dayKcal(data.calories, date);
  const protein = dayProtein(data.calories, date);
  const kcalGoal = data.settings.dailyCalorieGoal;
  const proteinGoal = data.settings.dailyProteinGoal ?? 0;
  const line = health.day(date) ? healthLine(health.day(date)) : "";
  const save = () => {
    if (!valid) return;
    actions.addCalorie(date, value, p.trim() ? grams : undefined);
    setK("");
    setP("");
    kcalInput.current?.focus();
  };
  return (
    <section className="sky-panel" aria-label="Calories">
      <div className="sky-panel-head">
        <Flame className="sky-section-symbol" size={19} aria-hidden="true" />
        <span className="sky-type" style={{ flex: 1 }}>
          Calories & protein
        </span>
        <span className="sky-type sky-muted">{line}</span>
      </div>
      <div className="sky-calories">
        <button
          type="button"
          className="sky-meter-button"
          onClick={() => openInput(false)}
        >
          <span>
            <strong>{kcal.toLocaleString()}</strong>
            <span className="sky-type sky-muted"> / {kcalGoal.toLocaleString()} kcal</span>
          </span>
          <span className="sky-meter">
            <i style={{ width: `${Math.min(100, kcalGoal ? (kcal / kcalGoal) * 100 : 0)}%`, background: kcal > kcalGoal ? "var(--warning)" : "var(--ui-ink)" }} />
          </span>
        </button>
        <button type="button" className="sky-meter-button" onClick={() => openInput(true)}>
          <span>
            <strong>{Math.round(protein)}</strong>
            <span className="sky-type sky-muted"> / {proteinGoal || "—"} g protein</span>
          </span>
          <span className="sky-meter">
            <i style={{ width: `${Math.min(100, proteinGoal ? (protein / proteinGoal) * 100 : 0)}%`, background: "var(--ui-ink)" }} />
          </span>
        </button>
      </div>
      {open ? (
        <div className="sky-row sky-calorie-input" data-sky-entry="">
          <input
            ref={kcalInput}
            className="sky-field"
            inputMode="numeric"
            placeholder="kcal"
            aria-label="Calories"
            value={k}
            onChange={(e) => setK(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              if (e.key === "Escape") setOpen(false);
            }}
          />
          <input
            className="sky-field"
            ref={proteinInput}
            inputMode="decimal"
            placeholder="protein g"
            aria-label="Protein grams"
            value={p}
            onChange={(e) => setP(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              if (e.key === "Escape") setOpen(false);
            }}
          />
          <button type="button" className="sky-type" onClick={() => { setK(""); setP(""); setOpen(false); }}>
            Cancel
          </button>
          <button type="button" className="sky-task-composer-action" data-primary="" disabled={!valid} onClick={save}
            aria-label="Add nutrition entry" onMouseDown={(e) => e.preventDefault()}>Add</button>
        </div>
      ) : null}
      {open && entries.length ? (
        <div>
          {entries.map((e) => (
            <div key={e.id} className="sky-row sky-calorie-entry">
              <span className="sky-type sky-muted" style={{ flex: 1 }}>
                {new Date(e.createdAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
              </span>
              <span>{e.kcal} kcal</span>
              {e.protein ? <span className="sky-type sky-muted">{e.protein} g</span> : null}
              <button type="button" className="sky-type sky-danger" onClick={() => actions.deleteCalorie(e.id)}>
                Remove
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function healthLine(day: ReturnType<ReturnType<typeof useHealth>["day"]>): string {
  if (!day) return "";
  const parts: string[] = [];
  if (day.activeKcal) parts.push(`${Math.round(day.activeKcal)} active`);
  if (day.steps) parts.push(`${Math.round(day.steps).toLocaleString()} steps`);
  return parts.join(" · ");
}

function SkyDeadlines({ date }: { date: ISODate }) {
  const sync = useSync();
  const { data } = useStore();
  if (!sync.configured) return null;
  const limit = addDays(date, 14);
  const rows = activeCategories(data.categories).flatMap((c) =>
    deadlinesForCategory(sync.mirror, c.linkedSubjectId, c.linkedTopicId)
      .filter((d) => !d.done && d.due >= date && d.due <= limit)
      .map((d) => ({ ...d, subject: c.name })),
  );
  if (!rows.length) return null;
  return (
    <section className="sky-panel" aria-label="Deadlines">
      <div className="sky-panel-head">
        <CalendarClock className="sky-section-symbol" size={19} aria-hidden="true" />
        <span className="sky-type" style={{ flex: 1 }}>
          Deadlines · next 14 days
        </span>
      </div>
      {rows.slice(0, 8).map((d) => (
        <div key={d.id} className="sky-row sky-deadline-row">
          <span className="sky-title">{d.title}</span>
          <span className="sky-type sky-muted">
            {d.subject} · {d.due.slice(5)}
          </span>
        </div>
      ))}
    </section>
  );
}

function SkyWeekSummary({ date }: { date: ISODate }) {
  const { data } = useStore();
  if (fromISODate(date).getDay() !== 0) return null;
  const summary = weekSummary(startOfWeek(date), data.tasks, data.categories, data.calories, data.settings.dailyCalorieGoal);
  return (
    <section className="sky-panel" aria-label="Week summary">
      <div className="sky-panel-head">
        <ChartColumn className="sky-section-symbol" size={19} aria-hidden="true" />
        <span className="sky-type" style={{ flex: 1 }}>
          Week summary
        </span>
        <span className="sky-type sky-muted">{summary.start}</span>
      </div>
      <div className="sky-stats">
        <div>
          <span className="sky-type sky-muted">Tasks done</span>
          <strong className="sky-dots">{summary.done}/{summary.total}</strong>
        </div>
        <div>
          <span className="sky-type sky-muted">Avg kcal</span>
          <strong className="sky-dots">{summary.kcalAverage}</strong>
        </div>
        <div>
          <span className="sky-type sky-muted">On goal</span>
          <strong className="sky-dots">{summary.daysOnGoal}/{summary.daysLogged}</strong>
        </div>
      </div>
      <div className="sky-row sky-summary-categories">
        {summary.perCategory.map((c) => (
          <span key={c.category?.id ?? "none"} className="sky-type sky-muted">
            {c.category?.name ?? "Inbox"} {c.done}/{c.total}
          </span>
        ))}
      </div>
    </section>
  );
}

function SkyNewSubject({ nextIndex }: { nextIndex: number }) {
  const { actions } = useStore();
  const [name, setName] = useState("");
  const add = () => {
    const value = name.trim();
    if (!value) return;
    actions.addCategory(value, CATEGORY_COLORS[nextIndex % CATEGORY_COLORS.length]);
    setName("");
  };
  return (
    <div className="sky-panel sky-new-subject" data-sky-entry="">
      <input
        className="sky-field"
        placeholder="New subject"
        aria-label="New subject"
        enterKeyHint="done"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (isComposingKey(e)) return;
          if (e.key === "Enter") add();
          if (e.key === "Escape") setName("");
        }}
      />
      <button type="button" className="sky-ic" aria-label="Add subject" disabled={!name.trim()} onMouseDown={(e) => e.preventDefault()} onClick={add}>
        <PlusIcon />
      </button>
    </div>
  );
}

export function SkyPlanner({
  onSwitchProfile,
  selected,
  today,
  onSelect,
  onOpenSubject,
  onOpenTask,
  onOpenMove,
  onOpenMore,
  onOpenStyle,
  onOpenNotes,
  onEditHabit,
  showCompleted,
  addSignal,
  calorieSignal,
}: {
  selected: ISODate;
  onSwitchProfile: () => void;
  today: ISODate;
  onSelect: (date: ISODate) => void;
  onOpenSubject: (id: string) => void;
  onOpenTask: (id: string) => void;
  onOpenMove: (id: string) => void;
  onOpenMore: () => void;
  onOpenStyle: () => void;
  onOpenNotes: () => void;
  onEditHabit: (habit: Habit) => void;
  showCompleted: boolean;
  addSignal: number;
  calorieSignal: number;
}) {
  const { data, actions } = useStore();
  const { style } = useThemeState();
  const [folded, setFolded] = useState(true);
  const gesture = useCalendarGesture({ selected, folded, onSelect, onFolded: setFolded });
  const [adding, setAdding] = useState<{ key: string; date: ISODate } | null>(null);
  const openAddKey = adding?.date === selected ? adding.key : null;
  const composerViewport = useTaskComposerViewport(selected);
  const lastSignal = useRef(addSignal);
  const [hearts, setHearts] = useState<ReceivedHearts>(() => new Map());

  const sections = useMemo(
    () => sectionsForDay(data.tasks, data.categories, selected, { showCompleted, hideEmpty: false }),
    [data.tasks, data.categories, selected, showCompleted],
  );
  const ghosts = useMemo(() => ghostsFor(selected, data.habits, data.tasks), [selected, data.habits, data.tasks]);
  const cats = activeCategories(data.categories);

  useEffect(() => {
    setAdding(null);
  }, [selected]);

  useEffect(() => {
    if (addSignal === lastSignal.current) return;
    lastSignal.current = addSignal;
    setAdding({ key: sections.find((s) => s.category)?.category?.id ?? "__inbox", date: selected });
  }, [addSignal, sections, selected]);

  const toggleAdd = (key: string) => {
    // WKWebView needs the focus call to occur during the original tap.
    flushSync(() => setAdding(openAddKey === key ? null : { key, date: selected }));
  };
  const closeAdd = (key: string) => {
    setAdding((current) => current?.key === key && current.date === selected ? null : current);
  };

  const ghostsForCategory = (id: string | null) => ghosts.filter((h) => (h.categoryId ?? null) === id);

  return (
    <div className="sky-frame sky-planner" data-illustrated={isIllustratedStyle(style)} data-task-keyboard={composerViewport.open} style={composerViewport.style}>
      <div className="sky-swipe-zone" {...gesture.handlers}>
        <SkyPlannerHeader onSwitchProfile={onSwitchProfile} selected={selected} onStyle={onOpenStyle} onMore={onOpenMore} />
        <SkyCalendar
          selected={selected}
          today={today}
          tasks={data.tasks}
          folded={folded}
          onFolded={setFolded}
          onSelect={onSelect}
          gesture={gesture}
        />
      </div>
      <div className="sky-window">
        <SkyLayer />
        <div className="sky-scroll" ref={composerViewport.setScroller}>
          <HeartsContext.Provider value={hearts}>
          {sections.map((section, index) => {
            const category = section.category;
            if (!category) return null;
            return (
              <SubjectPanel
                key={category.id}
                category={category}
                tasks={section.tasks}
                ghosts={ghostsForCategory(category.id)}
                index={index}
                date={selected}
                onOpenSubject={() => onOpenSubject(category.id)}
                onOpenTask={onOpenTask}
                onMove={onOpenMove}
                onEditHabit={onEditHabit}
                open={openAddKey === category.id}
                onToggleAdd={() => toggleAdd(category.id)}
                onCloseAdd={() => closeAdd(category.id)}
              />
            );
          })}
          {(() => {
            const inbox = sections.find((s) => !s.category);
            const inboxGhosts = ghostsForCategory(null);
            const tasks = inbox?.tasks ?? [];
            return (
              <section className="sky-panel sky-subject-panel" aria-label="Inbox">
                <div className="sky-panel-head">
                  <span className="sky-subject-icon sky-inbox-icon">
                    <Inbox size={18} aria-hidden="true" />
                  </span>
                  <span className="sky-subject-name" style={{ flex: 1 }}>
                    Inbox
                  </span>
                  <span className="sky-type sky-muted sky-left">
                    {tasks.filter((t) => !t.done).length ? `${tasks.filter((t) => !t.done).length} left` : ""}
                  </span>
                  <button
                    type="button"
                    className="sky-ic"
                    aria-label="Add task to Inbox"
                    aria-expanded={openAddKey === "__inbox"}
                    onClick={() => toggleAdd("__inbox")}
                  >
                    <PlusIcon />
                  </button>
                </div>
                {openAddKey === "__inbox" && (
                  <SkyTaskComposer className="sky-inline-add"
                    onAdd={(text) => actions.addTask(selected, text)} onDismiss={() => closeAdd("__inbox")} />
                )}
                {tasks.map((task) => (
                  <SkyTaskRow
                    key={task.id}
                    task={task}
                    onOpen={() => onOpenTask(task.id)}
                    onMove={() => onOpenMove(task.id)}
                  />
                ))}
                {inboxGhosts.map((habit) => (
                  <SkyGhostRow
                    key={habit.id}
                    habit={habit}
                    onAccept={() => actions.acceptGhost(habit.id, selected)}
                    onEdit={() => onEditHabit(habit)}
                  />
                ))}
              </section>
            );
          })()}
          </HeartsContext.Provider>
          <SkyNewSubject nextIndex={cats.length} />
          <SkyCalories key={selected} date={selected} openSignal={calorieSignal} />
          <SkyDeadlines date={selected} />
          <SkyWeekSummary date={selected} />
          <NotesForYou onHearts={setHearts} />
          <div style={{ height: 8 }} />
        </div>
      </div>
      <SkyDock active="planner" onToggle={onOpenNotes}
        onToday={() => { onSelect(today); setFolded(true); composerViewport.scrollToTop(); }}
        onAdd={() => { setFolded(true); toggleAdd("__inbox"); }}
      />
    </div>
  );
}
