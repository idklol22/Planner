import { useEffect, useRef, useState } from "react";
import { formatDayTitle, todayISO, type ISODate } from "../../domain/dates";
import { CATEGORY_COLORS } from "../../domain/palette";
import type { CategoryGoal, GoalGroup, Task } from "../../domain/model";
import {
  achievedGoals,
  achievedGoalsInGroup,
  goalGroupProgress,
  groupsForCategory,
  isGoalGroupExpanded,
  openGoals,
  openGoalsInGroup,
  otherDayTasksHint,
  reorderedIds,
  standaloneGoalProgress,
  tasksInGroup,
  tasksInGroupOnOtherDays,
} from "../../domain/goals";
import { activeCategories } from "../../domain/tasks";
import { mirrorSubjects } from "../../sync/mirror-view";
import { useStore } from "../../state/store";
import { useSync } from "../../state/sync";
import { useToast } from "../../state/toast";
import { useCategoryColor } from "../../theme/store";
import {
  BackIcon,
  CalendarIcon,
  CheckIcon,
  CloseIcon,
  DotsIcon,
  PixelIcon,
  PlusIcon,
  SkyCheck,
  SkyRound,
  SkySheet,
  SkyLayer,
  subjectIcon,
} from "./SkyPrimitives";

const LONG_PRESS_MS = 500;

type GroupSheetState = string | null;

function useLongPress(onLongPress: () => void) {
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  return {
    held,
    onPointerDown: () => {
      held.current = false;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        held.current = true;
        onLongPress();
      }, LONG_PRESS_MS);
    },
    onPointerUp: () => window.clearTimeout(timer.current),
    onPointerLeave: () => window.clearTimeout(timer.current),
    onPointerCancel: () => window.clearTimeout(timer.current),
  };
}

function GoalRow({
  goal,
  onToggle,
  onRename,
  onRemove,
  onOptions,
}: {
  goal: CategoryGoal;
  onToggle: () => void;
  onRename: (title: string) => void;
  onRemove: () => void;
  onOptions: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(goal.title);
  useEffect(() => setText(goal.title), [goal.title]);
  const press = useLongPress(onOptions);
  const save = () => {
    const value = text.trim();
    if (value && value !== goal.title) onRename(value);
    else setText(goal.title);
    setEditing(false);
  };
  return (
    <div className="sky-row sky-goal-row">
      <SkyCheck done={!!goal.achievedAt} onToggle={onToggle} label={`Toggle goal ${goal.title}`} />
      {editing ? (
        <input
          autoFocus
          className="sky-field"
          aria-label="Goal title"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === "Enter") save();
            if (e.key === "Escape") {
              setText(goal.title);
              setEditing(false);
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="sky-title sky-goal-title"
          data-done={!!goal.achievedAt}
          onClick={() => {
            if (press.held.current) {
              press.held.current = false;
              return;
            }
            setEditing(true);
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            onOptions();
          }}
          onPointerDown={press.onPointerDown}
          onPointerUp={press.onPointerUp}
          onPointerLeave={press.onPointerLeave}
          onPointerCancel={press.onPointerCancel}
        >
          {goal.title}
        </button>
      )}
      <button type="button" className="sky-ic sky-soft" aria-label={`Remove goal ${goal.title}`} onClick={onRemove}>
        <CloseIcon size={16} />
      </button>
    </div>
  );
}

function GoalGroupHead({
  group,
  done,
  total,
  expanded,
  onToggle,
  onOptions,
}: {
  group: GoalGroup;
  done: number;
  total: number;
  expanded: boolean;
  onToggle: () => void;
  onOptions: () => void;
}) {
  const press = useLongPress(onOptions);
  return (
    <button
      type="button"
      className="sky-type sky-group-head"
      aria-expanded={expanded}
      onClick={() => {
        if (press.held.current) {
          press.held.current = false;
          return;
        }
        onToggle();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onOptions();
      }}
      onPointerDown={press.onPointerDown}
      onPointerUp={press.onPointerUp}
      onPointerLeave={press.onPointerLeave}
      onPointerCancel={press.onPointerCancel}
    >
      <span style={{ flex: 1, textAlign: "left" }}>{group.title}</span>
      <span className="sky-muted">{done}/{total}</span>
    </button>
  );
}

function GoalAdd({
  onAddGoal,
  onAddTask,
  placeholder,
  allowTask,
}: {
  onAddGoal: (text: string) => void;
  onAddTask?: (text: string) => void;
  placeholder: string;
  allowTask?: boolean;
}) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"goal" | "task">("goal");
  const add = () => {
    const value = text.trim();
    if (!value) return;
    if (kind === "task" && onAddTask) onAddTask(value);
    else onAddGoal(value);
    setText("");
  };
  return (
    <div className="sky-row sky-goal-add">
      <input
        className="sky-field"
        placeholder={placeholder}
        aria-label={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") add();
          if (e.key === "Escape") setText("");
        }}
      />
      {allowTask ? (
        <div className="sky-kind-toggle" role="group" aria-label="Add as">
          <button type="button" className="sky-type" data-on={kind === "goal"} onClick={() => setKind("goal")}>
            Goal
          </button>
          <button type="button" className="sky-type" data-on={kind === "task"} onClick={() => setKind("task")}>
            Task
          </button>
        </div>
      ) : null}
      <button type="button" className="sky-ic" aria-label={`${placeholder}: add`} onClick={add}>
        <PlusIcon />
      </button>
    </div>
  );
}

