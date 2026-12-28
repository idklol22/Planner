import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { isComposingKey } from "../inlineSave";
import { X } from "lucide-react";
import { filterSuggestionItems, insertOrUpdateBlockForSlashMenu } from "@blocknote/core/extensions";
import { getDefaultReactSlashMenuItems, SuggestionMenuController, useCreateBlockNote } from "@blocknote/react";
import { BlockNoteView } from "@blocknote/mantine";
import "@blocknote/mantine/style.css";
import "katex/dist/katex.min.css";
import "./task-page.css";
import { type Task } from "../../domain/model";
import { todayISO } from "../../domain/dates";
import { useEditorViewport } from "../../lib/keyboard";
import { flagMoving, MOTION_MS, prefersReducedMotion, useAfterFirstPaint, usePresence, usePresenceEntered, useSceneHold } from "../../lib/motion";
import { addPhoto, resolveFileUrl, scheduleUploads, setFileHubClient } from "../../lib/note-files";
import { useStore } from "../../state/store";
import { useSync } from "../../state/sync";
import { useToast } from "../../state/toast";
import { STYLES } from "../../theme/styles";
import { catColor, useThemeState } from "../../theme/store";
import { formatTaskDate } from "./format";
import { KeyboardBar } from "./KeyboardBar";
import { blocksToMarkdown } from "./markdown";
import { matchInlineMath, mathifyParsedBlocks } from "./math";
import { goBack, taskHref } from "./route";
import { schema, type PlannerEditor } from "./schema";
import { barSpaceForKeyboard, blockSnapshotById, pastedTaskConversions, quickAddReferenceId, quickAddTaskBlock } from "./quick-add";
import { TASK_SLASH_TITLE, taskBlockProps, taskSlashAliases } from "./slash";
import { canStartSwipeBack, shouldCommitSwipe, swipeBackProgress } from "./swipe";
import { behindAt } from "../pageSwipe";
import { PLACEHOLDER_TITLE, planSync, type BlockState, type Snapshot, type SubtaskState } from "./sync";
import { SkyCheck, SkyRound, SkyLayer, BackIcon, CalendarIcon, DotsIcon, SkySubjectIcon, PlusIcon, subjectIcon } from "../sky/SkyPrimitives";
import { SkyMoveSheet } from "../sky/SkyMoveSheet";
import { SkyTaskProperties } from "../sky/SkyTaskProperties";

type AnyBlock = { id: string; type: string; props?: Record<string, unknown>; content?: unknown; children?: AnyBlock[] };

function flatten(blocks: AnyBlock[]): AnyBlock[] {
  return blocks.flatMap((b) => [b, ...flatten(b.children ?? [])]);
}

function plainText(content: unknown): string {
  if (!Array.isArray(content)) return "";
  return content.map((n: { type: string; text?: string }) => (n.type === "text" ? (n.text ?? "") : "")).join("");
}

