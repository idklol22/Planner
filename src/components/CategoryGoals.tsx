import { useRef, useState, type RefObject } from "react";
import { todayISO, type ISODate } from "../domain/dates";
import {
  achievedGoals,
  achievedGoalsInGroup,
  goalGroupProgress,
  groupsForCategory,
  openGoals,
  openGoalsInGroup,
  reorderedIds,
  tasksInGroup,
} from "../domain/goals";
import type { CategoryGoal } from "../domain/model";
import { MOTION_MS, usePresence } from "../lib/motion";
import { useOutsideBlur } from "../lib/outsideBlur";
import { MotionRow, useFlipRows, useMotionRows } from "../motion/dayMotion";
import { useStore } from "../state/store";
import { GoalAddField } from "./GoalAddField";
import { InlineAdd, type InlineController, type InlineState } from "./InlineAdd";
import { TaskCheck, TaskMark } from "./TaskMark";

/** Goals of one category, independent of the selected day (GG-01):
 *  standalone goals on the main list, plus compact goal-group windows.
 *  A group shows one heading row (title + count/progress) and expands inline
 *  to its goals (hidden from the main list) and its tasks (the same task
 *  objects as on the day board). The add field at the bottom is persistent:
 *  one tap, type, Enter — the keyboard stays up for the next item. */
