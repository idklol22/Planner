import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { createPortal } from "react-dom";
import { Archive, MoreHorizontal, Trash2 } from "lucide-react";
import { addDays } from "../domain/dates";
import { goalGroupById, groupsForCategory, canRestoreTaskLink, canUndoTaskLink } from "../domain/goals";
import type { GoalGroup, Task } from "../domain/model";
import { resolveSwipe, rubberBand, SWIPE_COMMIT_PX, SWIPE_MAX_PX } from "../domain/swipe";
import { success, tap } from "../lib/haptics";
import { MOTION_MS, usePresence, usePresenceEntered } from "../lib/motion";
import { subtaskProgress } from "../domain/tasks";
import { useStore } from "../state/store";
import { useToast } from "../state/toast";
import { useMenuKeyboard } from "./shared/popup";
import { TaskCheck } from "./TaskMark";
import { isTaskDragActive } from "./useTaskDrag";

type Armed = -1 | 0 | 1;

export function TaskRow({
  task,
  color,
  active,
  onOpen,
}: {
  task: Task;
  color: string;
  active?: boolean;
  onOpen: (id: string) => void;
}) {
  const { data, actions, getData } = useStore();
  const notify = useToast();
  const progress = subtaskProgress(data.tasks, task.id);
  // Headings (goal groups) of this task's own subject, for linking from the
  // board — the sheet's "Out" was previously the only link control, so a
  // task could leave a heading but never (re)join one from the board.
  const headings = task.categoryId ? groupsForCategory(data.goalGroups, task.categoryId) : [];
  const linkedHeading = goalGroupById(data.goalGroups, task.goalGroupId);
  const [menu, setMenu] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0 });
  // The finger moves the row through refs, not state: a pointer move writes the transform and the underlay
  // sizes straight to the DOM and never re-renders the row. Only crossing the commit line (which changes what
  // the underlay shows) is state.
  const rowRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const archiveRef = useRef<HTMLDivElement>(null);
  const deleteRef = useRef<HTMLDivElement>(null);
  /** The finger is past the commit distance: letting go now would archive (1) or delete (-1). */
  const [armed, setArmed] = useState<Armed>(0);
  const armedRef = useRef<Armed>(0);
  const shown = usePresence(menu, MOTION_MS.fast);
  const entered = usePresenceEntered(shown.mounted);
  const { close, onKeyDown } = useMenuKeyboard(menu, popover, menuButton, setMenu);
  const start = useRef<{ x: number; y: number } | null>(null);
  const axis = useRef<"x" | "y" | null>(null);
  /** The gesture moved the row sideways, so the click it may end with is not a tap. */
  const swiped = useRef(false);

  // The menu is portalled to <body>: the row keeps a translate transform for swipes,
  // which would size the fixed catcher to the row, trap the popover in the row's stacking
  // context, and let `main`'s overflow clip it. Measure the real popover before paint so the
  // right-aligned position is exact and it flips above the button when there's no room below.
  useLayoutEffect(() => {
    if (!menu) return;
    const rect = menuButton.current?.getBoundingClientRect();
    const el = popover.current;
    if (!rect || !el) return;
    const width = el.offsetWidth;
    const height = el.offsetHeight;
    const gap = 4;
    const edge = 8;
    const left = Math.max(edge, Math.min(rect.right - width, window.innerWidth - width - edge));
    const below = rect.bottom + gap;
    const top = below + height + edge <= window.innerHeight ? below : Math.max(edge, rect.top - gap - height);
    setPopoverPos({ top, left });
  }, [menu]);

  function onMenuKeyDown(e: KeyboardEvent<HTMLElement>) {
    // A closed "..." button must stay transparent to the shell's day shortcuts.
    if (!menu) return;
    e.stopPropagation();
    onKeyDown(e);
  }

  function undo(message: string) {
    // Capture this action's snapshot now: a second action before the toast is
    // tapped must not make Undo restore the wrong task.
    const snapshot = actions.snapshotTaskChange();
    notify(message, "success", {
      label: "Undo",
      run: () => actions.undoTaskChange(snapshot ?? undefined),
      durationMs: 5000,
    });
  }

  /** One "join/move to heading" entry. `from` is the heading the task is in
   *  now (null = unlinked): a linked task moves straight across instead of
   *  Remove, reopen the menu, Add. Undo only runs while the link this entry
   *  created is still the current one. */
  const headingLinkItem = (heading: GoalGroup, from: string | null) => {
    const moving = from !== null;
    return (
      <button
        key={heading.id}
        role="menuitem"
        aria-label={`${moving ? "Move" : "Add"} to heading ${heading.title}`}
        onClick={() => {
          actions.moveTaskToGoalGroup(task.id, heading.id);
          close();
          notify(`${moving ? "Moved" : "Added"} to ${heading.title}`, "success", {
            label: "Undo",
            run: () => {
              const current = getData().tasks.find((t) => t.id === task.id);
              if (canUndoTaskLink(current, heading.id)) actions.moveTaskToGoalGroup(task.id, from);
            },
            durationMs: 5000,
          });
        }}
        className="day-press flex min-h-11 w-full items-center px-3 text-left text-[13px] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
      >
        {moving ? <>Move to heading {heading.title}</> : <>Add to heading {heading.title}</>}
      </button>
    );
  };

  /** Offset of the row and the width/opacity of whichever underlay it uncovers. `dx` is rubber-banded. */
  function paintSwipe(dx: number) {
    const body = bodyRef.current;
    if (body) body.style.transform = dx ? `translateX(${dx}px)` : "";
    const width = `${Math.min(Math.abs(dx), SWIPE_MAX_PX)}px`;
    const opacity = String(Math.min(1, Math.abs(dx) / SWIPE_COMMIT_PX));
    for (const [side, el] of [
      [1, archiveRef.current],
      [-1, deleteRef.current],
    ] as const) {
      if (!el) continue;
      const on = side > 0 ? dx > 0 : dx < 0;
      el.style.width = on ? width : "0px";
      el.style.opacity = on ? opacity : "0";
    }
  }
  /** The row is under a finger: no spring while it follows. Cleared (so it springs home) when released. */
  function setFollowing(on: boolean) {
    if (on) rowRef.current?.setAttribute("data-swiping", "");
    else rowRef.current?.removeAttribute("data-swiping");
  }
  function setArmedDir(next: Armed) {
    armedRef.current = next;
    setArmed(next);
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    swiped.current = false;
    if (e.pointerType === "mouse") return;
    // The portalled "..." menu bubbles its events here through React: not part of the row.
    if (!e.currentTarget.contains(e.target as Node)) return;
    // A swipe may start anywhere else, including on the title: it fills most of the row.
    if ((e.target as Element).closest("input,textarea,select")) return;
    start.current = { x: e.clientX, y: e.clientY };
    axis.current = null;
    paintSwipe(0);
    setFollowing(true);
    // No pointer capture yet: a plain tap must still reach the button under the finger.
  }

  function cancelSwipe() {
    if (armedRef.current) setArmedDir(0);
    start.current = null;
    axis.current = null;
    setFollowing(false);
    paintSwipe(0);
  }

  function onClickCapture(e: MouseEvent<HTMLDivElement>) {
    if (!swiped.current) return;
    swiped.current = false;
    e.preventDefault();
    e.stopPropagation();
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse") return;
    // A long press became a reorder drag: the swipe stands down.
    if (isTaskDragActive()) return cancelSwipe();
    const from = start.current;
    if (!from) return;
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
      // Vertical scroll wins: let the browser take the gesture back over.
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      start.current = null;
      if (armedRef.current) setArmedDir(0);
      setFollowing(false);
      paintSwipe(0);
      return;
    }
    if (next.axis === "x") {
      e.preventDefault(); // native horizontal scroll is already blocked by touch-pan-y
      axis.current = next.axis;
      swiped.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    // 1:1 until the limit, then resistance; the commit still uses the resolver.
    paintSwipe(rubberBand(e.clientX - from.x));
    // One tick as the row crosses the commit line, and again if it is pulled back.
    const nowArmed: Armed = next.axis === "x" && Math.abs(next.dx) >= SWIPE_COMMIT_PX ? (next.dx > 0 ? 1 : -1) : 0;
    if (nowArmed !== armedRef.current) {
      const crossed = nowArmed !== 0 && armedRef.current === 0;
      setArmedDir(nowArmed);
      if (crossed) tap();
    }
  }

  function endSwipe(e: ReactPointerEvent<HTMLDivElement>) {
    if (!start.current) return;
    if (isTaskDragActive()) return cancelSwipe();
    const from = start.current;
    const locked = axis.current;
    start.current = null;
    axis.current = null;
    if (armedRef.current) setArmedDir(0);
    setFollowing(false);
    paintSwipe(0);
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
    if (resolved.action) success();
    if (resolved.action === "delete") {
      actions.deleteTask(task.id);
      undo("Task deleted");
    } else if (resolved.action === "archive") {
      actions.archiveTask(task.id);
      undo("Task archived");
    }
  }

  return (
    <div
      ref={rowRef}
      data-task-row={task.id}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endSwipe}
      onPointerCancel={cancelSwipe}
      onClickCapture={onClickCapture}
      className={`day-task-row group relative flex min-h-11 touch-pan-y items-center overflow-hidden ${
        active ? "bg-ink/[0.07]" : ""
      }`}
    >
      {/* Swipe right: Archive. Quiet: the icon grows and brightens at the commit line. */}
      <div
        aria-hidden
        ref={archiveRef}
        data-armed={armed === 1 ? "true" : "false"}
        className="swipe-underlay swipe-underlay-archive pointer-events-none absolute inset-y-0 left-0 z-0 flex items-center overflow-hidden"
        style={{ width: 0, opacity: 0 }}
      >
        <span className="swipe-label flex shrink-0 items-center gap-1.5 px-3.5 text-[12px] font-medium">
          <Archive size={16} strokeWidth={1.9} className="swipe-icon" />
          Archive
        </span>
      </div>
      {/* Swipe left: Delete. */}
      <div
        aria-hidden
        ref={deleteRef}
        data-armed={armed === -1 ? "true" : "false"}
        className="swipe-underlay swipe-underlay-delete pointer-events-none absolute inset-y-0 right-0 z-0 flex items-center justify-end overflow-hidden"
        style={{ width: 0, opacity: 0 }}
      >
        <span className="swipe-label flex shrink-0 items-center gap-1.5 px-3.5 text-[12px] font-medium">
          Delete
          <Trash2 size={16} strokeWidth={1.9} className="swipe-icon" />
        </span>
      </div>
      <div
        ref={bodyRef}
        className="day-task-body relative z-10 flex w-full min-w-0 flex-1 items-center gap-1.5"
      >
        <TaskCheck
          checked={task.done}
          color={color}
          onToggle={() => actions.toggleTask(task.id)}
          label={`Mark "${task.title}" ${task.done ? "not done" : "done"}`}
        />
        <button
          onClick={() => onOpen(task.id)}
          className="day-press flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span className="min-w-0 flex-1 truncate text-[14.5px] leading-snug">
            <span className="day-title-wrap">
              <span className={`task-title ${task.done ? "done" : ""}`}>{task.title}</span>
              <span aria-hidden className={`day-strike ${task.done ? "on" : ""}`} />
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-2.5 text-[12px] text-faint">
            {task.time && <span className="tabular-nums">{task.time}</span>}
            {progress.total > 0 && (
              <span className="tabular-nums">
                {progress.done}/{progress.total}
              </span>
            )}
            {task.deadline && <span className="text-amber">due</span>}
          </span>
        </button>
        <button
          ref={menuButton}
          data-no-drag
          onClick={() => setMenu((v) => !v)}
          onKeyDown={onMenuKeyDown}
          aria-label={`More options for ${task.title}`}
          aria-expanded={menu}
          aria-haspopup="menu"
          className={`day-press row-more flex h-11 w-11 shrink-0 items-center justify-center text-faint transition-[color,opacity] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent ${
            menu ? "is-open" : ""
          }`}
        >
          <MoreHorizontal size={16} strokeWidth={1.8} />
        </button>
        {shown.mounted &&
          createPortal(
            <>
              <button
                aria-label="Close menu"
                className={`day-backdrop fixed inset-0 z-10 cursor-default ${shown.closing ? "closing" : entered ? "" : "is-pre"}`}
                onClick={close}
                onKeyDown={onMenuKeyDown}
              />
              <div
                ref={popover}
                role="menu"
                data-popup-open="true"
                onKeyDown={onKeyDown}
                style={{ top: popoverPos.top, left: popoverPos.left }}
                className={`day-pop fixed z-20 max-h-[70dvh] w-48 origin-top-right overflow-y-auto border border-line bg-[var(--pop)] py-1 ${
                  shown.closing ? "closing" : entered ? "" : "is-pre"
                }`}
              >
                <button
                  role="menuitem"
                  onClick={() => {
                    actions.moveTaskToDay(task.id, addDays(task.date, 1));
                    close();
                  }}
                  className="day-press flex min-h-11 w-full items-center px-3 text-left text-[13px] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Move to tomorrow
                </button>
                {linkedHeading ? (
                  <button
                    role="menuitem"
                    aria-label={`Remove from heading ${linkedHeading.title}`}
                    onClick={() => {
                      const link = linkedHeading.id;
                      actions.moveTaskToGoalGroup(task.id, null);
                      close();
                      notify("Removed from heading", "success", {
                        label: "Undo",
                        run: () => {
                          const current = getData().tasks.find((t) => t.id === task.id);
                          if (canRestoreTaskLink(current, link)) {
                            actions.moveTaskToGoalGroup(task.id, link);
                          }
                        },
                        durationMs: 5000,
                      });
                    }}
                    className="day-press flex min-h-11 w-full items-center px-3 text-left text-[13px] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    Remove from heading
                  </button>
                ) : null}
                {headings
                  .filter((heading) => heading.id !== linkedHeading?.id)
                  .map((heading) => headingLinkItem(heading, linkedHeading?.id ?? null))}
                <button
                  role="menuitem"
                  onClick={() => {
                    actions.archiveTask(task.id);
                    undo("Task archived");
                    close();
                  }}
                  className="day-press flex min-h-11 w-full items-center px-3 text-left text-[13px] hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Archive
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    actions.deleteTask(task.id);
                    undo("Task deleted");
                    close();
                  }}
                  className="day-press flex min-h-11 w-full items-center px-3 text-left text-[13px] text-rose focus-visible:ring-2 focus-visible:ring-accent"
                >
                  Delete
                </button>
              </div>
            </>,
            document.body,
          )}
      </div>
    </div>
  );
}