export function TaskPage({ taskId, closing = false }: { taskId: string; closing?: boolean }) {
  const { data } = useStore();
  const task = data.tasks.find((t) => t.id === taskId && !t.deletedAt && !t.archivedAt);
  const keyboard = useEditorViewport();
  const pageRef = useRef<HTMLDivElement>(null);

  // The editor mounts one frame after the page starts to slide: the commit that begins the push stays small
  // (the compositor keeps the slide going while BlockNote builds itself).
  const bodyReady = useAfterFirstPaint();
  useSceneHold(MOTION_MS.sheet);
  useLayoutEffect(() => {
    flagMoving(pageRef.current, MOTION_MS.sheet);
  }, []);

  // Left-edge swipe: while held, the page follows the finger one to one. The finger moves the page through
  // CSS variables written straight to the element (and to the shell underneath), so a pointer move does not
  // re-render this page; React state only records the mode (none / swiping / snapping).
  const [swipeMode, setSwipeMode] = useState<"swiping" | "snapping" | null>(null);
  const swipeStart = useRef<{ id: number; x: number; y: number; time: number; active: boolean } | null>(null);
  const snapTimer = useRef<number | undefined>(undefined);
  const shellRef = useRef<HTMLElement | null>(null);
  /** Page offset and dim, plus the shell underneath (parallax follows the page). */
  function moveSwipe(x: number, opacity: number, progress: number, motion: "drag" | "settle" | null) {
    const page = pageRef.current;
    if (page) {
      page.style.setProperty("--swipe-x", `${x}px`);
      page.style.setProperty("--swipe-opacity", String(opacity));
    }
    const shell = (shellRef.current ??= document.querySelector<HTMLElement>(".app-viewport"));
    if (!shell) return;
    if (motion) shell.dataset.taskMotion = motion;
    else delete shell.dataset.taskMotion;
    const at = behindAt(progress);
    shell.style.setProperty("--behind-x", `${at.x.toFixed(2)}%`);
    shell.style.setProperty("--behind-o", at.opacity.toFixed(3));
  }
  function endSwipeMotion() {
    const page = pageRef.current;
    page?.style.removeProperty("--swipe-x");
    page?.style.removeProperty("--swipe-opacity");
  }
  useEffect(
    () => () => {
      window.clearTimeout(snapTimer.current);
      endSwipeMotion();
    },
    [],
  );
  // Reopening during the slide-out reuses this instance (same key). Drop the
  // committed swipe offset or the page stays translated and dimmed for good.
  useEffect(() => {
    if (closing) return;
    window.clearTimeout(snapTimer.current);
    setSwipeMode(null);
    endSwipeMotion();
  }, [closing]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      // Let BlockNote's own menus and the maths input consume Escape first.
      if (document.querySelector(".bn-suggestion-menu, .mantine-Menu-dropdown")) return;
      if (e.defaultPrevented || (e.target as HTMLElement | null)?.classList?.contains("math-input")) return;
      e.preventDefault();
      goBack();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /** A gesture that did not commit settles back with the same short spring. */
  function snapBack() {
    setSwipeMode("snapping");
    moveSwipe(0, 1, 0, "settle");
    window.clearTimeout(snapTimer.current);
    snapTimer.current = window.setTimeout(
      () => {
        setSwipeMode(null);
        endSwipeMotion();
        const shell = shellRef.current;
        if (shell) {
          // Still open: rest at the covered parallax (no transition from here),
          // so a later pop starts where the push left the day.
          shell.dataset.taskMotion = "covered";
          shell.style.removeProperty("--behind-x");
          shell.style.removeProperty("--behind-o");
        }
      },
      prefersReducedMotion() ? 0 : MOTION_MS.sheet,
    );
  }

  function onSwipeDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // The photo viewer is a modal above this page; a drag on its backdrop must
    // not drag (or close) the page underneath.
    if (document.querySelector('[role="dialog"]')) return;
    if (swipeStart.current) return;
    const target = e.target as Element | null;
    const selection = window.getSelection();
    const startable = canStartSwipeBack(e.clientX, window.innerWidth, {
      selecting: !!selection && !selection.isCollapsed,
      // Text selection and the controls on the page own their own gestures.
      insideEditor: !!target?.closest?.(
        ".planner-editor, .note-editor, button, input, textarea, select, a, [contenteditable]",
      ),
    });
    if (!startable) return;
    window.clearTimeout(snapTimer.current);
    swipeStart.current = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, active: false };
  }

  function onSwipeMove(e: ReactPointerEvent<HTMLDivElement>) {
    const start = swipeStart.current;
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (!start.active && Math.abs(dx) < 6) return;
    // A selection made during the drag always wins over going back.
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed) {
      swipeStart.current = null;
      if (start.active) snapBack();
      return;
    }
    const progress = swipeBackProgress(dx, dy, window.innerWidth);
    if (!progress) {
      // Vertical: hand the gesture back to the page's own scrolling.
      swipeStart.current = null;
      if (start.active) snapBack();
      return;
    }
    if (!start.active) {
      start.active = true;
      // Lock the horizontal gesture to this element so a stray pointercancel
      // cannot leave the page half-dragged. touch-action: pan-y keeps scrolling.
      if (!e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    }
    setSwipeMode("swiping");
    moveSwipe(dx, 1 - progress * 0.12, progress, "drag");
  }

  function onSwipeCancel(e: ReactPointerEvent<HTMLDivElement>) {
    const start = swipeStart.current;
    if (start?.id !== e.pointerId) return;
    swipeStart.current = null;
    if (start.active) snapBack();
  }

  function onSwipeEnd(e: ReactPointerEvent<HTMLDivElement>) {
    const start = swipeStart.current;
    if (!start || start.id !== e.pointerId) return;
    swipeStart.current = null;
    if (!start.active) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const velocityX = dx / Math.max(1, e.timeStamp - start.time);
    if (shouldCommitSwipe(dx, dy, window.innerWidth, velocityX)) {
      // Hold the current offset: App's slide-out starts from exactly here.
      setSwipeMode("swiping");
      moveSwipe(dx, 1, swipeBackProgress(dx, dy, window.innerWidth) || 0, "drag");
      goBack();
    } else {
      snapBack();
    }
  }

  // Reserve exactly the docked bar height rendered in this keyboard state
  // (one 44px row with the keyboard down, two rows above it when up), plus
  // breathing room; the bar adds the safe area itself while down.
  const barSpace = barSpaceForKeyboard(keyboard.open);
  const pageStyle = {
    top: keyboard.top,
    paddingBottom: keyboard.open ? barSpace + keyboard.overlap : `calc(${barSpace}px + var(--safe-bottom))`,
  } as CSSProperties;
  const swipeClass = closing
    ? ""
    : swipeMode === "snapping"
      ? " is-snapping"
      : swipeMode
        ? " is-swiping"
        : "";
  // `.is-pre` parks the page off-screen for the first painted frames; removing
  // it transitions the push in. Reversing mid-flight continues from where it is.
  const entered = usePresenceEntered(true);

  const category = task ? data.categories.find((c) => c.id === task.categoryId && !c.deletedAt) : undefined;
  const tone = category ? catColor(category.color) : "var(--ui-sub)";
  const icon = subjectIcon(
    category ?? null,
    data.categories.filter((c) => !c.deletedAt).findIndex((c) => c.id === category?.id),
  );

  return (
    <div
      ref={pageRef}
      className={`task-page sky-task-page fixed inset-0 z-50 max-w-[100vw] overflow-hidden overscroll-contain bg-canvas${closing ? " task-page--closing" : entered ? "" : " is-pre"}${swipeClass}`}
      style={pageStyle}
      onPointerDown={onSwipeDown}
      onPointerMove={onSwipeMove}
      onPointerUp={onSwipeEnd}
      onPointerCancel={onSwipeCancel}
      // Keep the day page's single-key shortcuts (n, t, arrows) from firing underneath.
      onKeyDown={(e) => e.key !== "Escape" && e.nativeEvent.stopPropagation()}
    >
      <div className="sky-task-bar">
        <SkyRound label="Back to day" onClick={goBack}>
          <BackIcon />
        </SkyRound>
        {category ? (
          <button
            type="button"
            className="sky-task-subject"
            onClick={() => {
              goBack();
              window.dispatchEvent(new CustomEvent("planner:open-subject", { detail: category.id }));
            }}
          >
            <SkySubjectIcon path={icon} color={tone} />
            <span className="sky-type">{category.name}</span>
          </button>
        ) : (
          <span className="sky-type sky-muted">Inbox</span>
        )}
      </div>
      <div className="sky-task-body">
        {!bodyReady ? null : task ? (
          <TaskDocument key={task.id} task={task} keyboard={keyboard} pageRef={pageRef} closing={closing} />
        ) : (
          <div className="sky-type sky-muted" style={{ padding: 24 }}>
            This task no longer exists.
          </div>
        )}
      </div>
    </div>
  );
}