function SubjectTaskRow({
  task,
  onOpen,
  onMove,
  onOut,
}: {
  task: Task;
  onOpen: () => void;
  onMove: () => void;
  onOut?: () => void;
}) {
  const { actions } = useStore();
  return (
    <div className="sky-row sky-subject-task">
      <SkyCheck done={task.done} onToggle={() => actions.toggleTask(task.id)} label={`Mark ${task.title} ${task.done ? "not done" : "done"}`} />
      <button type="button" className="sky-title sky-task-title" data-done={task.done} onClick={onOpen}>
        {task.title}
      </button>
      {onOut ? (
        <button type="button" className="sky-type sky-soft" aria-label={`Remove ${task.title} from heading`} onClick={onOut}>
          Out
        </button>
      ) : null}
      <button type="button" className="sky-ic sky-soft" aria-label={`Move ${task.title}`} onClick={onMove}>
        <CalendarIcon />
      </button>
    </div>
  );
}

export function SkySubjectPage({
  categoryId,
  selected,
  onBack,
  onOpenTask,
  onOpenMove,
  closing,
}: {
  categoryId: string;
  selected: ISODate;
  onBack: () => void;
  onOpenTask: (id: string) => void;
  onOpenMove: (id: string) => void;
  closing?: boolean;
}) {
  const { data, actions } = useStore();
  const sync = useSync();
  const toast = useToast();
  const color = useCategoryColor();
  const category = data.categories.find((c) => c.id === categoryId && !c.deletedAt);

  const [about, setAbout] = useState(category?.notes ?? "");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [groupSheet, setGroupSheet] = useState<GroupSheetState>(null);
  const [showAchieved, setShowAchieved] = useState<Record<string, boolean>>({});
  const [taskDraft, setTaskDraft] = useState("");
  const [renameGroup, setRenameGroup] = useState("");
  const [confirmGroupDelete, setConfirmGroupDelete] = useState<"keep" | "delete" | null>(null);
  const [goalOptions, setGoalOptions] = useState<CategoryGoal | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  useEffect(() => setAbout(category?.notes ?? ""), [category?.id, category?.notes]);
  useEffect(() => {
    if (!category) onBack();
  }, [category, onBack]);
  if (!category) return null;

  const groups = groupsForCategory(data.goalGroups, category.id);
  const standaloneOpen = openGoals(data.goals, category.id);
  const standaloneDone = achievedGoals(data.goals, category.id);
  const openTaskList = (data.tasks ?? []).filter(
    (t) => !t.parentId && !t.deletedAt && !t.archivedAt && t.categoryId === category.id && !t.done,
  );
  const overdue = openTaskList.filter((t) => t.date < todayISO()).length;
  const progress = standaloneGoalProgress(data, category.id);
  const groupTotals = groups.reduce(
    (acc, g) => {
      const p = goalGroupProgress(data, g.id, selected);
      return { done: acc.done + p.done, total: acc.total + p.total };
    },
    { done: 0, total: 0 },
  );
  const goalsDone = progress.done + groupTotals.done;
  const goalsTotal = progress.total + groupTotals.total;
  const tone = color(category.color);
  const icon = subjectIcon(category, activeCategories(data.categories).findIndex((c) => c.id === category.id));

  const taskDates = [...new Set(openTaskList.map((t) => t.date))].sort();
  const byDate = taskDates.map((date) => ({
    date,
    tasks: openTaskList.filter((t) => t.date === date).sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt)),
  }));

  function removeGoal(goal: CategoryGoal) {
    const snapshot = actions.snapshotGoalChange();
    actions.deleteGoal(goal.id);
    toast("Goal removed", "success", { label: "Undo", run: () => actions.undoGoalChange(snapshot ?? undefined) });
  }

  function addGoal(text: string, groupId: string | null) {
    actions.addGoal(category!.id, text, groupId);
  }

  function addTask(text: string, groupId: string | null) {
    actions.addTask(selected, text, category!.id, null, groupId);
  }

  function moveGoalBy(goal: CategoryGoal, delta: number) {
    const siblings = (data.goals ?? [])
      .filter((g) => !g.deletedAt && g.categoryId === goal.categoryId && (g.groupId ?? null) === (goal.groupId ?? null) && !g.achievedAt)
      .sort((a, b) => a.order - b.order);
    const index = siblings.findIndex((g) => g.id === goal.id);
    if (index < 0) return;
    const to = index + delta;
    if (to < 0 || to >= siblings.length) return;
    actions.reorderGoals(reorderedIds(siblings, goal.id, to));
  }

  function moveGroupBy(group: GoalGroup, delta: number) {
    const index = groups.findIndex((g) => g.id === group.id);
    const to = index + delta;
    if (index < 0 || to < 0 || to >= groups.length) return;
    actions.reorderGoalGroups(reorderedIds(groups, group.id, to));
  }

  function openGroupOptions(group: GoalGroup) {
    setGroupSheet(group.id);
    setRenameGroup(group.title);
    setConfirmGroupDelete(null);
  }

  const currentGroup = groupSheet ? groups.find((g) => g.id === groupSheet) : undefined;

  return (
    <section className={`sky-page sky-subject-page ${closing ? "is-closing" : ""}`} aria-label={category.name}>
      <header className="sky-subject-header">
        <div className="sky-subject-headrow">
          <SkyRound label="Back" onClick={onBack}>
            <BackIcon />
          </SkyRound>
          <span className="sky-subject-icon" style={{ width: 38, height: 38, borderRadius: 12, color: tone }}>
            <PixelIcon path={icon} size={21} />
          </span>
          <h1 className="sky-page-title sky-dots" style={{ flex: 1 }}>{category.name}</h1>
          <SkyRound label="Subject settings" onClick={() => setSettingsOpen(true)}>
            <DotsIcon />
          </SkyRound>
        </div>
        <div className="sky-subject-stats">
          <div>
            <span className="sky-type sky-muted">Open</span>
            <strong className="sky-dots">{openTaskList.length}</strong>
          </div>
          <div>
            <span className="sky-type sky-muted">Overdue</span>
            <strong className="sky-dots" style={{ color: overdue ? "var(--warning)" : undefined }}>{overdue}</strong>
          </div>
          <div>
            <span className="sky-type sky-muted">Goals</span>
            <strong className="sky-dots">{goalsDone} / {goalsTotal}</strong>
          </div>
        </div>
      </header>
      <div className="sky-page-window">
        <SkyLayer />
        <div className="sky-page-scroll">
          <section className="sky-panel sky-goals-panel">
            <div className="sky-panel-head">
              <span className="sky-type" style={{ flex: 1 }}>Goals</span>
              <span className="sky-type sky-muted">{goalsDone}/{goalsTotal}</span>
            </div>
            {standaloneOpen.map((goal) => (
              <GoalRow
                key={goal.id}
                goal={goal}
                onToggle={() => actions.achieveGoal(goal.id)}
                onRename={(title) => actions.editGoal(goal.id, title)}
                onRemove={() => removeGoal(goal)}
                onOptions={() => setGoalOptions(goal)}
              />
            ))}
            {standaloneDone.length ? (
              <button type="button" className="sky-type sky-muted sky-achieved-toggle" onClick={() => setShowAchieved((s) => ({ ...s, standalone: !s.standalone }))}>
                {showAchieved.standalone ? "Hide achieved" : `Show achieved (${standaloneDone.length})`}
              </button>
            ) : null}
            {showAchieved.standalone
              ? standaloneDone.map((goal) => (
                  <GoalRow
                    key={goal.id}
                    goal={goal}
                    onToggle={() => actions.unachieveGoal(goal.id)}
                    onRename={(title) => actions.editGoal(goal.id, title)}
                    onRemove={() => removeGoal(goal)}
                    onOptions={() => setGoalOptions(goal)}
                  />
                ))
              : null}
            <GoalAdd onAddGoal={(text) => addGoal(text, null)} placeholder="Add a goal" />
            {groups.map((group) => {
              const expanded = isGoalGroupExpanded(group);
              const p = goalGroupProgress(data, group.id, selected);
              const open = openGoalsInGroup(data.goals, group.id);
              const done = achievedGoalsInGroup(data.goals, group.id);
              const linked = tasksInGroup(data.tasks, group.id, selected);
              const other = tasksInGroupOnOtherDays(data.tasks, group.id, selected);
              return (
                <div key={group.id} className="sky-goal-group">
                  <GoalGroupHead
                    group={group}
                    done={p.done}
                    total={p.total}
                    expanded={expanded}
                    onToggle={() => actions.setGoalGroupCollapsed(group.id, expanded)}
                    onOptions={() => openGroupOptions(group)}
                  />
                  {expanded ? (
                    <>
                      {open.map((goal) => (
                        <GoalRow
                          key={goal.id}
                          goal={goal}
                          onToggle={() => actions.achieveGoal(goal.id)}
                          onRename={(title) => actions.editGoal(goal.id, title)}
                          onRemove={() => removeGoal(goal)}
                          onOptions={() => setGoalOptions(goal)}
                        />
                      ))}
                      {done.length ? (
                        <button type="button" className="sky-type sky-muted sky-achieved-toggle" onClick={() => setShowAchieved((s) => ({ ...s, [group.id]: !s[group.id] }))}>
                          {showAchieved[group.id] ? "Hide achieved" : `Show achieved (${done.length})`}
                        </button>
                      ) : null}
                      {showAchieved[group.id]
                        ? done.map((goal) => (
                            <GoalRow
                              key={goal.id}
                              goal={goal}
                              onToggle={() => actions.unachieveGoal(goal.id)}
                              onRename={(title) => actions.editGoal(goal.id, title)}
                              onRemove={() => removeGoal(goal)}
                              onOptions={() => setGoalOptions(goal)}
                            />
                          ))
                        : null}
                      {linked.map((task) => (
                        <SubjectTaskRow
                          key={task.id}
                          task={task}
                          onOpen={() => onOpenTask(task.id)}
                          onMove={() => onOpenMove(task.id)}
                          onOut={() => {
                            const snapshot = actions.snapshotTaskChange();
                            actions.moveTaskToGoalGroup(task.id, null);
                            toast("Removed from heading", "success", { label: "Undo", run: () => actions.undoTaskChange(snapshot ?? undefined) });
                          }}
                        />
                      ))}
                      {other ? <div className="sky-type sky-muted sky-other-days">{otherDayTasksHint(other)}</div> : null}
                      <GoalAdd
                        onAddGoal={(text) => addGoal(text, group.id)}
                        onAddTask={(text) => addTask(text, group.id)}
                        placeholder="Add a goal or task"
                        allowTask
                      />
                    </>
                  ) : null}
                </div>
              );
            })}
            <button type="button" className="sky-type sky-soft sky-new-heading" onClick={() => {
              const id = actions.addGoalGroup(category.id, "New heading");
              setRenameGroup("New heading");
              setGroupSheet(id);
            }}>
              + New heading
            </button>
          </section>

          <section className="sky-panel sky-about-panel">
            <div className="sky-type" style={{ lineHeight: 3 }}>About this subject</div>
            <textarea
              className="sky-subject-about"
              aria-label="Subject notes"
              placeholder="Write anything about this subject"
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              onBlur={() => actions.updateCategory(category.id, { notes: about })}
            />
          </section>

          {byDate.map(({ date, tasks }) => (
            <section key={date} className="sky-panel">
              <div className="sky-panel-head">
                <span className="sky-type" style={{ flex: 1 }}>
                  {date === todayISO() ? "Today · " : ""}
                  {formatDayTitle(date)}
                </span>
                <span className="sky-type sky-muted">{tasks.length} left</span>
              </div>
              {tasks.map((task) => (
                <SubjectTaskRow
                  key={task.id}
                  task={task}
                  onOpen={() => onOpenTask(task.id)}
                  onMove={() => onOpenMove(task.id)}
                />
              ))}
            </section>
          ))}

          <div className="sky-panel sky-new-subject">
            <input
              className="sky-field"
              placeholder={`Add task for ${formatDayTitle(selected)}`}
              aria-label="New task"
              value={taskDraft}
              onChange={(e) => setTaskDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const value = taskDraft.trim();
                  if (value) actions.addTask(selected, value, category.id);
                  setTaskDraft("");
                }
                if (e.key === "Escape") setTaskDraft("");
              }}
            />
            <button
              type="button"
              className="sky-ic"
              aria-label="Add task"
              onClick={() => {
                const value = taskDraft.trim();
                if (value) actions.addTask(selected, value, category.id);
                setTaskDraft("");
              }}
            >
              <PlusIcon />
            </button>
          </div>
        </div>
      </div>

      <SkySheet open={settingsOpen} onClose={() => setSettingsOpen(false)} label="Subject settings" title="SUBJECT">
        <div className="sky-settings">
          <label className="sky-settings-field">
            <span className="sky-type sky-muted">Name</span>
            <input
              className="sky-field"
              defaultValue={category.name}
              aria-label="Subject name"
              onBlur={(e) => {
                const value = e.target.value.trim();
                if (value && value !== category.name) actions.updateCategory(category.id, { name: value });
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
            />
          </label>
          <div className="sky-type sky-muted" style={{ marginTop: 12 }}>Icon</div>
          <div className="sky-icon-grid">
            {Array.from({ length: 8 }, (_, i) => (
              <button
                key={i}
                type="button"
                className="sky-icon-choice"
                aria-pressed={category.icon === String(i)}
                onClick={() => actions.updateCategory(category.id, { icon: String(i) })}
              >
                <PixelIcon path={subjectIcon(null, i)} size={18} />
              </button>
            ))}
          </div>
          <div className="sky-type sky-muted" style={{ marginTop: 12 }}>Colour</div>
          <div className="sky-swatches">
            {CATEGORY_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className="sky-swatch"
                aria-pressed={category.color.toLowerCase() === c.toLowerCase()}
                style={{ background: c }}
                aria-label={`Colour ${c}`}
                onClick={() => actions.updateCategory(category.id, { color: c })}
              />
            ))}
          </div>
          <button
            type="button"
            className="sky-row sky-settings-row"
            aria-pressed={category.shared !== false}
            onClick={() => actions.updateCategory(category.id, { shared: category.shared === false })}
          >
            <span className="sky-title">Shared with the other profile</span>
            <span className="sky-check" data-on={category.shared !== false}>
              {category.shared !== false ? <CheckIcon /> : null}
            </span>
          </button>
          {sync.configured ? (
            <>
              <label className="sky-settings-field">
                <span className="sky-type sky-muted">LearnHarness subject</span>
                <select
                  className="sky-select"
                  value={category.linkedSubjectId ?? ""}
                  onChange={(e) => actions.updateCategory(category.id, { linkedSubjectId: e.target.value || null, linkedTopicId: null })}
                >
                  <option value="">None</option>
                  {mirrorSubjects(sync.mirror).map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
              {mirrorSubjects(sync.mirror).find((s) => s.id === category.linkedSubjectId)?.topics?.length ? (
                <label className="sky-settings-field">
                  <span className="sky-type sky-muted">Topic</span>
                  <select
                    className="sky-select"
                    value={category.linkedTopicId ?? ""}
                    onChange={(e) => actions.updateCategory(category.id, { linkedTopicId: e.target.value || null })}
                  >
                    <option value="">Any topic</option>
                    {mirrorSubjects(sync.mirror)
                      .find((s) => s.id === category.linkedSubjectId)!
                      .topics.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                  </select>
                </label>
              ) : null}
            </>
          ) : null}
          <div className="sky-settings-row sky-order-row">
            <button type="button" className="sky-chip" onClick={() => actions.reorderCategories(activeCategories(data.categories).map((c) => c.id))} disabled>
              Order
            </button>
            <button
              type="button"
              className="sky-chip"
              onClick={() => {
                const list = activeCategories(data.categories);
                const i = list.findIndex((c) => c.id === category.id);
                if (i > 0) actions.reorderCategories(reorderedIds(list, category.id, i - 1));
              }}
            >
              Move up
            </button>
            <button
              type="button"
              className="sky-chip"
              onClick={() => {
                const list = activeCategories(data.categories);
                const i = list.findIndex((c) => c.id === category.id);
                if (i >= 0 && i < list.length - 1) actions.reorderCategories(reorderedIds(list, category.id, i + 1));
              }}
            >
              Move down
            </button>
          </div>
          <div className="sky-settings-row sky-order-row">
            <button
              type="button"
              className="sky-chip"
              onClick={() => {
                actions.archiveCategory(category.id, true);
                toast("Subject archived", "success", { label: "Undo", run: () => actions.archiveCategory(category.id, false) });
                setSettingsOpen(false);
                onBack();
              }}
            >
              Archive subject
            </button>
            {deleteConfirm ? (
              <>
                <button
                  type="button"
                  className="sky-chip sky-danger"
                  onClick={() => {
                    const snapshot = actions.snapshotCategoryDelete();
                    actions.deleteCategory(category.id);
                    toast("Subject deleted", "success", { label: "Undo", run: () => actions.undoDeleteCategory(snapshot ?? undefined) });
                    setSettingsOpen(false);
                    onBack();
                  }}
                >
                  Delete everything
                </button>
                <button type="button" className="sky-chip" onClick={() => setDeleteConfirm(false)}>
                  Cancel
                </button>
              </>
            ) : (
              <button type="button" className="sky-chip sky-danger" onClick={() => setDeleteConfirm(true)}>
                Delete subject
              </button>
            )}
          </div>
        </div>
      </SkySheet>

      <SkySheet open={!!goalOptions} onClose={() => setGoalOptions(null)} label="Goal options">
        {goalOptions ? (
          <div className="sky-goal-options">
            <div className="sky-move-title">{goalOptions.title}</div>
            <button type="button" className="sky-row sky-move-action" onClick={() => { moveGoalBy(goalOptions, -1); setGoalOptions(null); }}>
              <span className="sky-title">Move up</span>
            </button>
            <button type="button" className="sky-row sky-move-action" onClick={() => { moveGoalBy(goalOptions, 1); setGoalOptions(null); }}>
              <span className="sky-title">Move down</span>
            </button>
            {groups.map((g) => (
              <button key={g.id} type="button" className="sky-row sky-move-action" onClick={() => { actions.moveGoalToGroup(goalOptions.id, g.id); setGoalOptions(null); }}>
                <span className="sky-title">{goalOptions.groupId === g.id ? `In ${g.title}` : `Move to ${g.title}`}</span>
              </button>
            ))}
            {goalOptions.groupId ? (
              <button type="button" className="sky-row sky-move-action" onClick={() => { actions.moveGoalToGroup(goalOptions.id, null); setGoalOptions(null); }}>
                <span className="sky-title">Move out of heading</span>
              </button>
            ) : null}
            {activeCategories(data.categories)
              .filter((c) => c.id !== category.id)
              .flatMap((c) => [
                <button key={c.id} type="button" className="sky-row sky-move-action" onClick={() => { actions.moveGoalToSubject(goalOptions.id, c.id, null); setGoalOptions(null); }}>
                  <span className="sky-title">Move to {c.name}</span>
                </button>,
                ...groupsForCategory(data.goalGroups, c.id).map((g) => (
                  <button key={`${c.id}-${g.id}`} type="button" className="sky-row sky-move-action" onClick={() => { actions.moveGoalToSubject(goalOptions.id, c.id, g.id); setGoalOptions(null); }}>
                    <span className="sky-title">Move to {c.name} / {g.title}</span>
                  </button>
                )),
              ])}
            <button type="button" className="sky-row sky-move-action sky-danger" onClick={() => { removeGoal(goalOptions); setGoalOptions(null); }}>
              <span className="sky-title">Remove</span>
            </button>
          </div>
        ) : null}
      </SkySheet>

      <SkySheet open={!!currentGroup} onClose={() => setGroupSheet(null)} label="Heading options" title="HEADING">
        {currentGroup ? (
          <div className="sky-goal-options">
            <label className="sky-settings-field">
              <span className="sky-type sky-muted">Name</span>
              <input
                className="sky-field"
                value={renameGroup}
                aria-label="Heading name"
                onChange={(e) => setRenameGroup(e.target.value)}
                onBlur={() => {
                  if (renameGroup.trim() && renameGroup.trim() !== currentGroup.title) actions.editGoalGroup(currentGroup.id, renameGroup.trim());
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                }}
              />
            </label>
            <button type="button" className="sky-row sky-move-action" onClick={() => moveGroupBy(currentGroup, -1)}>
              <span className="sky-title">Move up</span>
            </button>
            <button type="button" className="sky-row sky-move-action" onClick={() => moveGroupBy(currentGroup, 1)}>
              <span className="sky-title">Move down</span>
            </button>
            {confirmGroupDelete ? (
              <>
                <div className="sky-type sky-muted" style={{ padding: 8 }}>Delete “{currentGroup.title}”?</div>
                <button
                  type="button"
                  className="sky-row sky-move-action"
                  onClick={() => {
                    actions.deleteGoalGroup(currentGroup.id, "keep");
                    const snap = actions.snapshotGoalGroupDelete();
                    toast("Heading deleted", "success", { label: "Undo", run: () => actions.undoDeleteGoalGroup(snap ?? undefined) });
                    setGroupSheet(null);
                    setConfirmGroupDelete(null);
                  }}
                >
                  <span className="sky-title">Delete, keep items</span>
                </button>
                <button
                  type="button"
                  className="sky-row sky-move-action sky-danger"
                  onClick={() => {
                    actions.deleteGoalGroup(currentGroup.id, "delete");
                    const snap = actions.snapshotGoalGroupDelete();
                    toast("Heading and items deleted", "success", { label: "Undo", run: () => actions.undoDeleteGoalGroup(snap ?? undefined) });
                    setGroupSheet(null);
                    setConfirmGroupDelete(null);
                  }}
                >
                  <span className="sky-title">Delete items too</span>
                </button>
                <button type="button" className="sky-row sky-move-action" onClick={() => setConfirmGroupDelete(null)}>
                  <span className="sky-title">Cancel</span>
                </button>
              </>
            ) : (
              <button type="button" className="sky-row sky-move-action sky-danger" onClick={() => setConfirmGroupDelete("keep")}>
                <span className="sky-title">Delete heading</span>
              </button>
            )}
          </div>
        ) : null}
      </SkySheet>
    </section>
  );
}