export function CategoryGoals({
  categoryId,
  color,
  date,
  inline,
  controllerRef,
  onCloseInline,
  onOpenTask,
}: {
  categoryId: string;
  color: string;
  /** Day grouped tasks are added to (the day on screen). */
  date?: ISODate;
  inline: InlineState | null;
  controllerRef: RefObject<InlineController | null>;
  onCloseInline: () => void;
  onOpenTask?: (id: string) => void;
}) {
  const { data, actions } = useStore();
  const addDate = date ?? todayISO();
  const [showDone, setShowDone] = useState(false);
  const shownDone = usePresence(showDone, MOTION_MS.base);
  const [editing, setEditing] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  useOutsideBlur(!!editing);
  const editValue = useRef("");
  const editCancelled = useRef(false);
  const [moveFor, setMoveFor] = useState<string | null>(null);
  const [groupMenuFor, setGroupMenuFor] = useState<string | null>(null);
  const [confirmDeleteFor, setConfirmDeleteFor] = useState<string | null>(null);
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [groupDraft, setGroupDraft] = useState("");
  const [expandedOverrides, setExpandedOverrides] = useState<Record<string, boolean>>({});
  const [showDoneGroups, setShowDoneGroups] = useState<Record<string, boolean>>({});

  const open = openGoals(data.goals, categoryId);
  const done = achievedGoals(data.goals, categoryId);
  const groups = groupsForCategory(data.goalGroups, categoryId);
  const openRows = useMotionRows(open);
  const doneRows = useMotionRows(done);
  const flipOpen = useFlipRows(open.map((g) => g.id));
  const flipDone = useFlipRows(done.map((g) => g.id));
  const goalField = inline?.kind === "goal" && inline.target === categoryId ? inline : null;

  const openTask = (id: string) =>
    onOpenTask ? onOpenTask(id) : void (window.location.hash = `#/task/${id}`);

  function saveEdit() {
    const text = editValue.current.trim();
    if (editing && text) actions.editGoal(editing, text);
    setEditing(null);
  }

  function saveGroupTitle() {
    const text = groupDraft.trim();
    if (editingGroup && text) actions.editGoalGroup(editingGroup, text);
    setEditingGroup(null);
  }

  const isExpanded = (groupId: string, collapsed: boolean | undefined) =>
    expandedOverrides[groupId] ?? collapsed === false;

  function toggleGroup(groupId: string, collapsed: boolean | undefined) {
    const next = !isExpanded(groupId, collapsed);
    setExpandedOverrides((prev) => ({ ...prev, [groupId]: next }));
    actions.setGoalGroupCollapsed(groupId, !next);
  }

  const row = (g: CategoryGoal, i: number, isOpen: boolean, siblings: CategoryGoal[]) => (
    <div>
      <div className="group flex min-h-11 items-center gap-1.5">
        <button
          type="button"
          role="checkbox"
          aria-checked={!isOpen}
          aria-label={isOpen ? `Mark goal achieved: ${g.title}` : `Mark goal not achieved: ${g.title}`}
          onClick={() => (isOpen ? actions.achieveGoal(g.id) : actions.unachieveGoal(g.id))}
          className="day-press flex h-11 w-11 shrink-0 items-center justify-center"
        >
          <TaskMark color={color} done={!isOpen} size={18} />
        </button>
        {editing === g.id ? (
          <input
            autoFocus
            value={editDraft}
            aria-label="Edit goal"
            onChange={(e) => {
              editValue.current = e.target.value;
              setEditDraft(e.target.value);
            }}
            onBlur={() => {
              if (editCancelled.current) {
                editCancelled.current = false;
                setEditing(null);
                return;
              }
              saveEdit();
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.currentTarget.blur();
              }
              if (e.key === "Escape") {
                e.stopPropagation();
                editCancelled.current = true;
                setEditing(null);
              }
            }}
            className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setEditing(g.id);
              editValue.current = g.title;
              setEditDraft(g.title);
              editCancelled.current = false;
            }}
            className={`day-press min-w-0 flex-1 py-2 text-left text-[13px] ${isOpen ? "text-ink" : "text-faint"}`}
          >
            <span className="day-title-wrap">
              <span>{g.title}</span>
              <span aria-hidden className={`day-strike ${isOpen ? "" : "on"}`} />
            </span>
          </button>
        )}
        {isOpen && siblings.length > 1 && (
          <span className="flex shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
            <button
              type="button"
              aria-label="Move goal up"
              disabled={i === 0}
              onClick={() => actions.reorderGoals(reorderedIds(siblings, g.id, i - 1))}
              className="day-press h-11 px-1.5 text-[12px] text-faint hover:text-ink disabled:opacity-30"
            >
              Up
            </button>
            <button
              type="button"
              aria-label="Move goal down"
              disabled={i === siblings.length - 1}
              onClick={() => actions.reorderGoals(reorderedIds(siblings, g.id, i + 1))}
              className="day-press h-11 px-1.5 text-[12px] text-faint hover:text-ink disabled:opacity-30"
            >
              Down
            </button>
          </span>
        )}
        <button
          type="button"
          aria-label={`Move goal: ${g.title}`}
          aria-expanded={moveFor === g.id}
          onClick={() => setMoveFor(moveFor === g.id ? null : g.id)}
          className="day-press flex min-h-11 shrink-0 items-center px-1.5 text-[12px] text-faint hover:text-ink"
        >
          Move
        </button>
        <button
          type="button"
          aria-label={`Delete goal: ${g.title}`}
          onClick={() => actions.deleteGoal(g.id)}
          className="day-press flex min-h-11 shrink-0 items-center px-1.5 text-[12px] text-faint hover:text-ink"
        >
          Remove
        </button>
      </div>
      {moveFor === g.id && (
        <div className="mb-1 ml-11 border-l border-line pl-3" role="menu" aria-label={`Move goal ${g.title}`}>
          {g.groupId && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                actions.moveGoalToGroup(g.id, null);
                setMoveFor(null);
              }}
              className="day-press flex min-h-11 w-full items-center text-left text-[13px] text-ink hover:text-accent"
            >
              Move out of group
            </button>
          )}
          {groups
            .filter((group) => group.id !== g.groupId)
            .map((group) => (
              <button
                key={group.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  actions.moveGoalToGroup(g.id, group.id);
                  setMoveFor(null);
                }}
                className="day-press flex min-h-11 w-full items-center text-left text-[13px] text-ink hover:text-accent"
              >
                Move to {group.title}
              </button>
            ))}
          {!g.groupId && groups.length === 0 && (
            <p className="flex min-h-11 items-center text-[12px] text-faint">No groups yet — add one below.</p>
          )}
        </div>
      )}
    </div>
  );

  const taskRow = (taskId: string) => {
    const task = data.tasks.find((t) => t.id === taskId);
    if (!task) return null;
    return (
      <div key={task.id} className="flex min-h-11 items-center gap-1.5">
        <TaskCheck
          checked={task.done}
          color={color}
          onToggle={() => actions.toggleTask(task.id)}
          label={`Mark "${task.title}" ${task.done ? "not done" : "done"}`}
        />
        <button
          type="button"
          onClick={() => openTask(task.id)}
          className={`day-press min-w-0 flex-1 py-2 text-left text-[13px] ${task.done ? "text-faint" : "text-ink"}`}
        >
          <span className="day-title-wrap">
            <span>{task.title}</span>
            <span aria-hidden className={`day-strike ${task.done ? "on" : ""}`} />
          </span>
        </button>
        <button
          type="button"
          aria-label={`Remove task from group: ${task.title}`}
          onClick={() => actions.moveTaskToGoalGroup(task.id, null)}
          className="day-press flex min-h-11 shrink-0 items-center px-1.5 text-[12px] text-faint hover:text-ink"
        >
          Out
        </button>
      </div>
    );
  };

  return (
    <div aria-label="Goals" className="mb-1">
      {open.length > 0 && (
        <ul>
          {openRows.rows.map(({ item: g, present, entering }, i) => (
            <MotionRow
              as="li"
              key={g.id}
              present={present}
              entering={entering}
              exitMs={openRows.exitMs}
              innerRef={flipOpen(g.id)}
              onExited={() => openRows.drop(g.id)}
            >
              {row(g, i, true, open)}
            </MotionRow>
          ))}
        </ul>
      )}
      {done.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={showDone}
            onClick={() => setShowDone((v) => !v)}
            className="day-press min-h-11 text-[12px] text-muted hover:text-ink"
          >
            {showDone ? "Hide" : "Show"} achieved ({done.length})
          </button>
          {shownDone.mounted && (
            <MotionRow present={showDone}>
              <ul>
                {doneRows.rows.map(({ item: g, present, entering }, i) => (
                  <MotionRow
                    as="li"
                    key={g.id}
                    present={present}
                    entering={entering}
                    exitMs={doneRows.exitMs}
                    innerRef={flipDone(g.id)}
                    onExited={() => doneRows.drop(g.id)}
                  >
                    {row(g, i, false, done)}
                  </MotionRow>
                ))}
              </ul>
            </MotionRow>
          )}
        </>
      )}
      {goalField && (
        <InlineAdd
          key={goalField.id}
          date={goalField.date}
          target={categoryId}
          kind="goal"
          placeholder="New goal"
          onClose={onCloseInline}
          controllerRef={controllerRef}
        />
      )}

      {groups.map((group) => {
        const progress = goalGroupProgress(data, group.id);
        const expanded = isExpanded(group.id, group.collapsed);
        const groupOpen = openGoalsInGroup(data.goals, group.id);
        const groupDone = achievedGoalsInGroup(data.goals, group.id);
        const groupTasks = tasksInGroup(data.tasks, group.id);
        const showGroupDone = !!showDoneGroups[group.id];
        return (
          <section key={group.id} aria-label={`Goal group ${group.title}`} className="mt-1 border border-line px-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-expanded={expanded}
                aria-label={`${expanded ? "Collapse" : "Expand"} group ${group.title}: ${progress.done} of ${progress.total} done`}
                onClick={() => toggleGroup(group.id, group.collapsed)}
                className="day-press flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
              >
                <span aria-hidden className="shrink-0 text-[12px] text-faint">
                  {expanded ? "▾" : "▸"}
                </span>
                <span className="min-w-0 truncate text-[13px] font-semibold text-ink">{group.title}</span>
                <span className="shrink-0 text-[12px] tabular-nums text-faint">
                  {progress.done}/{progress.total}
                </span>
                <span className="shrink-0 text-[12px] text-faint">
                  {progress.goalsTotal} {progress.goalsTotal === 1 ? "goal" : "goals"} · {progress.tasksTotal}{" "}
                  {progress.tasksTotal === 1 ? "task" : "tasks"}
                </span>
              </button>
              <button
                type="button"
                aria-label={`Group options for ${group.title}`}
                aria-expanded={groupMenuFor === group.id}
                onClick={() => {
                  setGroupMenuFor(groupMenuFor === group.id ? null : group.id);
                  setConfirmDeleteFor(null);
                }}
                className="day-press flex h-11 w-11 shrink-0 items-center justify-center text-[14px] text-faint hover:text-ink"
              >
                ...
              </button>
            </div>

            {editingGroup === group.id ? (
              <input
                autoFocus
                value={groupDraft}
                aria-label="Group name"
                onChange={(e) => setGroupDraft(e.target.value)}
                onBlur={saveGroupTitle}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.currentTarget.blur();
                  }
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setEditingGroup(null);
                  }
                }}
                className="min-h-11 w-full bg-transparent text-[16px] text-ink outline-none"
              />
            ) : (
              groupMenuFor === group.id &&
              confirmDeleteFor !== group.id && (
                <div className="border-t border-line" role="menu" aria-label={`Group menu ${group.title}`}>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setEditingGroup(group.id);
                      setGroupDraft(group.title);
                      setGroupMenuFor(null);
                    }}
                    className="day-press flex min-h-11 w-full items-center px-1 text-left text-[13px] text-ink hover:text-accent"
                  >
                    Rename group
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirmDeleteFor(group.id)}
                    className="day-press flex min-h-11 w-full items-center px-1 text-left text-[13px] text-rose hover:text-accent"
                  >
                    Delete group
                  </button>
                </div>
              )
            )}

            {confirmDeleteFor === group.id && (
              <div className="border-t border-line py-1" role="alertdialog" aria-label={`Delete group ${group.title}?`}>
                <p className="px-1 py-1 text-[13px] text-muted">
                  Delete &ldquo;{group.title}&rdquo;? Keep its items (they move out to the main lists) or delete
                  them with it?
                </p>
                <button
                  type="button"
                  onClick={() => {
                    actions.deleteGoalGroup(group.id, "keep");
                    setConfirmDeleteFor(null);
                    setGroupMenuFor(null);
                  }}
                  className="day-press flex min-h-11 w-full items-center px-1 text-left text-[13px] text-ink hover:text-accent"
                >
                  Keep items
                </button>
                <button
                  type="button"
                  onClick={() => {
                    actions.deleteGoalGroup(group.id, "delete");
                    setConfirmDeleteFor(null);
                    setGroupMenuFor(null);
                  }}
                  className="day-press flex min-h-11 w-full items-center px-1 text-left text-[13px] text-rose hover:text-accent"
                >
                  Delete items
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteFor(null)}
                  className="day-press flex min-h-11 w-full items-center px-1 text-left text-[13px] text-muted hover:text-ink"
                >
                  Cancel
                </button>
              </div>
            )}

            {expanded && (
              <div className="border-t border-line pb-1">
                {groupOpen.length > 0 && (
                  <ul>
                    {groupOpen.map((g, i) => (
                      <li key={g.id}>{row(g, i, true, groupOpen)}</li>
                    ))}
                  </ul>
                )}
                {groupDone.length > 0 && (
                  <>
                    <button
                      type="button"
                      aria-expanded={showGroupDone}
                      onClick={() =>
                        setShowDoneGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }))
                      }
                      className="day-press min-h-11 text-[12px] text-muted hover:text-ink"
                    >
                      {showGroupDone ? "Hide" : "Show"} achieved ({groupDone.length})
                    </button>
                    {showGroupDone && (
                      <ul>
                        {groupDone.map((g, i) => (
                          <li key={g.id}>{row(g, i, false, groupDone)}</li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
                {groupTasks.length > 0 && (
                  <>
                    <p className="px-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
                      Tasks
                    </p>
                    <ul>{groupTasks.map((t) => <li key={t.id}>{taskRow(t.id)}</li>)}</ul>
                  </>
                )}
                <GoalAddField
                  placeholder="Add to group"
                  ariaLabel={`Add to group ${group.title}`}
                  showKindToggle
                  onAdd={(text, kind) =>
                    kind === "goal"
                      ? actions.addGoal(categoryId, text, group.id)
                      : actions.addTask(addDate, text, categoryId, null, group.id)
                  }
                />
              </div>
            )}
          </section>
        );
      })}

      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1">
          <GoalAddField
            placeholder="Add a goal"
            ariaLabel={`Add a goal to ${categoryId}`}
            onAdd={(text) => actions.addGoal(categoryId, text)}
          />
        </div>
        <button
          type="button"
          aria-label="New goal group"
          onClick={() => {
            const id = actions.addGoalGroup(categoryId, "New group");
            if (id) setExpandedOverrides((prev) => ({ ...prev, [id]: true }));
          }}
          className="day-press flex min-h-11 shrink-0 items-center px-2 text-[12px] text-muted hover:text-ink"
        >
          + Group
        </button>
      </div>
    </div>
  );
}