function withAfterBasic<T extends { group?: string }>(items: T[], extra: T): T[] {
  let at = -1;
  items.forEach((item, i) => item.group === "Basic blocks" && (at = i));
  const out = [...items];
  out.splice(at + 1 || out.length, 0, extra);
  return out;
}

/** Memoised so the swipe's per-frame state on the page shell never re-renders
 *  the editor (which would move the cursor). */
const TaskDocument = memo(function TaskDocument({
  task,
  keyboard,
  pageRef,
  closing,
}: {
  task: Task;
  keyboard: ReturnType<typeof useEditorViewport>;
  pageRef: RefObject<HTMLDivElement | null>;
  closing: boolean;
}) {
  const { data, actions } = useStore();
  const [title, setTitle] = useState(task.title);
  const titleRef = useRef(title);
  titleRef.current = title;
  const titleInputRef = useRef<HTMLTextAreaElement>(null);
  const commitTitleRef = useRef<() => void>(() => {});
  const editorRef = useRef<PlannerEditor | null>(null);
  const subs = useMemo(
    () => data.tasks.filter((t) => t.parentId === task.id && !t.archivedAt && !t.deletedAt),
    [data.tasks, task.id],
  );
  const [propsOpen, setPropsOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [subDraft, setSubDraft] = useState("");
  const { style } = useThemeState();
  const category = data.categories.find((c) => c.id === task.categoryId && !c.deletedAt);
  const linked = !!category?.linkedSubjectId;
  const handoff = task.note?.handoff;
  const wordCount = (task.note?.content ?? "").trim().split(/\s+/).filter(Boolean).length;

  // Always-fresh views for async callbacks.
  const subsRef = useRef(subs);
  subsRef.current = subs;
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  /** What both sides agreed on last (subtask id -> title/done). */
  const lastRef = useRef(new Map<string, Snapshot>());
  /** Changes we pushed that the store has not reflected yet. */
  const optimistic = useRef(new Map<string, SubtaskState>());
  const saveTimer = useRef<number | undefined>(undefined);
  const pendingSave = useRef<PlannerEditor | null>(null);

  const notify = useToast();
  const sync = useSync();
  const clientRef = useRef(sync.client);
  clientRef.current = sync.client;
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  // The viewer zooms from the tapped photo and zooms back on close. Keeping the
  // last target in a ref lets the image stay on screen through its exit.
  type Viewer = {
    url: string;
    blockId: string;
    rect: { left: number; top: number; width: number; height: number };
  };
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const viewerPresence = usePresence(!!viewer, MOTION_MS.base);
  const viewerEntered = usePresenceEntered(viewerPresence.mounted);
  const viewerRef = useRef<Viewer | null>(null);
  if (viewer) viewerRef.current = viewer;
  const shownViewer = viewer ?? viewerRef.current;
  const viewerImageRef = useRef<HTMLImageElement>(null);
  const [flip, setFlip] = useState<{ dx: number; dy: number; scale: number } | null>(null);

  useLayoutEffect(() => {
    if (!viewerPresence.mounted || !shownViewer || flip) return;
    if (prefersReducedMotion()) {
      setFlip({ dx: 0, dy: 0, scale: 1 });
      return;
    }
    const image = viewerImageRef.current;
    if (!image) return;
    const to = image.getBoundingClientRect();
    const from = shownViewer.rect;
    const scale = to.width > 0 ? Math.max(0.05, Math.min(1, from.width / to.width)) : 1;
    setFlip({
      dx: from.left + from.width / 2 - (to.left + to.width / 2),
      dy: from.top + from.height / 2 - (to.top + to.height / 2),
      scale,
    });
  }, [viewerPresence.mounted, shownViewer, flip]);

  const cameraInput = useRef<HTMLInputElement>(null);
  const photosInput = useRef<HTMLInputElement>(null);
  /** Block the cursor was in when a photo was chosen (the picker blurs the editor). */
  const insertAfter = useRef<string | undefined>(undefined);
  /** True once the notes have had focus, so a cursor position means something. */
  const wrote = useRef(false);
  /** Last block the cursor was in, captured on press before any blur. */
  const cursorBlockId = useRef<string | undefined>(undefined);

  useEffect(() => {
    actionsRef.current.ensureNote(task.id);
  }, [task.id]);

  // Photos upload in the background: never awaited by typing or insertion.
  useEffect(() => {
    setFileHubClient(sync.client);
    if (sync.client) scheduleUploads(sync.client);
  }, [sync.client]);
  useEffect(() => {
    if (sync.client && sync.status.lastSyncedAt) scheduleUploads(sync.client);
  }, [sync.client, sync.status.lastSyncedAt]);
  useEffect(() => {
    const onOnline = () => scheduleUploads(clientRef.current);
    window.addEventListener("online", onOnline);
    return () => window.removeEventListener("online", onOnline);
  }, []);
  useEffect(() => {
    if (!viewer) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setViewer(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [viewer]);

  const saveNoteNow = useCallback(
    (editor: PlannerEditor) => {
      const blocks = editor.document;
      actionsRef.current.updateNoteBlocks(task.id, blocks as unknown[], blocksToMarkdown(blocks));
    },
    [task.id],
  );
  const saveNoteRef = useRef(saveNoteNow);
  saveNoteRef.current = saveNoteNow;

  /** Write the pending document now, once. Backgrounding, an exit and a direct
   *  switch to another task all go through here instead of dropping the timer. */
  const flushNote = useCallback(() => {
    if (!pendingSave.current) return;
    window.clearTimeout(saveTimer.current);
    const editor = pendingSave.current;
    pendingSave.current = null;
    saveNoteRef.current(editor);
  }, []);

  const persist = useCallback(
    (editor: PlannerEditor) => {
      window.clearTimeout(saveTimer.current);
      pendingSave.current = editor;
      saveTimer.current = window.setTimeout(flushNote, 500);
    },
    [flushNote],
  );

  // Leaving the page starts a 240ms slide-out; flush at its start so the last
  // keystroke is not lost even if the unmount happens before the debounce.
  useEffect(() => {
    if (closing) flushNote();
  }, [closing, flushNote]);

  const runSync = useCallback((editor: PlannerEditor) => {
    const store = actionsRef.current;
    const view = new Map<string, SubtaskState>();
    for (const s of subsRef.current) view.set(s.id, { id: s.id, title: s.title, done: s.done, deleted: !!s.deletedAt });
    for (const [id, o] of optimistic.current) {
      const real = view.get(id);
      if (real && real.title === o.title && real.done === o.done) optimistic.current.delete(id);
      else view.set(id, o);
    }

    const blocks = flatten(editor.document as unknown as AnyBlock[]).filter((b) => b.type === "taskItem");
    const states: BlockState[] = blocks.map((b) => ({
      blockId: b.id,
      subtaskId: String(b.props?.subtaskId ?? ""),
      title: plainText(b.content),
      checked: !!b.props?.checked,
    }));
    const plan = planSync(states, [...view.values()], lastRef.current);

    for (const c of plan.create) {
      const id = store.addSubtask(task.id, c.title);
      if (!id) continue;
      optimistic.current.set(id, { id, title: c.title, done: false });
      plan.next.set(id, { title: c.title, done: false });
      editor.updateBlock(c.blockId, { type: "taskItem", props: { subtaskId: id } } as never);
    }
    for (const u of plan.toStore) {
      if (u.title !== undefined) store.updateTask(u.id, { title: u.title });
      const current = view.get(u.id);
      if (u.done !== undefined && current && current.done !== u.done) store.toggleTask(u.id);
      optimistic.current.set(u.id, {
        id: u.id,
        title: u.title ?? current?.title ?? "",
        done: u.done ?? current?.done ?? false,
      });
    }
    for (const u of plan.toBlocks) {
      const patch: Record<string, unknown> = { type: "taskItem" };
      if (u.title !== undefined) patch.content = u.title;
      if (u.checked !== undefined) patch.props = { checked: u.checked };
      editor.updateBlock(u.blockId, patch as never);
    }
    for (const id of plan.gone) store.deleteTask(id);
    if (plan.orphaned.length) editor.removeBlocks(plan.orphaned);
    lastRef.current = plan.next;
  }, [task.id]);

  const editor = useCreateBlockNote(
    {
      schema,
      initialContent: Array.isArray(task.note?.blocks) && task.note.blocks.length ? (task.note.blocks as never) : undefined,
      // Paste/drop inserts an image block itself; returning the stored ref and
      // name overwrites the browser's original file name with the photo stamp.
      uploadFile: async (file) => {
        const { ref, name } = await addPhoto(file);
        return { props: { url: ref, name } };
      },
      resolveFileUrl: (url) => resolveFileUrl(url, clientRef.current),
      placeholders: { default: "Start writing" },
      // Plain Markdown pastes become real blocks, even alongside HTML (the
      // desktop path, reused here). Bullet/checklist blocks the paste just
      // inserted become tasks, so a pasted "- [ ]" list is tickable subtasks;
      // pre-existing bullets elsewhere in the note are left alone.
      pasteHandler: ({ editor: pasteEditor, defaultPasteHandler }) => {
        // Snapshot id -> type/content first: the first pasted bullet may reuse
        // the cursor block's id, so an id-set diff alone would miss it.
        const before = blockSnapshotById(pasteEditor.document as unknown as AnyBlock[]);
        const handled = defaultPasteHandler({ prioritizeMarkdownOverHTML: true, plainTextAsMarkdown: true });
        if (handled === false) return handled;
        for (const conversion of pastedTaskConversions(before, pasteEditor.document as unknown as AnyBlock[])) {
          try {
            pasteEditor.updateBlock(conversion.blockId, {
              type: "taskItem",
              props: { subtaskId: "", checked: conversion.checked },
            } as never);
          } catch {
            // The pasted block vanished again (e.g. an image upload replaced
            // it); the paste itself already landed.
          }
        }
        return handled;
      },
    },
    [task.id],
  );
  editorRef.current = editor;

  /** Keep the active field or note caret inside the visible part of the task pane. */
  const revealCursor = useCallback(() => {
    const page = pageRef.current?.querySelector<HTMLElement>(".sky-task-scroll");
    if (!page) return;
    const active = document.activeElement;
    if (!page.contains(active)) return;

    let target: { top: number; bottom: number };
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
      target = active.getBoundingClientRect();
    } else {
      try {
        const view = editor.prosemirrorView;
        if (!view.hasFocus()) return;
        cursorBlockId.current = editor.getTextCursorPosition().block.id;
        target = view.coordsAtPos(view.state.selection.head);
      } catch {
        return;
      }
    }

    const bounds = page.getBoundingClientRect();
    const viewport = window.visualViewport;
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
    const top = Math.max(bounds.top, viewportTop) + 8;
    const bottom = Math.min(bounds.bottom, viewportBottom) - 8;
    if (bottom <= top) return;
    if (target.top < top) page.scrollTop += target.top - top;
    else if (target.bottom > bottom) page.scrollTop += target.bottom - bottom;
  }, [editor, pageRef]);

  useLayoutEffect(() => {
    if (document.activeElement?.matches("[data-subtask-input]")) revealCursor();
  }, [subs.length, revealCursor]);
  useEffect(() => editor.onSelectionChange(revealCursor), [editor, revealCursor]);
  useEffect(() => {
    const page = pageRef.current?.querySelector<HTMLElement>(".sky-task-scroll");
    if (!page) return;
    let frame = 0;
    const scheduleReveal = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(revealCursor);
    };
    const viewport = window.visualViewport;
    // The pane keeps shrinking during the keyboard transition. A single
    // measurement on keyboard-open can leave the focused line clipped.
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(scheduleReveal);
    observer?.observe(page);
    page.addEventListener("focusin", scheduleReveal);
    viewport?.addEventListener("resize", scheduleReveal);
    viewport?.addEventListener("scroll", scheduleReveal);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      page.removeEventListener("focusin", scheduleReveal);
      viewport?.removeEventListener("resize", scheduleReveal);
      viewport?.removeEventListener("scroll", scheduleReveal);
    };
  }, [pageRef, revealCursor]);

  // Seed the sync snapshot from the document as loaded, then adopt store values.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    (async () => {
      const note = task.note;
      if (note && !note.blocks?.length && note.content.trim()) {
        const parsed = await editor.tryParseMarkdownToBlocks(note.content);
        editor.replaceBlocks(editor.document, mathifyParsedBlocks(parsed as unknown[]) as never);
      }
      for (const b of flatten(editor.document as unknown as AnyBlock[])) {
        if (b.type !== "taskItem") continue;
        const sub = subsRef.current.find((s) => s.id === b.props?.subtaskId);
        if (sub) lastRef.current.set(sub.id, { title: plainText(b.content), done: !!b.props?.checked });
      }
      runSync(editor);
    })();
  }, [editor, runSync, task.note]);

  // Store -> editor: subtask edited elsewhere (e.g. in the day view).
  useEffect(() => {
    if (seeded.current) runSync(editor);
  }, [subs, editor, runSync]);

  // iOS suspends timers when the app is backgrounded or the web view is killed.
  // Save the pending document on hide/pagehide, and on unmount when a deep link
  // switches straight from one task to another (no `closing` frame in that case).
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushNote();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flushNote);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flushNote);
      flushNote();
    };
  }, [flushNote]);

  function handleChange() {
    // `$...$` -> inline math node.
    const tt = editor._tiptapEditor;
    const { from, empty, $from } = tt.state.selection;
    if (empty && $from.parent.isTextblock) {
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, "￼");
      const hit = before.endsWith("$") ? matchInlineMath(before) : null;
      if (hit) {
        tt.chain().deleteRange({ from: from - hit.length, to: from }).run();
        editor.insertInlineContent([{ type: "math", props: { latex: hit.latex } } as never, " "]);
      }
    }
    runSync(editor);
    persist(editor);
    revealCursor();
  }

  /** Insert at the remembered cursor, then put a fresh empty line there and focus it. */
  function insertImages(images: { ref: string; name: string }[]) {
    if (!images.length) return;
    const blocks = [
      ...images.map(({ ref, name }) => ({ type: "image", props: { url: ref, name } })),
      { type: "paragraph" },
    ] as never[];
    const document = editor.document as unknown as AnyBlock[];
    const last = document[document.length - 1];
    const trailing = document.length > 1 && last?.type === "paragraph" && !plainText(last.content);
    const reference =
      insertAfter.current ?? document[document.length - (trailing ? 2 : 1)]?.id;
    let inserted: AnyBlock[];
    if (reference) {
      inserted = editor.insertBlocks(blocks, reference, "after") as unknown as AnyBlock[];
    } else {
      inserted = editor.replaceBlocks(editor.document, blocks).insertedBlocks as unknown as AnyBlock[];
    }
    insertAfter.current = undefined;
    const empty = inserted[inserted.length - 1];
    if (empty) {
      editor.setTextCursorPosition(empty.id, "start");
      editor.focus();
    }
    revealCursor();
    persist(editor);
  }

  /** Remember the cursor block while the editor still has focus (on press,
   *  before a tap could blur it — the unreliable blur-first refocus on iOS). */
  function captureCursorBlockId() {
    try {
      const id = (editor.getTextCursorPosition().block as unknown as AnyBlock | undefined)?.id;
      if (id) {
        cursorBlockId.current = id;
        wrote.current = true;
      }
    } catch {
      // No live cursor (never focused): "+ Task" appends at the bottom.
    }
  }

  /** "+ Task" keeps editor focus: capturing the cursor and preventing the
   *  default on pointer/mouse down (as every KeyboardBar control does) means
   *  the keyboard never dismisses/reopens around the tap. */
  function keepFocusOnQuickAdd(event: ReactPointerEvent<HTMLButtonElement> | ReactMouseEvent<HTMLButtonElement>) {
    captureCursorBlockId();
    event.preventDefault();
  }

  /** "+ Task" quick-add: a new task line after the cursor (or at the bottom
   *  of the board when nothing was focused), focused so the keyboard names
   *  it immediately. The board sync binds it to a real subtask on change.
   *  The keyboard-inset effect re-reveals the new cursor once it arrives. */
  function addTaskLine() {
    if (!cursorBlockId.current) captureCursorBlockId();
    const cursorId = wrote.current ? cursorBlockId.current : undefined;
    const document = editor.document as unknown as AnyBlock[];
    const reference = quickAddReferenceId(document, cursorId);
    let inserted: AnyBlock[];
    if (reference) {
      inserted = editor.insertBlocks([quickAddTaskBlock()] as never[], reference, "after") as unknown as AnyBlock[];
    } else {
      inserted = editor.replaceBlocks(editor.document, [quickAddTaskBlock()] as never[])
        .insertedBlocks as unknown as AnyBlock[];
    }
    const taskBlock = inserted[0];
    if (taskBlock) {
      editor.setTextCursorPosition(taskBlock.id, "start");
      editor.focus();
    }
    revealCursor();
    persist(editor);
  }

  async function addFiles(files: FileList | null) {
    const chosen = Array.from(files ?? []);
    if (!chosen.length || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const inserted: { ref: string; name: string }[] = [];
      for (const file of chosen) {
        try {
          const { ref, name } = await addPhoto(file);
          inserted.push({ ref, name });
        } catch (error) {
          notify(error instanceof Error ? error.message : "Could not add that photo.", "error");
        }
      }
      insertImages(inserted);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  /** Remember the cursor before the native picker blurs the editor. */
  function openPicker(input: RefObject<HTMLInputElement | null>) {
    if (busyRef.current) return;
    try {
      insertAfter.current = wrote.current
        ? (editor.getTextCursorPosition().block as unknown as AnyBlock | undefined)?.id
        : undefined;
    } catch {
      insertAfter.current = undefined;
    }
    input.current?.click();
  }

  function openViewer(target: EventTarget | null) {
    if (!(target instanceof Element)) return;
    const image = target.closest("img");
    const block = image?.closest('[data-content-type="image"]');
    const blockId = block?.closest("[data-id]")?.getAttribute("data-id");
    if (!image || !blockId) return;
    const rect = image.getBoundingClientRect();
    setFlip(null);
    setViewer({
      url: image.currentSrc || image.src,
      blockId,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
    });
  }

  function removeImage() {
    if (!viewer) return;
    editor.removeBlocks([viewer.blockId]);
    setViewer(null);
    persist(editor);
  }

  const titleSaved = useRef(task.title);
  function commitTitle() {
    const clean = titleRef.current.trim();
    if (!clean) {
      titleRef.current = task.title;
      setTitle(task.title);
    } else if (clean !== task.title && clean !== titleSaved.current) {
      titleSaved.current = clean;
      actions.updateTask(task.id, { title: clean });
    }
  }
  commitTitleRef.current = commitTitle;

  // iOS does not always blur a textarea when the user taps empty space. Flush
  // the title on any outside touch, on backgrounding and on the way out; the
  // saved-value guard keeps the blur that follows from writing it twice.
  useEffect(() => {
    const flush = () => {
      const input = titleInputRef.current;
      if (document.activeElement === input) input?.blur(); // its onBlur commits
      else commitTitleRef.current();
    };
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (el?.closest?.("textarea[aria-label='Task title']")) return;
      if (document.activeElement === titleInputRef.current) flush();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      commitTitleRef.current();
    };
  }, []);

  function addSubtaskLine() {
    const value = subDraft.trim();
    if (!value) return;
    actions.addSubtask(task.id, value);
    setSubDraft("");
  }

  function removeSubtask(id: string) {
    actions.deleteTask(id);
    const snapshot = actions.snapshotTaskChange();
    notify("To-do removed", "success", { label: "Undo", run: () => actions.undoTaskChange(snapshot ?? undefined) });
  }

  function markReady() {
    actions.markNoteDone(task.id);
    notify("Note ready for LearnHarness", "success");
  }

  async function sendNote() {
    const result = await actions.sendToLearnHarness(task.id);
    notify(result.message, result.ok ? "success" : "error");
  }

  const statusLabel =
    handoff?.status === "sent"
      ? "Sent to LearnHarness"
      : handoff?.status === "ready"
        ? "Ready for LearnHarness"
        : handoff?.status === "failed"
          ? "Handoff failed"
          : "Not prepared yet";

  return (
    <>
      <div className="sky-task-doc">
        <div className="sky-window sky-task-window">
          <SkyLayer />
          <div className="sky-task-scroll">
            <div className="sky-task-head">
              <textarea
                ref={titleInputRef}
                value={title}
                rows={1}
                placeholder="Untitled"
                onChange={(e) => setTitle(e.target.value.replace(/\n/g, " "))}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (!isComposingKey(e) && e.key === "Enter") {
                    e.preventDefault();
                    commitTitle();
                    editor.focus();
                  }
                }}
                aria-label="Task title"
                data-done={task.done}
                className="sky-task-title-input"
              />
              <div className="sky-task-meta-row">
                <SkyCheck
                  done={task.done}
                  onToggle={() => actions.toggleTask(task.id)}
                  label={task.done ? "Mark task not done" : "Mark task done"}
                  size="large"
                />
                <button type="button" className="sky-date-pill" onClick={() => setMoveOpen(true)}>
                  <CalendarIcon />
                  {formatTaskDate(task.date)}
                </button>
                {task.time ? <span className="sky-type sky-muted">{task.time}</span> : null}
                <span style={{ flex: 1 }} />
                <SkyRound label="Task properties" onClick={() => setPropsOpen(true)}>
                  <DotsIcon />
                </SkyRound>
              </div>
            </div>
            <section className="sky-panel">
              <div className="sky-panel-head">
                <span className="sky-type" style={{ flex: 1 }}>To-dos</span>
                <span className="sky-type sky-muted">
                  {subs.filter((s) => s.done).length}/{subs.length}
                </span>
              </div>
              {subs.map((sub) => (
                <div key={sub.id} className="sky-row">
                  <SkyCheck
                    done={sub.done}
                    onToggle={() => actions.toggleTask(sub.id)}
                    label={`Mark ${sub.title} ${sub.done ? "not done" : "done"}`}
                  />
                  <button
                    type="button"
                    className="sky-title sky-task-title"
                    data-done={sub.done}
                    onClick={() => {
                      window.location.hash = taskHref(sub.id);
                    }}
                  >
                    {sub.title}
                  </button>
                  {sub.note ? <span className="sky-type sky-muted">note</span> : null}
                  <button type="button" className="sky-ic sky-soft" aria-label={`Remove ${sub.title}`} onClick={() => removeSubtask(sub.id)}>
                    <X size={16} />
                  </button>
                </div>
              ))}
              <div className="sky-row sky-goal-add">
                <input
                  className="sky-field"
                  data-subtask-input=""
                  enterKeyHint="next"
                  placeholder="Add a to-do"
                  aria-label="Add a to-do"
                  value={subDraft}
                  onChange={(e) => setSubDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (isComposingKey(e)) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addSubtaskLine();
                    }
                    if (e.key === "Escape" && subDraft) {
                      e.preventDefault();
                      e.stopPropagation();
                      setSubDraft("");
                    }
                  }}
                />
                <button type="button" className="sky-ic" aria-label="Add a to-do: add" disabled={!subDraft.trim()} onMouseDown={(e) => e.preventDefault()} onClick={addSubtaskLine}>
                  <PlusIcon />
                </button>
              </div>
            </section>

            <section className="sky-panel sky-writing-panel">
              <div
                className="note-editor sky-note-editor"
                onFocusCapture={() => (wrote.current = true)}
                onPointerDownCapture={(event) => {
                  if ((event.target as Element).closest?.('[data-content-type="image"] img')) event.preventDefault();
                }}
                onClickCapture={(event) => {
                  if ((event.target as Element).closest?.('[data-content-type="image"] img')) {
                    event.preventDefault();
                    event.stopPropagation();
                    openViewer(event.target);
                  }
                }}
              >
                <BlockNoteView
                  editor={editor}
                  theme={style !== "legacy" && !STYLES[style].dark ? "light" : "dark"}
                  slashMenu={false}
                  formattingToolbar={false}
                  sideMenu={false}
                  emojiPicker={false}
                  filePanel={false}
                  tableHandles={false}
                  className="planner-editor"
                  onChange={handleChange}
                >
                  <SuggestionMenuController
                    triggerCharacter="/"
                    getItems={async (query) =>
                      filterSuggestionItems(
                        withAfterBasic(getDefaultReactSlashMenuItems(editor), {
                          title: TASK_SLASH_TITLE,
                          aliases: taskSlashAliases,
                          group: "Basic blocks",
                          subtext: "A real subtask you can tick off",
                          icon: <span className="text-[13px]">&#9744;</span>,
                          onItemClick: () => {
                            const id = actionsRef.current.addSubtask(task.id, PLACEHOLDER_TITLE);
                            if (!id) return;
                            optimistic.current.set(id, { id, title: PLACEHOLDER_TITLE, done: false });
                            lastRef.current.set(id, { title: PLACEHOLDER_TITLE, done: false });
                            insertOrUpdateBlockForSlashMenu(editor, taskBlockProps(id) as never);
                          },
                        }),
                        query,
                      )
                    }
                  />
                </BlockNoteView>
              </div>
              <div className="quick-add-row">
                <button
                  type="button"
                  className="quick-add-task"
                  onPointerDown={keepFocusOnQuickAdd}
                  onMouseDown={keepFocusOnQuickAdd}
                  onClick={addTaskLine}
                  aria-label="Add task"
                >
                  + Task
                </button>
              </div>
              <button type="button" className="sky-photo-slot sky-type" onClick={() => openPicker(photosInput)}>
                Photo
              </button>
            </section>

            <section className="sky-panel sky-handoff-panel">
              <div className="sky-panel-head">
                <span className="sky-type" style={{ flex: 1 }}>LearnHarness</span>
                <span className="sky-type sky-muted">{wordCount} words</span>
              </div>
              <div className="sky-type sky-handoff-status">{statusLabel}</div>
              <div className="sky-handoff-actions">
                <button type="button" className="sky-chip" onClick={markReady} disabled={!linked}>
                  Mark done & prepare
                </button>
                <button
                  type="button"
                  className="sky-chip"
                  onClick={() => void sendNote()}
                  disabled={!linked || !(task.note?.content ?? "").trim()}
                >
                  Send to LearnHarness
                </button>
              </div>
              {handoff?.fileName ? <div className="sky-type sky-muted sky-handoff-file">{handoff.fileName}</div> : null}
              {handoff?.error ? <div className="sky-type sky-danger sky-handoff-file">{handoff.error}</div> : null}
              {!linked ? (
                <div className="sky-type sky-muted sky-handoff-file">
                  Link a LearnHarness subject in the subject settings to send this note.
                </div>
              ) : null}
            </section>
          </div>
        </div>
      </div>

      <SkyTaskProperties task={task} open={propsOpen} onClose={() => setPropsOpen(false)} />
      <SkyMoveSheet taskId={moveOpen ? task.id : null} today={todayISO()} onClose={() => setMoveOpen(false)} />

      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        aria-label="Take a photo"
        className="hidden"
        onChange={(event) => {
          void addFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <input
        ref={photosInput}
        type="file"
        accept="image/*"
        aria-label="Choose photos"
        className="hidden"
        onChange={(event) => {
          void addFiles(event.target.files);
          event.target.value = "";
        }}
      />
      <KeyboardBar
        editor={editor}
        keyboard={keyboard.overlap}
        expanded={keyboard.open}
        busy={busy}
        onCamera={() => openPicker(cameraInput)}
        onPhotos={() => openPicker(photosInput)}
        onAddTask={addTaskLine}
        onAddTaskStart={captureCursorBlockId}
      />

      {viewerPresence.mounted && shownViewer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Photo viewer"
          className={`photo-viewer ${viewerPresence.closing ? "is-closing" : viewerEntered ? "" : "is-pre"}`}
          onClick={() => setViewer(null)}
        >
          <button
            type="button"
            aria-label="Close photo"
            onClick={() => setViewer(null)}
            className="photo-viewer-close"
          >
            <X size={22} />
          </button>
          <img
            ref={viewerImageRef}
            src={shownViewer.url}
            alt="Note photo"
            className={`photo-viewer-image ${flip ? "is-ready" : ""}`}
            style={
              {
                "--photo-dx": `${flip?.dx ?? 0}px`,
                "--photo-dy": `${flip?.dy ?? 0}px`,
                "--photo-scale": flip?.scale ?? 1,
              } as CSSProperties
            }
            onClick={(event) => event.stopPropagation()}
          />
          <button type="button" onClick={removeImage} className="photo-viewer-remove">
            Remove
          </button>
        </div>
      )}
    </>
  );
});
