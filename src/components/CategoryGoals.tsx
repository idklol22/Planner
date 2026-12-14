import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal, flushSync } from "react-dom";
import { ChevronLeft } from "lucide-react";
import { todayISO, type ISODate } from "../domain/dates";
import {
  achievedGoals,
  achievedGoalsInGroup,
  findUntouchedNewGroup,
  goalChipsForCategory,
  goalGroupById,
  goalGroupProgress,
  groupsForCategory,
  openGoals,
  openGoalsInGroup,
  reorderedIds,
  standaloneGoalProgress,
  tasksInGroup,
  type GoalChip,
  type GoalChipTarget,
} from "../domain/goals";
import type { CategoryGoal, GoalGroup } from "../domain/model";
import { activeCategories } from "../domain/tasks";
import { MOTION_MS, usePresence, usePresenceEntered, useSheetDrag } from "../lib/motion";
import { useFlipRows } from "../motion/dayMotion";
import { useOutsideBlur } from "../lib/outsideBlur";
import { useStore } from "../state/store";
import { useToast } from "../state/toast";
import { Collapse } from "./Collapse";
import { GoalAddField } from "./GoalAddField";
import { useListExit } from "./listExit";
import { useDialogFocus } from "./shared/dialogFocus";
import { TaskCheck, TaskMark } from "./TaskMark";

/** Hold a chip this long for its rename/delete menu (GR-01). */
const CHIP_LONG_PRESS_MS = 500;

/** The day-view chip id a target's button carries (`data-goal-chip`). */
function chipIdForTarget(target: GoalChipTarget): string {
  return target.kind === "standalone" ? `standalone:${target.categoryId}` : target.groupId;
}

