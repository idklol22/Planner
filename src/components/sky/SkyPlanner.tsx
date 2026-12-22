import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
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
import { NotesForYou } from "../NotesForYou";
import { SkyCalendar } from "./SkyCalendar";
import { SkyDock } from "./SkyDock";
import {
  CalendarIcon,
  DotsIcon,
  MoreIcon,
  NextWeekIcon,
  PixelIcon,
  PlusIcon,
  PrevWeekIcon,
  SkyCheck,
  SkyLayer,
  SkyRound,
  styleIcon,
  subjectIcon,
} from "./SkyPrimitives";

const LONG_PRESS_MS = 450;

function SkyPlannerHeader({
  selected,
  today,
  onSelect,
  onStyle,
  onMore,
}: {
  selected: ISODate;
  today: ISODate;
  onSelect: (date: ISODate) => void;
  onStyle: () => void;
  onMore: () => void;
}) {
  const { style } = useThemeState();
  const date = fromISODate(selected);
  const weekday = date.toLocaleDateString(undefined, { weekday: "long" });
  const month = date.toLocaleDateString(undefined, { month: "long" }).toUpperCase();
  const away = selected !== today;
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
  return (
    <header className="sky-planner-header">
      <div className="sky-date-block">
        <div className="sky-date-row">
          <span className="sky-dots sky-day-number">{date.getDate()}</span>
          <span className="sky-date-labels">
            <span className="sky-weekday">{weekday}</span>
            <span className="sky-type sky-muted">{month}</span>
          </span>
        </div>
      </div>
      <div className="sky-header-actions">
        {away ? (
          <SkyRound label="Today" onClick={() => onSelect(today)} className="is-today">
            <span className="sky-type">Today</span>
          </SkyRound>
        ) : null}
        <SkyRound label="Previous week" onClick={() => onSelect(addDays(selected, -7))}>
          <PrevWeekIcon />
        </SkyRound>
        <SkyRound label="Next week" onClick={() => onSelect(addDays(selected, 7))}>
          <NextWeekIcon />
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
          <PixelIcon path={styleIcon(style)} />
        </SkyRound>
        <SkyRound label="More" onClick={onMore}>
          <MoreIcon />
        </SkyRound>
      </div>
    </header>
  );
}

function SkyInlineAdd({
  date,
  categoryId,
  onDone,
}: {
  date: ISODate;
  categoryId: string | null;
  onDone: () => void;
}) {
  const { actions } = useStore();
  const [text, setText] = useState("");
  const latest = useRef(text);
  latest.current = text;
  const commit = useCallback(
    (keep: boolean) => {
      const value = latest.current.trim();
      latest.current = "";
      if (value) actions.addTask(date, value, categoryId);
      setText("");
      if (!keep) onDone();
    },
    [actions, date, categoryId, onDone],
  );
  useEffect(() => () => {
    const value = latest.current.trim();
    if (value) actions.addTask(date, value, categoryId);
  }, [actions, date, categoryId]);
  return (
    <div className="sky-row sky-inline-add">
      <span className="sky-check is-ghost" aria-hidden="true" />
      <input
        autoFocus
        className="sky-field"
        placeholder="New task"
        aria-label="New task"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit(true);
          } else if (e.key === "Escape") {
            e.preventDefault();
            setText("");
            onDone();
          }
        }}
        onBlur={() => commit(false)}
      />
      <button type="button" className="sky-ic" aria-label="Add task" onMouseDown={(e) => e.preventDefault()} onClick={() => commit(true)}>
        <PlusIcon />
      </button>
    </div>
  );
}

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
  const [dx, setDx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);
  const moved = useRef(false);
  const held = useRef(false);
  const timer = useRef<number | undefined>(undefined);

  const progress = subtaskProgress(data.tasks ?? [], task.id);

  function commitAction(dir: "left" | "right") {
    const snapshot = actions.snapshotTaskChange();
    if (dir === "left") {
      actions.deleteTask(task.id);
      toast("Task deleted", "success", { label: "Undo", run: () => actions.undoTaskChange(snapshot ?? undefined) });
    } else {
      actions.archiveTask(task.id);
      toast("Task archived", "success", { label: "Undo", run: () => actions.undoTaskChange(snapshot ?? undefined) });
    }
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const target = e.target as Element | null;
    if (target?.closest("button.sky-check, button[data-no-swipe], input, select")) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    moved.current = false;
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const s = start.current;
    if (!s) return;
    const deltaX = e.clientX - s.x;
    const deltaY = e.clientY - s.y;
    if (!moved.current && Math.abs(deltaX) > 10 && Math.abs(deltaX) > Math.abs(deltaY)) {
      moved.current = true;
      setDragging(true);
      // Capture only once a horizontal swipe is under way, so plain taps still reach the title/button.
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
    if (moved.current) setDx(deltaX);
  }

  function onPointerUp() {
    start.current = null;
    setDragging(false);
    if (Math.abs(dx) >= 96) commitAction(dx < 0 ? "left" : "right");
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
      data-dragging={dragging}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        start.current = null;
        setDragging(false);
        setDx(0);
      }}
      style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: dragging ? "none" : undefined }}
    >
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
        {task.title}
      </button>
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
          <span className="sky-subject-icon" style={{ color: tone }}>
            <PixelIcon path={icon} size={17} />
          </span>
          <span className="sky-subject-name">{category.name}</span>
        </button>
        <span className="sky-pips" aria-hidden="true">
          {tasks.map((t) => (
            <span key={t.id} style={{ background: t.done ? tone : "var(--ui-line)" }} />
          ))}
        </span>
        <span className="sky-type sky-muted sky-left">{openCount ? `${openCount} left` : ""}</span>
        <button type="button" className="sky-ic" aria-label={`Add task to ${category.name}`} onClick={onToggleAdd}>
          <PlusIcon />
        </button>
      </div>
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
      {open ? <SkyInlineAdd date={date} categoryId={category.id} onDone={onToggleAdd} /> : null}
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
  const entries = entriesForDay(data.calories, date);
  const kcal = dayKcal(data.calories, date);
  const protein = dayProtein(data.calories, date);
  const kcalGoal = data.settings.dailyCalorieGoal;
  const proteinGoal = data.settings.dailyProteinGoal ?? 0;
  const line = health.day(date) ? healthLine(health.day(date)) : "";
  const save = () => {
    const value = Number(k);
    const grams = p.trim() ? Number(p) : undefined;
    if ((Number.isFinite(value) && value > 0) || (grams !== undefined && grams > 0)) {
      actions.addCalorie(date, Number.isFinite(value) ? value : 0, grams);
    }
    setK("");
    setP("");
    kcalInput.current?.focus();
  };
  return (
    <section className="sky-panel" aria-label="Calories">
      <div className="sky-panel-head">
        <span className="sky-type" style={{ flex: 1 }}>
          Calories & protein
        </span>
        <span className="sky-type sky-muted">{line}</span>
      </div>
      <div className="sky-calories">
        <button
          type="button"
          className="sky-meter-button"
          onClick={() => {
            setOpen(true);
            requestAnimationFrame(() => kcalInput.current?.focus());
          }}
        >
          <span>
            <strong>{kcal.toLocaleString()}</strong>
            <span className="sky-type sky-muted"> / {kcalGoal.toLocaleString()} kcal</span>
          </span>
          <span className="sky-meter">
            <i style={{ width: `${Math.min(100, kcalGoal ? (kcal / kcalGoal) * 100 : 0)}%`, background: kcal > kcalGoal ? "var(--warning)" : "var(--ui-ink)" }} />
          </span>
        </button>
        <button type="button" className="sky-meter-button" onClick={() => setOpen(true)}>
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
        <div className="sky-row sky-calorie-input">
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
          <button type="button" className="sky-type" onClick={() => setOpen(false)}>
            Cancel
          </button>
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
    <div className="sky-panel sky-new-subject">
      <input
        className="sky-field"
        placeholder="New subject"
        aria-label="New subject"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") add();
          if (e.key === "Escape") setName("");
        }}
      />
      <button type="button" className="sky-ic" aria-label="Add subject" onClick={add}>
        <PlusIcon />
      </button>
    </div>
  );
}

