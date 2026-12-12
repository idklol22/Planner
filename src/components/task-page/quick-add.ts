/**
 * Pure decisions behind the phone quick-add controls on a task board:
 * the "+ Task" row, the above-keyboard toolbar (Task / Indent / Outdent /
 * Heading), Enter/Backspace behaviour on task lines, and turning pasted
 * bullet lists into tasks. No DOM or editor here, so every rule is unit
 * tested; the editor wiring stays in TaskPage/KeyboardBar/schema.
 */

/** Two 44px rows (quick actions + formatting) in the docked keyboard bar. */
export const QUICK_BAR_HEIGHT = 88;

/**
 * How Enter/Backspace treat a `taskItem` line, mirroring BlockNote's own
 * list items: Enter splits into the next task line, and resetting an empty
 * (or start-of-line backspaced) task turns it back into plain text.
 */
export const TASK_ITEM_KEYBOARD = {
  splitKeepsType: true,
  emptyEnterResets: true,
  resetsTo: { type: "paragraph" },
} as const;

/** Inline-content block types that can become a task without losing content. */
const TASK_CONVERTIBLE = new Set([
  "paragraph",
  "heading",
  "bulletListItem",
  "numberedListItem",
  "checkListItem",
  "quote",
]);

export interface QuickBlockShape {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  content?: unknown;
  children?: QuickBlockShape[];
}

/**
 * The update that turns the current line into a checkbox task bound to a
 * real subtask (or, when it already is one, back into plain text). A
 * checklist keeps its checked state. Non-text blocks (images, code,
 * tables, maths) cannot become a task, so they return null.
 */
export function taskToggleUpdate(block: {
  type: string;
  props?: Record<string, unknown>;
}): { type: string; props?: Record<string, unknown> } | null {
  if (block.type === "taskItem") return { type: "paragraph" };
  if (!TASK_CONVERTIBLE.has(block.type)) return null;
  return {
    type: "taskItem",
    // No subtask yet: the board sync binds a fresh subtask on change.
    props: { subtaskId: "", checked: block.type === "checkListItem" ? !!block.props?.checked : false },
  };
}

/** A fresh, empty task line for the "+ Task" quick-add row. */
export function quickAddTaskBlock(): { type: string; props: Record<string, unknown> } {
  return { type: "taskItem", props: { subtaskId: "", checked: false } };
}

/**
 * Where a quick-added task goes: right after the line being edited when
 * there is a cursor, otherwise after the last top-level block (the bottom
 * of the board). A stale cursor id falls back to the bottom.
 */
export function quickAddReferenceId(
  blocks: readonly QuickBlockShape[],
  cursorBlockId?: string | null,
): string | undefined {
  if (cursorBlockId && flattenQuickBlocks(blocks).some((b) => b.id === cursorBlockId)) return cursorBlockId;
  return blocks[blocks.length - 1]?.id;
}

function flattenQuickBlocks(blocks: readonly QuickBlockShape[]): QuickBlockShape[] {
  return blocks.flatMap((b) => [b, ...flattenQuickBlocks(b.children ?? [])]);
}

/** Checked state for a pasted list block that should become a task, or null to leave it as pasted. */
function pastedListChecked(block: QuickBlockShape): boolean | null {
  if (block.type === "bulletListItem") return false;
  if (block.type === "checkListItem") return !!block.props?.checked;
  return null;
}

export interface PastedTaskConversion {
  blockId: string;
  checked: boolean;
}

/**
 * The conversions a paste needs: blocks in `after` whose id was not in
 * `before` and that arrived as a bullet/checklist item. Restricting to new
 * ids means pre-existing bullets elsewhere in the note stay bullets.
 */
export function pastedTaskConversions(
  beforeIds: Iterable<string>,
  after: readonly QuickBlockShape[],
): PastedTaskConversion[] {
  const before = new Set(beforeIds);
  const conversions: PastedTaskConversion[] = [];
  for (const block of flattenQuickBlocks(after)) {
    if (!block.id || before.has(block.id)) continue;
    const checked = pastedListChecked(block);
    if (checked !== null) conversions.push({ blockId: block.id, checked });
  }
  return conversions;
}