/**
 * Goals of one category as chips (GR-01): the day view shows one compact
 * chip per subject/heading — the category's standalone goals, then each
 * heading (GG-01) — never a row per goal. Tapping a chip opens a bottom sheet
 * with that bucket's goals (and, for the subject chip, its headings and their
 * day tasks): tick, one-tap add, edit, reorder, move between subjects,
 * delete with undo. A "+" chip creates a new heading; long-pressing a chip
 * offers rename / delete (headings ask keep-items vs delete-items first;
 * the subject chip asks before archiving the subject, goals kept).
 *
 * Review fixes carried over: there is exactly ONE goal-adding path — the
 * persistent `GoalAddField` in the sheet. The header "Add goal" item opens
 * the subject sheet and focuses that field instead. Empty categories render
 * nothing until then, so they take no screen space.
 */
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
  /** Increment (from DayView's header "Add goal") to open the subject sheet
   *  and focus its add field in one tap. Monotonic; repeats re-focus. */
  focusAddSignal?: number;
  onOpenTask?: (id: string) => void;
}) {
  const { data, actions } = useStore();
  const notify = useToast();
  const rootRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const displayDate = date ?? todayISO();
  const [showDone, setShowDone] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [editingGroup, setEditingGroup] = useState<string | null>(null);
  const [groupDraft, setGroupDraft] = useState("");
  const [editingSubject, setEditingSubject] = useState(false);
  const [subjectDraft, setSubjectDraft] = useState("");
  useOutsideBlur(!!editing || !!editingGroup || editingSubject);
  const editValue = useRef("");
  const editCancelled = useRef(false);
  const subjectCancelled = useRef(false);
  const [goalMenuFor, setGoalMenuFor] = useState<string | null>(null);
  const [groupMenuFor, setGroupMenuFor] = useState<string | null>(null);
  const [confirmDeleteFor, setConfirmDeleteFor] = useState<string | null>(null);
  const groupCancelled = useRef(false);
  const [showDoneGroups, setShowDoneGroups] = useState<Record<string, boolean>>({});
  const [addRevealed, setAddRevealed] = useState(false);
  const pendingFocusAdd = useRef(false);
  const prevFocusSignal = useRef(focusAddSignal);
  const [sheetTarget, setSheetTarget] = useState<GoalChipTarget | null>(null);
  const [shownSheet, setShownSheet] = useState<GoalChipTarget | null>(null);
  const sheetPresence = usePresence(!!sheetTarget, MOTION_MS.sheet);
  if (sheetTarget && sheetTarget !== shownSheet) setShownSheet(sheetTarget);
  const sheetBackdropRef = useRef<HTMLButtonElement>(null);
  const sheetEntered = usePresenceEntered(sheetPresence.mounted);
  const sheetDrag = useSheetDrag(sheetRef, {
    onClose: closeSheet,
    disabled: sheetPresence.closing,
    backdropRef: sheetBackdropRef,
  });
  const [chipMenuFor, setChipMenuFor] = useState<GoalChipTarget | null>(null);
  const [confirmDeleteSubject, setConfirmDeleteSubject] = useState(false);
  const pressTimer = useRef<number | null>(null);
  const pressFired = useRef(false);
  // Day-view chip popover (review 3): portalled like CategoryHeader's menu,
  // anchored to its chip button and flipped above the chip when cramped.
  const chipRefs = useRef(new Map<string, HTMLButtonElement>());
  const chipPopRef = useRef<HTMLDivElement>(null);
  const [chipPopPos, setChipPopPos] = useState({ top: 0, left: 0, above: false });
  const chipPopAnchoredConfirm =
    !!confirmDeleteFor && !(sheetTarget?.kind === "group" && sheetTarget.groupId === confirmDeleteFor);
  const chipPopOpen = !sheetTarget && (!!chipMenuFor || chipPopAnchoredConfirm);
  // Keep the chip popover mounted through its exit (MO-01) with a snapshot of
  // the menu/confirm it was showing, so closing fades the real content out
  // instead of snapping to an empty shell or vanishing at once.
  const chipPopPresence = usePresence(chipPopOpen, MOTION_MS.fast);
  const chipPopEntered = usePresenceEntered(chipPopPresence.mounted);
  const [shownChipMenu, setShownChipMenu] = useState<GoalChipTarget | null>(null);
  if (chipMenuFor && chipMenuFor !== shownChipMenu) setShownChipMenu(chipMenuFor);
  const [shownConfirmFor, setShownConfirmFor] = useState<string | null>(null);
  if (confirmDeleteFor && confirmDeleteFor !== shownConfirmFor) setShownConfirmFor(confirmDeleteFor);
  const [shownConfirmSubject, setShownConfirmSubject] = useState(false);
  if (confirmDeleteSubject && !shownConfirmSubject) setShownConfirmSubject(true);
  const effChipMenu = chipMenuFor ?? shownChipMenu;
  const effConfirmFor = confirmDeleteFor ?? shownConfirmFor;
  const effConfirmSubject = confirmDeleteSubject || shownConfirmSubject;
  // Once the exit has fully unmounted the popover, drop the snapshots so the
  // next open starts from live state only.
  if (!chipPopPresence.mounted) {
    if (shownChipMenu) setShownChipMenu(null);
    if (shownConfirmFor) setShownConfirmFor(null);
    if (shownConfirmSubject) setShownConfirmSubject(false);
  }
  useLayoutEffect(() => {
    if (!chipPopOpen) return;
    const place = () => {
      const anchorId = chipMenuFor ? chipIdForTarget(chipMenuFor) : confirmDeleteFor;
      const rect = anchorId ? chipRefs.current.get(anchorId)?.getBoundingClientRect() : undefined;
      const el = chipPopRef.current;
      if (!rect || !el) return;
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      const gap = 4;
      const edge = 8;
      const below = rect.bottom + gap;
      const above = rect.top - gap - height;
      const flip = below + height + edge > window.innerHeight && above >= edge;
      setChipPopPos({
        top: flip ? above : Math.max(edge, Math.min(below, window.innerHeight - height - edge)),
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
  }, [chipPopOpen, chipMenuFor, confirmDeleteFor, confirmDeleteSubject, editingSubject]);
  // The sheet reuses one element and one body scroller for both views
  // (subject <-> heading). The view is keyed (see GoalSheetView) so a swap
  // remounts the header and body; this puts the new body at the top, so
  // opening a heading from a scrolled subject sheet (or Back) never lands
  // mid-scroll.
  const sheetViewKey =
    shownSheet?.kind === "group" ? `group:${shownSheet.groupId}` : shownSheet ? "subject" : "";
  const sheetBodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const body = sheetBodyRef.current;
    if (body) body.scrollTop = 0;
  }, [sheetViewKey]);
  // Trap Tab in the sheet and return focus to the chip that opened it. Focus
  // lands on the sheet container itself (review 4), not the first control.
  useDialogFocus(!!shownSheet && !sheetPresence.closing, sheetRef, sheetRef);

  const category = data.categories.find((c) => c.id === categoryId && !c.deletedAt);
  const categoryName = category?.name ?? "Goals";
  const open = openGoals(data.goals, categoryId);
  const done = achievedGoals(data.goals, categoryId);
  const groups = groupsForCategory(data.goalGroups, categoryId);
  const chips = goalChipsForCategory(data, categoryId, displayDate);
  const hasGoalContent = open.length > 0 || done.length > 0 || groups.length > 0;
  // Goal rows glide (FLIP) when reordered or moved between open/achieved.
  const flip = useFlipRows([
    ...open.map((g) => g.id),
    ...done.map((g) => g.id),
    ...groups.flatMap((group) => [
      ...openGoalsInGroup(data.goals, group.id).map((g) => g.id),
      ...achievedGoalsInGroup(data.goals, group.id).map((g) => g.id),
    ]),
  ]);

  const anyPopupOpen =
    !!goalMenuFor || !!groupMenuFor || !!confirmDeleteFor || !!chipMenuFor || confirmDeleteSubject;
  const closeAllPopups = useCallback(() => {
    setGoalMenuFor(null);
    setGroupMenuFor(null);
    setConfirmDeleteFor(null);
    setChipMenuFor(null);
    setConfirmDeleteSubject(false);
  }, []);

  // Outside-tap dismissal for every goal/group popup. A capture pointerdown
  // outside any popup (and not on a popup trigger, whose click toggles)
  // closes them before the tap reaches anything else.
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

  // Escape closes the topmost popup only: confirms, then chip menu, then
  // group menu, then goal menu. The sheet itself closes on the next Escape.
  useEffect(() => {
    if (!anyPopupOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (confirmDeleteSubject) setConfirmDeleteSubject(false);
      else if (confirmDeleteFor) setConfirmDeleteFor(null);
      else if (chipMenuFor) setChipMenuFor(null);
      else if (groupMenuFor) setGroupMenuFor(null);
      else setGoalMenuFor(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [anyPopupOpen, confirmDeleteFor, chipMenuFor, groupMenuFor, confirmDeleteSubject]);

  // Escape closes the sheet once no popup owns it. While an input in the
  // sheet has focus the input handles Escape itself (cancel edit / draft).
  useEffect(() => {
    if (!shownSheet) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || anyPopupOpen) return;
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && sheetRef.current?.contains(active)) return;
      e.preventDefault();
      closeSheet();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [shownSheet, anyPopupOpen, editing, hasGoalContent]);

  // Header "Add goal" (focusAddSignal): open the subject sheet and focus its
  // persistent add field. Declared after useDialogFocus so the field wins
  // the initial focus when both effects run on open.
  useEffect(() => {
    if (focusAddSignal === prevFocusSignal.current) return;
    prevFocusSignal.current = focusAddSignal;
    if (!focusAddSignal) return;
    pendingFocusAdd.current = true;
    setAddRevealed(true);
    setSheetTarget({ kind: "standalone", categoryId });
  }, [focusAddSignal, categoryId]);

  useEffect(() => {
    if (!pendingFocusAdd.current || !sheetTarget) return;
    const input = sheetRef.current?.querySelector<HTMLInputElement>(
      `[data-goal-add-for="${CSS.escape(categoryId)}"] input`,
    );
    if (input) {
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: "center", inline: "nearest" });
      pendingFocusAdd.current = false;
    }
  }, [sheetTarget, categoryId]);

  // Rename input: focus, select its text, scroll into view whenever editing starts.
  useLayoutEffect(() => {
    if (!editingGroup) return;
    focusGroupRename(editingGroup);
  }, [editingGroup]);

  // A pending long-press must not fire after the row is gone.
  useEffect(
    () => () => {
      if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
    },
    [],
  );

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

  function saveSubjectName() {
    if (subjectCancelled.current) {
      subjectCancelled.current = false;
      setEditingSubject(false);
      return;
    }
    const text = subjectDraft.trim();
    if (text) actions.updateCategory(categoryId, { name: text });
    setEditingSubject(false);
  }

  function openSheet(target: GoalChipTarget) {
    setChipMenuFor(null);
    setConfirmDeleteFor(null);
    setConfirmDeleteSubject(false);
    setEditing(null);
    setEditingGroup(null);
    setEditingSubject(false);
    setSheetTarget(target);
  }

  function closeSheet() {
    if (editing) saveEdit();
    setSheetTarget(null);
    setGoalMenuFor(null);
    setGroupMenuFor(null);
    setConfirmDeleteFor(null);
    setConfirmDeleteSubject(false);
    setEditingGroup(null);
    setEditingSubject(false);
    if (!hasGoalContent) setAddRevealed(false);
  }

  /** Heading sheet -> subject sheet (review 1): a heading row inside the
   *  subject sheet navigates here, so Back returns to the standalone sheet
   *  instead of forcing Close + reopen. Saves any in-progress edit first
   *  and lands focus on the sheet container. */
  function backToSubjectSheet() {
    if (editing) saveEdit();
    if (editingGroup && sheetTarget?.kind === "group" && editingGroup === sheetTarget.groupId) {
      saveGroupTitle();
    }
    flushSync(() => {
      setSheetTarget({ kind: "standalone", categoryId });
      setGoalMenuFor(null);
      setGroupMenuFor(null);
      setConfirmDeleteFor(null);
      setConfirmDeleteSubject(false);
      setEditingGroup(null);
      setEditingSubject(false);
    });
    sheetRef.current?.focus({ preventScroll: true });
  }

  /** Delete the subject chip (review 2): archive the subject so its goals
   *  and headings are preserved for restore, mirroring the header Archive
   *  flow in DayView (archive + Undo toast). */
  function deleteSubjectWithUndo() {
    actions.archiveCategory(categoryId, true);
    setConfirmDeleteSubject(false);
    setChipMenuFor(null);
    closeSheet();
    notify("Subject archived", "success", {
      label: "Undo",
      onClick: () => actions.archiveCategory(categoryId, false),
      durationMs: 5000,
    });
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

  /** Create (or reuse the untouched) "New heading" heading, then open its
   *  sheet in rename mode so it can be named in the same visit. */
  function createGroup() {
    const existing = findUntouchedNewGroup(data, categoryId);
    const id = existing ? existing.id : actions.addGoalGroup(categoryId, "New heading");
    if (!id) return;
    groupCancelled.current = false;
    setGroupDraft(existing ? existing.title : "New heading");
    setChipMenuFor(null);
    setConfirmDeleteFor(null);
    flushSync(() => {
      setEditingGroup(id);
      setSheetTarget({ kind: "group", categoryId, groupId: id });
    });
    focusGroupRename(id);
  }

  function renameGroupInSheet(group: GoalGroup) {
    groupCancelled.current = false;
    setGroupDraft(group.title);
    setChipMenuFor(null);
    setGroupMenuFor(null);
    flushSync(() => {
      setEditingGroup(group.id);
      setSheetTarget({ kind: "group", categoryId, groupId: group.id });
    });
    focusGroupRename(group.id);
  }

  // Long-press on a chip: hold still for CHIP_LONG_PRESS_MS, then the chip's
  // rename/delete menu opens and the tap that ends the press must not also
  // open the sheet (pressFired). A short tap is a plain open.
  function startChipPress(target: GoalChipTarget) {
    pressFired.current = false;
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
    pressTimer.current = window.setTimeout(() => {
      pressTimer.current = null;
      pressFired.current = true;
      setConfirmDeleteFor(null);
      setConfirmDeleteSubject(false);
      setEditingSubject(false);
      setChipMenuFor(target);
    }, CHIP_LONG_PRESS_MS);
  }

  function cancelChipPress() {
    if (pressTimer.current !== null) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  }

  // Empty categories take no space: no chip row until the category has goal
  // content or the header "Add goal" flow reveals it. An open (or closing)
  // sheet always keeps the component mounted.
  if (!hasGoalContent && !addRevealed && !sheetPresence.mounted) return null;

  const menuItemClass =
    "day-press flex min-h-11 w-full items-center px-3 text-left text-[13px] text-ink hover:text-accent";

  const row = (g: CategoryGoal, i: number, isOpen: boolean, siblings: CategoryGoal[]) => {
    const destinations = groups.filter((group) => group.id !== g.groupId);
    const otherSubjects = activeCategories(data.categories).filter((c) => c.id !== g.categoryId);
    const otherGroups = otherSubjects.flatMap((cat) =>
      groupsForCategory(data.goalGroups, cat.id).map((group) => ({ group, cat })),
    );
    const hasMoveOffer = !!g.groupId || destinations.length > 0 || otherSubjects.length > 0;
    return (
      <div ref={flip(g.id)} className="animate-fade">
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
          {/* One 44px overflow target holds reorder / move / delete:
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
              setConfirmDeleteSubject(false);
              setChipMenuFor(null);
            }}
            className="day-press flex h-11 w-11 shrink-0 items-center justify-center text-[14px] text-faint hover:text-ink"
          >
            ...
          </button>
        </div>
        <Collapse open={goalMenuFor === g.id}>
          <div
            className={`relative z-20 mb-1 ml-11 max-h-64 overflow-y-auto border-l border-line pl-3 ${goalMenuFor === g.id ? "" : "closing"}`}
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
            {/* No Move entries at all when there is nowhere to move to. */}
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
                Move out of heading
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
            {otherSubjects.map((cat) => (
              <button
                key={cat.id}
                type="button"
                role="menuitem"
                aria-label={`Move goal to ${cat.name}`}
                onClick={() => {
                  actions.moveGoalToSubject(g.id, cat.id, null);
                  setGoalMenuFor(null);
                }}
                className={menuItemClass}
              >
                Move to {cat.name} goals
              </button>
            ))}
            {otherGroups.map(({ group, cat }) => (
              <button
                key={group.id}
                type="button"
                role="menuitem"
                aria-label={`Move goal to ${group.title} in ${cat.name}`}
                onClick={() => {
                  actions.moveGoalToSubject(g.id, cat.id, group.id);
                  setGoalMenuFor(null);
                }}
                className={menuItemClass}
              >
                Move to {group.title} ({cat.name})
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
        </Collapse>
      </div>
    );
  };

  const taskRow = (taskId: string) => {
    const task = data.tasks.find((t) => t.id === taskId);
    if (!task) return null;
    return (
      <div key={task.id} className="animate-fade flex min-h-11 items-center gap-1.5">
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
          aria-label={`Remove task from heading: ${task.title}`}
          onClick={() => actions.moveTaskToGoalGroup(task.id, null)}
          className="day-press flex min-h-11 min-w-11 shrink-0 items-center justify-center px-3 text-[12px] text-faint hover:text-ink"
        >
          Out
        </button>
      </div>
    );
  };

  /** Open goals, then (behind a toggle) achieved goals of one bucket. */
  const goalList = (
    openList: CategoryGoal[],
    doneList: CategoryGoal[],
    showDone: boolean,
    onToggleDone: () => void,
  ) => (
    <>
      {/* Both buckets always render their slot component, even when empty, so
          the last removed row can finish its exit before it leaves the tree. */}
      <GoalRows
        goals={openList}
        render={(g) => row(g, openList.findIndex((item) => item.id === g.id), true, openList)}
      />
      {doneList.length > 0 && (
        <button
          type="button"
          aria-expanded={showDone}
          onClick={onToggleDone}
          className="day-press min-h-11 text-[12px] text-muted hover:text-ink"
        >
          {showDone ? "Hide" : "Show"} achieved ({doneList.length})
        </button>
      )}
      <Collapse open={showDone}>
        <GoalRows
          goals={doneList}
          render={(g) => row(g, doneList.findIndex((item) => item.id === g.id), false, doneList)}
        />
      </Collapse>
    </>
  );

  /** One heading's goals, day tasks and add field, as shown inside the
   *  subject sheet. Date-scoped: heading progress counts exactly the tasks
   *  listed below — this day's — so the counts can never lie. */
  const groupSection = (group: GoalGroup) => {
    const progress = goalGroupProgress(data, group.id, displayDate);
    const groupOpen = openGoalsInGroup(data.goals, group.id);
    const groupDone = achievedGoalsInGroup(data.goals, group.id);
    const groupTasks = tasksInGroup(data.tasks, group.id, displayDate);
    const showGroupDone = !!showDoneGroups[group.id];
    return (
      <section
        key={group.id}
        aria-label={`Goal heading ${group.title}`}
        className="mt-4 border-t border-line pt-1"
        data-goal-group={group.id}
      >
        <button
          type="button"
          aria-label={`Open heading ${group.title}: ${progress.done} of ${progress.total} done`}
          onClick={() => openSheet({ kind: "group", categoryId, groupId: group.id })}
          className="day-press flex min-h-11 w-full items-center gap-2 text-left"
        >
          <span className="min-w-0 truncate text-[13px] font-semibold text-ink">{group.title}</span>
          <span className="shrink-0 text-[12px] tabular-nums text-faint">
            {progress.done}/{progress.total}
          </span>
        </button>
        {goalList(groupOpen, groupDone, showGroupDone, () =>
          setShowDoneGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] })),
        )}
        {groupTasks.length > 0 && (
          <>
            <p className="px-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">Tasks</p>
            <ul>{groupTasks.map((t) => <li key={t.id}>{taskRow(t.id)}</li>)}</ul>
          </>
        )}
        <GoalAddField
          placeholder="Add to heading"
          ariaLabel={`Add to heading ${group.title}`}
          showKindToggle
          date={displayDate}
          onAdd={(text, kind, frozenDate) =>
            kind === "goal"
              ? actions.addGoal(categoryId, text, group.id)
              : actions.addTask(frozenDate, text, categoryId, null, group.id)
          }
        />
      </section>
    );
  };

  /** Keep-items vs delete-items confirmation for a heading deletion, with
   *  the board consequences spelled out. Shared by the chip menu on the day
   *  view and the heading menu inside its sheet. */
  function groupDeleteConfirm(group: GoalGroup) {
    const allLinkedTasks = data.tasks.filter(
      (t) => t.goalGroupId === group.id && !t.parentId && !t.deletedAt,
    ).length;
    return (
      <div
        className="relative z-20 border-t border-line py-1"
        role="alertdialog"
        aria-label={`Delete heading ${group.title}?`}
        data-goal-popup
        data-popup-open="true"
      >
        <p className="px-1 py-1 text-[13px] text-muted">
          Delete &ldquo;{group.title}&rdquo;? Keep its items (its goals move out to this subject&rsquo;s goals
          and its tasks stay on the main day board) or delete them with it: its goals are deleted and its
          linked tasks{allLinkedTasks > 0 ? ` (${allLinkedTasks})` : ""} are also deleted from the
          main day board, including subtasks and archived linked tasks.
        </p>
        <button
          type="button"
          onClick={() => {
            actions.deleteGoalGroup(group.id, "keep");
            const snapshot = actions.snapshotGoalGroupDelete();
            setConfirmDeleteFor(null);
            setGroupMenuFor(null);
            setChipMenuFor(null);
            if (sheetTarget?.kind === "group" && sheetTarget.groupId === group.id) setSheetTarget(null);
            notify("Heading deleted", "success", {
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
          aria-label={`Delete items in heading ${group.title}`}
          onClick={() => {
            actions.deleteGoalGroup(group.id, "delete");
            const snapshot = actions.snapshotGoalGroupDelete();
            setConfirmDeleteFor(null);
            setGroupMenuFor(null);
            setChipMenuFor(null);
            if (sheetTarget?.kind === "group" && sheetTarget.groupId === group.id) setSheetTarget(null);
            notify("Heading and its items deleted", "success", {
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
    );
  }

  /** Confirmation for deleting the subject chip (review 2): the subject is
   *  archived, never hard-deleted, so its goals and headings are kept for
   *  restore. Shared by the day-view chip popover and the subject sheet. */
  function subjectDeleteConfirm() {
    return (
      <div
        className="relative z-20 border-t border-line py-1"
        role="alertdialog"
        aria-label={`Delete subject ${categoryName}?`}
        data-goal-popup
        data-popup-open="true"
      >
        <p className="px-1 py-1 text-[13px] text-muted">
          Delete &ldquo;{categoryName}&rdquo;? The subject will be archived — its goals and headings are
          kept, and you can restore it from Archive or with Undo.
        </p>
        <button
          type="button"
          role="menuitem"
          aria-label={`Delete subject: ${categoryName}`}
          onClick={deleteSubjectWithUndo}
          className={`${menuItemClass} text-rose`}
        >
          Delete subject
        </button>
        <button
          type="button"
          onClick={() => setConfirmDeleteSubject(false)}
          className={`${menuItemClass} text-muted`}
        >
          Cancel
        </button>
      </div>
    );
  }

  const chipButton = (chip: GoalChip) => (
    <button
      key={chip.id}
      ref={(el) => {
        if (el) chipRefs.current.set(chip.id, el);
        else chipRefs.current.delete(chip.id);
      }}
      type="button"
      data-inline-add-keep-tap
      data-goal-menu-trigger
      data-goal-chip={chip.id}
      aria-haspopup="dialog"
      aria-label={`Open goals: ${chip.title}, ${chip.done} of ${chip.total} done. Long-press for options.`}
      onClick={() => {
        if (pressFired.current) {
          pressFired.current = false;
          return;
        }
        openSheet(chip.target);
      }}
      onPointerDown={() => startChipPress(chip.target)}
      onPointerUp={cancelChipPress}
      onPointerCancel={cancelChipPress}
      onPointerLeave={cancelChipPress}
      onContextMenu={(e) => {
        e.preventDefault();
        setConfirmDeleteFor(null);
        setConfirmDeleteSubject(false);
        setEditingSubject(false);
        setChipMenuFor(chip.target);
      }}
      className="day-press animate-fade flex min-h-11 min-w-11 shrink-0 select-none items-center justify-center px-1 [-webkit-touch-callout:none]"
    >
      <span className="goal-chip-pill flex items-center gap-1.5 px-2.5 text-[12px]">
        <span aria-hidden className="h-[7px] w-[7px] shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <span className="max-w-[9rem] truncate font-medium text-ink">{chip.title}</span>
        <span className="shrink-0 tabular-nums text-faint">
          {chip.done}/{chip.total}
        </span>
      </span>
    </button>
  );

  const menuGroup =
    effChipMenu?.kind === "group"
      ? (groups.find((g) => g.id === effChipMenu.groupId) ?? null)
      : null;
  const confirmGroup = effConfirmFor
    ? (groups.find((g) => g.id === effConfirmFor) ?? null)
    : null;
  // Branch key for the popover's menu↔confirm swaps: the inner wrapper fades
  // on the fast token when the branch changes instead of flashing new content.
  const chipPopBranch =
    effConfirmSubject && effChipMenu?.kind === "standalone"
      ? "subject-confirm"
      : effChipMenu?.kind === "group" && menuGroup && effConfirmFor === menuGroup.id
        ? "group-confirm"
        : effChipMenu
          ? "menu"
          : confirmGroup
            ? "confirm"
            : "empty";
  const sheetGroup =
    shownSheet?.kind === "group"
      ? (goalGroupById(data.goalGroups, shownSheet.groupId) ??
        (data.goalGroups ?? []).find((g) => g.id === shownSheet.groupId) ??
        null)
      : null;
  const sheetStandaloneDone = standaloneGoalProgress(data, categoryId);

  const sheetContent = (() => {
    if (!shownSheet || !sheetPresence.mounted) return null;
    const closing = sheetPresence.closing;
    const groupProgress = sheetGroup ? goalGroupProgress(data, sheetGroup.id, displayDate) : null;
    const title =
      shownSheet.kind === "group" ? (sheetGroup?.title ?? "Heading") : categoryName;
    return createPortal(
      <div
        className={`fixed inset-0 z-[70] flex items-end justify-center md:items-center ${
          closing ? "pointer-events-none" : ""
        }`}
      >
        <button
          ref={sheetBackdropRef}
          aria-label="Close goals"
          onPointerDown={(e) => e.preventDefault()}
          onClick={closeSheet}
          className={`panel-backdrop absolute inset-0 cursor-default bg-scrim ${closing ? "is-closing" : sheetEntered ? "" : "is-pre"}`}
        />
        <div
          ref={sheetRef}
          role="dialog"
          aria-modal="true"
          aria-label={`Goals: ${title}`}
          tabIndex={-1}
          data-goal-sheet
          data-inline-add-keep-tap
          className={`panel-sheet goal-sheet relative flex w-full max-w-[560px] flex-col overflow-hidden bg-canvas ${
            closing ? "is-closing" : sheetEntered ? "" : "is-pre"
          }`}
        >
          <div aria-hidden className="sheet-drag-handle" {...sheetDrag}>
            <span className="sheet-drag-pill" />
          </div>
          <GoalSheetView key={sheetViewKey}>
            <div className="flex shrink-0 items-center gap-1 px-5 pb-1 pt-[calc(14px+var(--safe-top))] md:pt-5">
              {shownSheet.kind === "group" && (
                <button
                  type="button"
                  aria-label={`Back to ${categoryName} goals`}
                  onClick={backToSubjectSheet}
                  className="day-press flex min-h-11 shrink-0 items-center gap-0.5 pr-1 text-[13px] text-muted hover:text-ink"
                >
                  <ChevronLeft size={18} aria-hidden />
                  Back
                </button>
              )}
              {shownSheet.kind === "group" && sheetGroup && editingGroup === sheetGroup.id ? (
                // Rename replaces the sheet title in place, text selected.
                <input
                  data-group-rename={sheetGroup.id}
                  value={groupDraft}
                  aria-label="Heading name"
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
              ) : shownSheet.kind === "standalone" && editingSubject ? (
                <input
                  autoFocus
                  value={subjectDraft}
                  aria-label="Subject name"
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setSubjectDraft(e.target.value)}
                  onBlur={saveSubjectName}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                    if (e.key === "Escape") {
                      e.stopPropagation();
                      subjectCancelled.current = true;
                      setEditingSubject(false);
                    }
                  }}
                  className="min-h-11 min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none"
                />
              ) : (
                <>
                  <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight">{title}</h2>
                  <span className="shrink-0 text-[12px] tabular-nums text-faint">
                    {shownSheet.kind === "group" && groupProgress
                      ? `${groupProgress.done}/${groupProgress.total}`
                      : `${sheetStandaloneDone.done}/${sheetStandaloneDone.total}`}
                  </span>
                </>
              )}
              {shownSheet.kind === "group" && sheetGroup && editingGroup !== sheetGroup.id && (
                <button
                  type="button"
                  aria-label={`Heading options for ${sheetGroup.title}`}
                  aria-expanded={groupMenuFor === sheetGroup.id}
                  data-goal-menu-trigger
                  onClick={() => {
                    setGroupMenuFor(groupMenuFor === sheetGroup.id ? null : sheetGroup.id);
                    setConfirmDeleteFor(null);
                    setConfirmDeleteSubject(false);
                    setGoalMenuFor(null);
                  }}
                  className="day-press flex h-11 w-11 shrink-0 items-center justify-center text-[14px] text-faint hover:text-ink"
                >
                  ...
                </button>
              )}
              {shownSheet.kind === "standalone" && !editingSubject && (
                <>
                  <button
                    type="button"
                    aria-label={`Rename subject ${categoryName}`}
                    onClick={() => {
                      subjectCancelled.current = false;
                      setSubjectDraft(categoryName);
                      setEditingSubject(true);
                    }}
                    className="day-press flex min-h-11 shrink-0 items-center px-2 text-[12px] text-muted hover:text-ink"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete subject ${categoryName}`}
                    onClick={() => setConfirmDeleteSubject(true)}
                    className="day-press flex min-h-11 shrink-0 items-center px-2 text-[12px] text-rose hover:text-ink"
                  >
                    Delete
                  </button>
                </>
              )}
              <button
                type="button"
                aria-label="Close goals"
                onClick={closeSheet}
                className="day-press flex min-h-11 shrink-0 items-center px-2 text-[13px] text-muted hover:text-ink"
              >
                Close
              </button>
            </div>

            {shownSheet.kind === "standalone" && (
              <Collapse open={confirmDeleteSubject}>
                <div className="shrink-0 px-5">{subjectDeleteConfirm()}</div>
              </Collapse>
            )}

            {shownSheet.kind === "group" && sheetGroup && confirmDeleteFor !== sheetGroup.id && (
              <Collapse open={groupMenuFor === sheetGroup.id}>
              <div
                className={`relative z-20 shrink-0 border-t border-line px-2 ${groupMenuFor === sheetGroup.id ? "" : "closing"}`}
                role="menu"
                aria-label={`Heading menu ${sheetGroup.title}`}
                data-goal-popup
                data-popup-open="true"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    groupCancelled.current = false;
                    setEditingGroup(sheetGroup.id);
                    setGroupDraft(sheetGroup.title);
                    setGroupMenuFor(null);
                  }}
                  className={menuItemClass}
                >
                  Rename heading
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setConfirmDeleteFor(sheetGroup.id)}
                  className={`${menuItemClass} text-rose`}
                >
                  Delete heading
                </button>
              </div>
              </Collapse>
            )}

            <div ref={sheetBodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(20px+var(--safe-bottom))] pt-1">
              {shownSheet.kind === "group" && sheetGroup ? (
                <>
                  <Collapse open={confirmDeleteFor === sheetGroup.id}>
                    {groupDeleteConfirm(sheetGroup)}
                  </Collapse>
                  {goalList(
                    openGoalsInGroup(data.goals, sheetGroup.id),
                    achievedGoalsInGroup(data.goals, sheetGroup.id),
                    !!showDoneGroups[sheetGroup.id],
                    () =>
                      setShowDoneGroups((prev) => ({ ...prev, [sheetGroup.id]: !prev[sheetGroup.id] })),
                  )}
                  {(() => {
                    const groupTasks = tasksInGroup(data.tasks, sheetGroup.id, displayDate);
                    return groupTasks.length > 0 ? (
                      <>
                        <p className="px-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
                          Tasks
                        </p>
                        <ul>{groupTasks.map((t) => <li key={t.id}>{taskRow(t.id)}</li>)}</ul>
                      </>
                    ) : null;
                  })()}
                  <GoalAddField
                    placeholder="Add to heading"
                    ariaLabel={`Add to heading ${sheetGroup.title}`}
                    showKindToggle
                    date={displayDate}
                    onAdd={(text, kind, frozenDate) =>
                      kind === "goal"
                        ? actions.addGoal(categoryId, text, sheetGroup.id)
                        : actions.addTask(frozenDate, text, categoryId, null, sheetGroup.id)
                    }
                  />
                </>
              ) : (
                <>
                  {goalList(open, done, showDone, () => setShowDone((v) => !v))}
                  {open.length === 0 && done.length === 0 && (
                    <p className="px-1 py-2 text-[13px] text-muted">No goals yet. Add the first one below.</p>
                  )}
                  <div data-goal-add-for={categoryId}>
                    <GoalAddField
                      placeholder="Add a goal"
                      ariaLabel={`Add a goal to ${categoryName}`}
                      date={displayDate}
                      onAdd={(text) => actions.addGoal(categoryId, text)}
                    />
                  </div>
                  {groups.map((group) => groupSection(group))}
                  <button
                    type="button"
                    onClick={createGroup}
                    className="day-press mt-2 flex min-h-11 w-full items-center px-1 text-left text-[13px] text-muted hover:text-ink"
                  >
                    + New heading
                  </button>
                </>
              )}
            </div>
          </GoalSheetView>
        </div>
      </div>,
      document.body,
    );
  })();

  return (
    <>
      <div ref={rootRef} aria-label="Goals" className="mb-1" data-goal-chips={categoryId}>
        <div className="flex flex-wrap items-center gap-1">
          <ChipRows chips={chips} render={chipButton} />
          <button
            type="button"
            aria-label="New heading"
            data-inline-add-keep-tap
            onClick={createGroup}
            className="day-press flex min-h-11 min-w-11 shrink-0 items-center justify-center px-1"
          >
            <span className="goal-chip-pill flex w-8 items-center justify-center text-[16px] leading-none text-muted">
              +
            </span>
          </button>
        </div>
      </div>

      {/* Chip long-press menu + heading/subject delete confirms (review 3):
          portalled out of the flow like CategoryHeader's menu, anchored to
          the chip and flipped above it when the viewport is cramped, so
          they never push the category's tasks down or fall below the fold. */}
      {chipPopPresence.mounted &&
        createPortal(
          <>
            <button
              aria-label="Close goals menu"
              className={`day-backdrop fixed inset-0 z-10 cursor-default ${chipPopPresence.closing ? "closing" : chipPopEntered ? "" : "is-pre"}`}
              onClick={closeAllPopups}
            />
            <div
              ref={chipPopRef}
              data-chip-popover="true"
              style={{ top: chipPopPos.top, left: chipPopPos.left }}
              data-goal-popup
              data-popup-open="true"
              className={`day-pop fixed z-20 max-h-[70dvh] w-64 max-w-[calc(100vw-16px)] overflow-y-auto border border-line bg-[var(--pop)] py-1 ${
                chipPopPos.above ? "origin-bottom-left" : "origin-top-left"
              } ${chipPopPresence.closing ? "closing" : chipPopEntered ? "" : "is-pre"}`}
            >
              <div key={chipPopBranch} className="animate-fade">
              {effConfirmSubject && effChipMenu?.kind === "standalone" ? (
                subjectDeleteConfirm()
              ) : effChipMenu?.kind === "group" && menuGroup && effConfirmFor === menuGroup.id ? (
                groupDeleteConfirm(menuGroup)
              ) : effChipMenu?.kind === "group" && menuGroup ? (
                <div role="menu" aria-label={`Options for ${menuGroup.title}`}>
                  <p className="px-3 py-1 text-[12px] font-semibold text-faint">{menuGroup.title}</p>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => renameGroupInSheet(menuGroup)}
                    className={menuItemClass}
                  >
                    Rename heading
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => setConfirmDeleteFor(menuGroup.id)}
                    className={`${menuItemClass} text-rose`}
                  >
                    Delete heading
                  </button>
                </div>
              ) : effChipMenu?.kind === "standalone" ? (
                <div role="menu" aria-label={`Options for ${categoryName}`}>
                  <p className="px-3 py-1 text-[12px] font-semibold text-faint">{categoryName}</p>
                  {editingSubject ? (
                    <input
                      autoFocus
                      value={subjectDraft}
                      aria-label="Subject name"
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setSubjectDraft(e.target.value)}
                      onBlur={saveSubjectName}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.currentTarget.blur();
                        }
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          subjectCancelled.current = true;
                          setEditingSubject(false);
                        }
                      }}
                      className="min-h-11 w-full bg-transparent px-3 text-[16px] text-ink outline-none"
                    />
                  ) : (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          subjectCancelled.current = false;
                          setSubjectDraft(categoryName);
                          setEditingSubject(true);
                        }}
                        className={menuItemClass}
                      >
                        Rename subject
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        aria-label={`Delete subject ${categoryName}`}
                        onClick={() => setConfirmDeleteSubject(true)}
                        className={`${menuItemClass} text-rose`}
                      >
                        Delete subject
                      </button>
                    </>
                  )}
                </div>
              ) : confirmGroup ? (
                groupDeleteConfirm(confirmGroup)
              ) : null}
              </div>
            </div>
          </>,
          document.body,
        )}
      {sheetContent}
    </>
  );
}

/** Goal rows with one presence slot each (MO-01): a removed goal keeps its row
 *  mounted while the slot collapses 1fr→0fr and fades, then drops it. Kept as a
 *  component so each bucket (subject, heading) owns its own exit state. */
function GoalRows({ goals, render }: { goals: CategoryGoal[]; render: (goal: CategoryGoal) => ReactNode }) {
  const rows = useListExit(goals);
  return (
    <ul>
      {rows.map(({ item: goal, exiting, entering }) => (
        <li key={goal.id} className={`row-shell ${exiting ? "is-exiting" : ""} ${entering ? "is-pre" : ""}`}>
          {render(goal)}
        </li>
      ))}
    </ul>
  );
}

/** Chips with one presence slot each: a removed chip closes its own column
 *  (the horizontal counterpart of the row collapse) and fades before it goes. */
function ChipRows({ chips, render }: { chips: GoalChip[]; render: (chip: GoalChip) => ReactNode }) {
  const rows = useListExit(chips);
  return (
    <>
      {rows.map(({ item: chip, exiting, entering }) => (
        <span key={chip.id} className={`chip-slot ${exiting ? "is-exiting" : ""} ${entering ? "is-pre" : ""}`}>
          {render(chip)}
        </span>
      ))}
    </>
  );
}

/** Header + body of one sheet view (subject or heading), mounted under a key:
 *  a view swap remounts the block (so the body scroller starts at the top) and
 *  it enters from a faded offset instead of cutting over the old view. */
function GoalSheetView({ children }: { children: ReactNode }) {
  const entered = usePresenceEntered(true);
  return (
    <div className={`goal-sheet-view flex min-h-0 flex-1 flex-col ${entered ? "" : "is-pre"}`}>
      {children}
    </div>
  );
}