export function SkyPlanner({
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
  const [folded, setFolded] = useState(true);
  const [adding, setAdding] = useState<string | null>(null);
  const lastSignal = useRef(addSignal);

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
    setAdding(sections.find((s) => s.category)?.category?.id ?? "__inbox");
  }, [addSignal, sections]);

  const ghostsForCategory = (id: string | null) => ghosts.filter((h) => (h.categoryId ?? null) === id);

  return (
    <div className="sky-frame sky-planner">
      <SkyPlannerHeader selected={selected} today={today} onSelect={onSelect} onStyle={onOpenStyle} onMore={onOpenMore} />
      <SkyCalendar
        selected={selected}
        today={today}
        tasks={data.tasks}
        categories={data.categories}
        folded={folded}
        onFolded={setFolded}
        onSelect={onSelect}
      />
      <div className="sky-window">
        <SkyLayer />
        <div className="sky-scroll">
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
                open={adding === category.id}
                onToggleAdd={() => setAdding((current) => (current === category.id ? null : category.id))}
              />
            );
          })}
          {(() => {
            const inbox = sections.find((s) => !s.category);
            const inboxGhosts = ghostsForCategory(null);
            if (!inbox && !inboxGhosts.length) return null;
            const tasks = inbox?.tasks ?? [];
            return (
              <section className="sky-panel" aria-label="Inbox">
                <div className="sky-panel-head">
                  <span className="sky-subject-icon" style={{ color: "var(--ui-sub)" }}>
                    <PixelIcon path={subjectIcon(null, 2)} size={17} />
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
                    onClick={() => setAdding((current) => (current === "__inbox" ? null : "__inbox"))}
                  >
                    <PlusIcon />
                  </button>
                </div>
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
                {adding === "__inbox" ? <SkyInlineAdd date={selected} categoryId={null} onDone={() => setAdding(null)} /> : null}
              </section>
            );
          })()}
          <SkyNewSubject nextIndex={cats.length} />
          <SkyCalories date={selected} openSignal={calorieSignal} />
          <SkyDeadlines date={selected} />
          <SkyWeekSummary date={selected} />
          <NotesForYou />
          <div style={{ height: 8 }} />
        </div>
      </div>
      <SkyDock active="planner" onToggle={onOpenNotes} />
    </div>
  );
}
