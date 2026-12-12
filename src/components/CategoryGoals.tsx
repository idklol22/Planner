import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { todayISO, type ISODate } from "../domain/dates";
import {
  achievedGoals,
  achievedGoalsInGroup,
  findUntouchedNewGroup,
  goalGroupProgress,
  groupsForCategory,
  isGoalGroupExpanded,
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
import { useToast } from "../state/toast";
import { GoalAddField } from "./GoalAddField";
import { TaskCheck, TaskMark } from "./TaskMark";

/** Goals of one category, independent of the selected day (GG-01):
 *  standalone goals on the main list, plus compact goal-group windows.
 *  A group shows one heading row (title + progress) and expands inline to
 *  its goals (hidden from the main list) and its tasks for the day on
 *  screen (the same task objects as on the day board).
 *
 *  Review fixes: there is exactly ONE goal-adding path — the persistent
 *  `GoalAddField` below. The old header-Entry InlineAdd goal field is gone;
 *  the header "Add goal" item instead reveals + focuses this field via
 *  `focusAddSignal`. Empty categories render nothing until then, so they
 *  take no screen space. */
export function CategoryGoals({
  categoryId,
  color,
  date,
  focusAddSignal = 0,
  onOpenTask,
}: {
  categoryId: string;
  color: string;
  /** Day on screen: grouped tasks are listed for (and added to) this day. */
  date?: ISODate;
  /** Increment (from DayView's header "Add goal") to reveal + focus the
   *  persistent add field in one tap. Monotonic; repeats re-focus. */
  focusAddSignal?: number;
  onOpenTask?: (id: string) => void;
}) {
  const { data, actions } = useStore();
  const notify = useToast();
  const rootRef = useRef<HTMLDivElement>(null);
  const displayDate = date ?? todayISO();
  const [showDone, setShowDone] = useState(false);
  const shownDone = usePresence(showDone, MOTION_MS.base);
  const [editing, setEditing] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [groupDraft, setGroupDraft] = useState("");
  useOutsideBlur(!!editing || !!editingGroup);
  const editValue = useRef("");
  const editCancelled = useRef(false);
  const [goalMenuFor, setGoalMenuFor] = useState<string | null>(null);
  const [groupMenuFor, setGroupMenuFor] = useState<string | null>(null);
  const [confirmDeleteFor, setConfirmDeleteFor] = useState<string | null>(null);
  const groupCancelled = useRef(false);
  const [showDoneGroups, setShowDoneGroups] = useState<Record<string, boolean>>({});
  const [addRevealed, setAddRevealed] = useState(false);
  const pendingFocusAdd = useRef(false);
  const prevFocusSignal = useRef(focusAddSignal);

  const open = openGoals(data.goals, categoryId);
  const done = achievedGoals(data.goals, categoryId);
  const groups = groupsForCategory(data.goalGroups, categoryId);
  const openRows = useMotionRows(open);
  const doneRows = useMotionRows(done);
  const flipOpen = useFlipRows(open.map((g) => g.id));
  const flipDone = useFlipRows(done.map((g) => g.id));
  const hasGoalContent = open.length > 0 || done.length > 0 || groups.length > 0;

  const anyPopupOpen = !!goalMenuFor || !!groupMenuFor || !!confirmDeleteFor;
  const closeAllPopups = useCallback(() => {
    setGoalMenuFor(null);
    setGroupMenuFor(null);
    setConfirmDeleteFor(null);
  }, []);

  // Outside-tap dismissal for every goal/group popup (review 6). A capture
  // pointerdown outside any popup (and not on a popup trigger, whose click
  // toggles) closes them before the tap reaches anything else.
  useEffect(() => {
    if (!anyPopupOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (el?.closest?.("[data-goal-popup]")) return;
      if (el?.closest?.("[data-goal-menu-trigger]")) return;
      closeAllPopups();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [anyPopupOpen, closeAllPopups]);

  // Escape closes the topmost popup only: confirm, then group menu, then goal menu.
  useEffect(() => {
    if (!anyPopupOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (confirmDeleteFor) setConfirmDeleteFor(null);
      else if (groupMenuFor) setGroupMenuFor(null);
      else setGoalMenuFor(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [anyPopupOpen, confirmDeleteFor, groupMenuFor]);

  // Header "Add goal" (focusAddSignal): reveal the persistent field if this
  // category was empty, then focus + scroll it once mounted.
  useEffect(() => {
    if (focusAddSignal === prevFocusSignal.current) return;
    prevFocusSignal.current = focusAddSignal;
    if (!focusAddSignal) return;
    pendingFocusAdd.current = true;
    setAddRevealed(true);
  }, [focusAddSignal]);

  useLayoutEffect(() => {
    if (!pendingFocusAdd.current) return;
    const input = rootRef.current?.querySelector<HTMLInputElement>(
      `[data-goal-add-for="${CSS.escape(categoryId)}"] input`,
    );
    if (input) {
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "center", inline: "nearest" });
      pendingFocusAdd.current = false;
    }
  }, [addRevealed, focusAddSignal, hasGoalContent, categoryId]);

  // Rename input: focus, select its text, scroll into view whenever editing starts.
  useLayoutEffect(() => {
    if (!editingGroup) return;
    focusGroupRename(editingGroup);
  }, [editingGroup]);

  function focusGroupRename(groupId: string) {
    const input = document.querySelector<HTMLInputElement>(
      `[data-group-rename="${CSS.escape(groupId)}"]`,
    );
    if (!input) return;
    input.focus();
    input.select();
    input.scrollIntoView({ block: "center", inline: "nearest" });
  }

  const openTask = (id: string) =>
    onOpenTask ? onOpenTask(id) : void (window.location.hash = `#/task/${id}`);

  function saveEdit() {
    const text = editValue.current.trim();
    if (editing && text) actions.editGoal(editing, text);
    setEditing(null);
  }

  function saveGroupTitle() {
    if (groupCancelled.current) {
      groupCancelled.current = false;
      setEditingGroup(null);
      return;
    }
    const text = groupDraft.trim();
    if (editingGroup && text) actions.editGoalGroup(editingGroup, text);
    setEditingGroup(null);
  }

  function toggleGroup(groupId: string, collapsed: boolean | undefined) {
    const expanded = collapsed !== true;
    // Persisted flag only (review 9): no session override shadows sync/undo.
    actions.setGoalGroupCollapsed(groupId, expanded);
    // Collapsing closes this group's popups (review 6).
    if (expanded) {
      setGroupMenuFor((prev) => (prev === groupId ? null : prev));
      setConfirmDeleteFor((prev) => (prev === groupId ? null : prev));
      setGoalMenuFor(null);
    }
  }

  function deleteGoalWithUndo(g: CategoryGoal) {
    setGoalMenuFor(null);
    actions.deleteGoal(g.id);
    const snapshot = actions.snapshotGoalChange();
    notify("Goal deleted", "success", {
      label: "Undo",
      run: () => actions.undoGoalChange(snapshot ?? undefined),
      durationMs: 5000,
    });
  }

  function createGroup() {
    // Dedupe (review 4): an untouched "New group" is reused + renamed in place
    // instead of piling up identical groups above the button.
    const existing = findUntouchedNewGroup(data, categoryId);
    const id = existing ? existing.id : actions.addGoalGroup(categoryId, "New group");
    if (!id) return;
    if (existing && existing.collapsed === true) actions.setGoalGroupCollapsed(id, false);
    groupCancelled.current = false;
    setGroupDraft(existing ? existing.title : "New group");
    setGroupMenuFor(null);
    setConfirmDeleteFor(null);
    // Flush so the rename input mounts (and can be focused/selected/scrolled)
    // inside this same tap, even at the bottom of a long list.
    flushSync(() => setEditingGroup(id));
    focusGroupRename(id);
  }

  // Empty categories take no space (review 3): no permanent add row until the
  // category has goal content or the header "+" flow reveals it.
  if (!hasGoalContent && !addRevealed) return null;

  const menuItemClass =
    "day-press flex min-h-11 w-full items-center px-3 text-left text-[13px] text-ink hover:text-accent";

  const row = (g: CategoryGoal, i: number, isOpen: boolean, siblings: CategoryGoal[]) => {
    const destinations = groups.filter((group) => group.id !== g.groupId);
    const hasMoveOffer = !!g.groupId || destinations.length > 0;
    return (
      <div>
        <div className="flex min-h-11 items-center gap-1.5">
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
          {/* One 44px overflow target holds reorder / move / delete (review 5):
              nothing hover-only, nothing always-visible crowding the title. */}
          <button
            type="button"
            aria-label={`Goal options: ${g.title}`}
            aria-expanded={goalMenuFor === g.id}
            data-goal-menu-trigger
            onClick={() => {
              setGoalMenuFor(goalMenuFor === g.id ? null : g.id);
              setGroupMenuFor(null);
              setConfirmDeleteFor(null);
            }}
            className="day-press flex h-11 w-11 shrink-0 items-center justify-center text-[14px] text-faint hover:text-ink"
          >
            ...
          </button>
        </div>
        {goalMenuFor === g.id && (
          <div
            className="relative z-20 mb-1 ml-11 border-l border-line pl-3"
            role="menu"
            aria-label={`Goal options ${g.title}`}
            data-goal-popup
            data-popup-open="true"
          >
            {isOpen && siblings.length > 1 && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  aria-label="Move goal up"
                  disabled={i === 0}
                  onClick={() => {
                    actions.reorderGoals(reorderedIds(siblings, g.id, i - 1));
                    setGoalMenuFor(null);
                  }}
                  className={`${menuItemClass} disabled:opacity-30`}
                >
                  Move up
                </button>
                <button
                  type="button"
                  role="menuitem"
                  aria-label="Move goal down"
                  disabled={i === siblings.length - 1}
                  onClick={() => {
                    actions.reorderGoals(reorderedIds(siblings, g.id, i + 1));
                    setGoalMenuFor(null);
                  }}
                  className={`${menuItemClass} disabled:opacity-30`}
                >
                  Move down
                </button>
              </>
            )}
            {/* No Move entries at all when there is nowhere to move to (review 5). */}
            {hasMoveOffer && g.groupId && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  actions.moveGoalToGroup(g.id, null);
                  setGoalMenuFor(null);
                }}
                className={menuItemClass}
              >
                Move out of group
              </button>
            )}
            {destinations.map((group) => (
              <button
                key={group.id}
                type="button"
                role="menuitem"
                onClick={() => {
                  actions.moveGoalToGroup(g.id, group.id);
                  setGoalMenuFor(null);
                }}
                className={menuItemClass}
              >
                Move to {group.title}
              </button>
            ))}
            <button
              type="button"
              role="menuitem"
              aria-label={`Delete goal: ${g.title}`}
              onClick={() => deleteGoalWithUndo(g)}
              className={`${menuItemClass} text-rose`}
            >
              Remove
            </button>
          </div>
        )}
      </div>
    );
  };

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
          className="day-press flex min-h-11 min-w-11 shrink-0 items-center justify-center px-3 text-[12px] text-faint hover:text-ink"
        >
          Out
        </button>
      </div>
    );
  };

  return (
    <div ref={rootRef} aria-label="Goals" className="mb-1">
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

      {groups.map((group) => {
        // Date-scoped (review 7): heading progress counts exactly the tasks
        // listed below — this day's — so the counts can never lie.
        const progress = goalGroupProgress(data, group.id, displayDate);
        const expanded = isGoalGroupExpanded(group);
        const groupOpen = openGoalsInGroup(data.goals, group.id);
        const groupDone = achievedGoalsInGroup(data.goals, group.id);
        const groupTasks = tasksInGroup(data.tasks, group.id, displayDate);
        const allLinkedTasks = data.tasks.filter(
          (t) => t.goalGroupId === group.id && !t.parentId && !t.deletedAt,
        ).length;
        const showGroupDone = !!showDoneGroups[group.id];
        const isEditingThisGroup = editingGroup === group.id;
        return (
          <section
            key={group.id}
            aria-label={`Goal group ${group.title}`}
            className="mt-1 border border-line px-2"
            data-goal-group={group.id}
          >
            <div className="flex items-center gap-1">
              {isEditingThisGroup ? (
                // Rename replaces the heading in place (review 4), text selected.
                <input
                  data-group-rename={group.id}
                  value={groupDraft}
                  aria-label="Group name"
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setGroupDraft(e.target.value)}
                  onBlur={saveGroupTitle}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      groupCancelled.current = true;
                      setEditingGroup(null);
                    }
                  }}
                  className="min-h-11 min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none"
                />
              ) : (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-label={`${expanded ? "Collapse" : "Expand"} group ${group.title}: ${progress.done} of ${progress.total} done, ${progress.goalsTotal} ${
                    progress.goalsTotal === 1 ? "goal" : "goals"
                  }, ${progress.tasksTotal} ${progress.tasksTotal === 1 ? "task" : "tasks"}`}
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
                </button>
              )}
              {!isEditingThisGroup && (
                <button
                  type="button"
                  aria-label={`Group options for ${group.title}`}
                  aria-expanded={groupMenuFor === group.id}
                  data-goal-menu-trigger
                  onClick={() => {
                    setGroupMenuFor(groupMenuFor === group.id ? null : group.id);
                    setConfirmDeleteFor(null);
                    setGoalMenuFor(null);
                  }}
                  className="day-press flex h-11 w-11 shrink-0 items-center justify-center text-[14px] text-faint hover:text-ink"
                >
                  ...
                </button>
              )}
            </div>

            {!isEditingThisGroup &&
              groupMenuFor === group.id &&
              confirmDeleteFor !== group.id && (
                <div
                  className="relative z-20 border-t border-line"
                  role="menu"
                  aria-label={`Group menu ${group.title}`}
                  data-goal-popup
                  data-popup-open="true"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      groupCancelled.current = false;
                      setEditingGroup(group.id);
                      setGroupDraft(group.title);
                      setGroupMenuFor(null);
                    }}
                    className={menuItemClass}
                  >
                    Rename group
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirmDeleteFor(group.id)}
                    className={`${menuItemClass} text-rose`}
                  >
                    Delete group
                  </button>
                </div>
              )}

            {confirmDeleteFor === group.id && (
              <div
                className="relative z-20 border-t border-line py-1"
                role="alertdialog"
                aria-label={`Delete group ${group.title}?`}
                data-goal-popup
                data-popup-open="true"
              >
                <p className="px-1 py-1 text-[13px] text-muted">
                  Delete &ldquo;{group.title}&rdquo;? Keep its items (its goals move out to the main goals list
                  and its tasks stay on the main day board) or delete them with it: its goals are deleted and
                  its linked tasks{allLinkedTasks > 0 ? ` (${allLinkedTasks})` : ""} are also deleted from the
                  main day board, including subtasks and archived linked tasks.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    actions.deleteGoalGroup(group.id, "keep");
                    const snapshot = actions.snapshotGoalGroupDelete();
                    setConfirmDeleteFor(null);
                    setGroupMenuFor(null);
                    notify("Group deleted", "success", {
                      label: "Undo",
                      run: () => actions.undoDeleteGoalGroup(snapshot ?? undefined),
                      durationMs: 5000,
                    });
                  }}
                  className={menuItemClass}
                >
                  Keep items
                </button>
                <button
                  type="button"
                  role="menuitem"
                  aria-label={`Delete items in group ${group.title}`}
                  onClick={() => {
                    actions.deleteGoalGroup(group.id, "delete");
                    const snapshot = actions.snapshotGoalGroupDelete();
                    setConfirmDeleteFor(null);
                    setGroupMenuFor(null);
                    notify("Group and its items deleted", "success", {
                      label: "Undo",
                      run: () => actions.undoDeleteGoalGroup(snapshot ?? undefined),
                      durationMs: 5000,
                    });
                  }}
                  className={`${menuItemClass} text-rose`}
                >
                  Delete items
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteFor(null)}
                  className={`${menuItemClass} text-muted`}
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
                  date={displayDate}
                  onAdd={(text, kind, frozenDate) =>
                    kind === "goal"
                      ? actions.addGoal(categoryId, text, group.id)
                      : actions.addTask(frozenDate, text, categoryId, null, group.id)
                  }
                />
              </div>
            )}
          </section>
        );
      })}

      <div className="flex items-center gap-1">
        <div className="min-w-0 flex-1" data-goal-add-for={categoryId}>
          <GoalAddField
            placeholder="Add a goal"
            ariaLabel={`Add a goal to ${categoryId}`}
            date={displayDate}
            onAdd={(text) => actions.addGoal(categoryId, text)}
          />
        </div>
        <button
          type="button"
          aria-label="New goal group"
          onClick={createGroup}
          className="day-press flex min-h-11 min-w-11 shrink-0 items-center justify-center px-3 text-[12px] text-muted hover:text-ink"
        >
          + Group
        </button>
      </div>
    </div>
  );
}
