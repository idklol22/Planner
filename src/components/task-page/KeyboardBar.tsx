import { useEffect, useReducer, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import { Camera, Images, IndentDecrease, IndentIncrease, ListTodo } from "lucide-react";
import { Collapse } from "../Collapse";
import { nextHeading, toggledBlockType, type ListType } from "./formatting";
import { taskToggleUpdate } from "./quick-add";
import type { PlannerEditor } from "./schema";

type AnyBlock = { id: string; type: string; props?: Record<string, unknown> };

/** Keeps the keyboard and the text cursor where they are when a button is tapped. */
function keepFocus(event: MouseEvent | PointerEvent) {
  event.preventDefault();
}

function BarButton({
  label,
  children,
  pressed,
  disabled,
  onAction,
  onPressStart,
  className = "",
}: {
  label: string;
  children: ReactNode;
  pressed?: boolean;
  disabled?: boolean;
  onAction: () => void;
  /** Runs on pointer/mouse down, before focus can move (e.g. capturing the cursor). */
  onPressStart?: () => void;
  className?: string;
}) {
  function keepFocusOnPress(event: MouseEvent | PointerEvent) {
    onPressStart?.();
    keepFocus(event);
  }
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onMouseDown={keepFocusOnPress}
      onPointerDown={keepFocusOnPress}
      onClick={onAction}
      className={`bar-button ${className}`}
    >
      {children}
    </button>
  );
}

/**
 * The only toolbar on the note screen, docked just above the keyboard
 * (safe-area aware when the keyboard is down). While the keyboard is down
 * it collapses to the single 44px quick row — including the docked
 * "+ Task" new-line button, so adding a task is always one tap away.
 * While the keyboard is up an extra formatting row expands above it and
 * the quick row (with Done) sits adjacent to the keys. Every control keeps
 * focus in the editor so formatting never needs a second tap to bring the
 * keyboard back. Positioning follows the visualViewport inset (see
 * useEditorViewport), which both the Android and iOS shells report.
 */
export function KeyboardBar({
  editor,
  keyboard,
  expanded,
  busy,
  onCamera,
  onPhotos,
  onAddTask,
  onAddTaskStart,
}: {
  editor: PlannerEditor;
  keyboard: number;
  expanded: boolean;
  busy: boolean;
  onCamera: () => void;
  onPhotos: () => void;
  /** Docked "+ Task": insert a new task line at the cursor and focus it. */
  onAddTask: () => void;
  /** Captures the cursor block on press, before focus can move. */
  onAddTaskStart?: () => void;
}) {
  // Selection/content changes must repaint the active glyphs.
  const [, repaint] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const offSelection = editor.onSelectionChange(repaint);
    const offContent = editor.onChange(repaint);
    return () => {
      offSelection();
      offContent();
    };
  }, [editor]);

  function currentBlock(): AnyBlock | undefined {
    try {
      return editor.getTextCursorPosition().block as unknown as AnyBlock | undefined;
    } catch {
      return undefined;
    }
  }

  function activeStyles(): Record<string, unknown> {
    try {
      return editor.getActiveStyles() as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  function update(update: Record<string, unknown>) {
    const block = currentBlock();
    if (!block) return;
    editor.updateBlock(block.id, update as never);
    editor.focus();
  }

  function setList(type: ListType) {
    const next = toggledBlockType(currentBlock()?.type ?? "paragraph", type);
    update({
      type: next,
      ...(next === "checkListItem" ? { props: { checked: false } } : {}),
    });
  }

  /** One tap turns the current line into a real (subtask-bound) task; no-op on a task line. */
  function toggleTask() {
    const block = currentBlock();
    if (!block) return;
    const next = taskToggleUpdate(block);
    if (!next) return;
    editor.updateBlock(block.id, next as never);
    editor.focus();
  }

  function canNest(): boolean {
    try {
      return editor.canNestBlock();
    } catch {
      return false;
    }
  }

  function canUnnest(): boolean {
    try {
      return editor.canUnnestBlock();
    } catch {
      return false;
    }
  }

  function nest() {
    if (canNest()) editor.nestBlock();
    editor.focus();
  }

  function unnest() {
    if (canUnnest()) editor.unnestBlock();
    editor.focus();
  }

  const type = currentBlock()?.type ?? "paragraph";
  const level = currentBlock()?.props?.level as number | undefined;
  const styles = activeStyles();

  return (
    <div
      className="keybar-anchor"
      style={{ transform: keyboard ? `translateY(${-keyboard}px)` : undefined }}
    >
      <div className="keyboard-bar" style={{ paddingBottom: expanded ? 0 : "var(--safe-bottom)" }}>
        {/* Formatting expands above the quick row only while the keyboard is
            up; with the keyboard down the bar is the single quick row. */}
        {/* Collapsed 0fr↔1fr while the keyboard slides: the row makes room
            smoothly instead of the bar jumping 44px taller. */}
        <Collapse open={expanded}>
        <div className="keyboard-bar-row keyboard-bar-format-row">
        <BarButton
          label="Bullet list"
          pressed={type === "bulletListItem"}
          onAction={() => setList("bulletListItem")}
        >
          <span aria-hidden>&bull;</span>
        </BarButton>
        <BarButton
          label="Numbered list"
          pressed={type === "numberedListItem"}
          onAction={() => setList("numberedListItem")}
        >
          1.
        </BarButton>
        <BarButton
          label="Checklist"
          pressed={type === "checkListItem"}
          onAction={() => setList("checkListItem")}
        >
          <span aria-hidden>&#9744;&#65038;</span>
        </BarButton>
        <BarButton
          label="Bold"
          pressed={!!styles.bold}
          onAction={() => {
            editor.toggleStyles({ bold: true } as never);
            editor.focus();
          }}
          className="bar-bold"
        >
          B
        </BarButton>
        <BarButton
          label="Italic"
          pressed={!!styles.italic}
          onAction={() => {
            editor.toggleStyles({ italic: true } as never);
            editor.focus();
          }}
          className="bar-italic"
        >
          I
        </BarButton>
        <BarButton label="Camera" disabled={busy} onAction={onCamera}>
          <Camera size={18} aria-hidden />
        </BarButton>
        <BarButton label="Photos" disabled={busy} onAction={onPhotos}>
          <Images size={18} aria-hidden />
        </BarButton>
        </div>
        </Collapse>

        {/* Quick row adjacent to the keyboard (or docked at the bottom,
            safe-area aware, while the keyboard is down): the always-visible
            "+ Task" new line, then turning the current line into a task. */}
        <div className="keyboard-bar-row keyboard-bar-quick-row">
          <BarButton
            label="Add task"
            onAction={onAddTask}
            onPressStart={onAddTaskStart}
            className="bar-quick-button bar-add-task"
          >
            <span className="bar-button-label">+ Task</span>
            <span className="bar-button-icon-only" aria-hidden>
              +
            </span>
          </BarButton>
          <BarButton
            label="Task"
            pressed={type === "taskItem"}
            disabled={type === "taskItem"}
            onAction={toggleTask}
            className="bar-quick-button"
          >
            <ListTodo size={16} aria-hidden />
            <span className="bar-button-label">Task</span>
          </BarButton>
          <BarButton label="Indent" disabled={!canNest()} onAction={nest} className="bar-quick-button">
            <IndentIncrease size={16} aria-hidden />
            <span className="bar-button-label">Indent</span>
          </BarButton>
          <BarButton label="Outdent" disabled={!canUnnest()} onAction={unnest} className="bar-quick-button">
            <IndentDecrease size={16} aria-hidden />
            <span className="bar-button-label">Outdent</span>
          </BarButton>
          <BarButton
            label="Heading"
            pressed={type === "heading"}
            onAction={() => {
              const next = nextHeading(type, level);
              update({ type: next.type, ...(next.type === "heading" ? { props: { level: next.level } } : {}) });
            }}
            className="bar-quick-button"
          >
            <span className="bar-button-icon-only" aria-hidden>
              H
            </span>
            <span className="bar-button-label">Heading</span>
          </BarButton>
          {/* Always mounted: its column collapses instead of popping, so the
              five quick columns never resize in one frame when the keyboard
              opens or closes. */}
          <span
            className={`bar-done-slot ${expanded ? "is-open" : ""}`}
            inert={!expanded}
            aria-hidden={!expanded}
          >
            <BarButton label="Done" onAction={() => {
              const field = document.activeElement;
              if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) field.blur();
              else editor.blur();
            }} className="bar-done">
              Done
            </BarButton>
          </span>
        </div>
      </div>
    </div>
  );
}
