/**
 * Pure decisions behind the phone quick-add controls on a task board:
 * the "+ Task" row, the above-keyboard toolbar (Task / Indent / Outdent /
 * Heading), Enter/Backspace behaviour on task lines, and turning pasted
 * bullet lists into tasks. No DOM or editor here, so every rule is unit
 * tested; the editor wiring stays in TaskPage/KeyboardBar/schema.
 */

/** One docked bar row is a 44px touch target. */
export const KEYBOARD_BAR_ROW_HEIGHT = 44;
/** While the keyboard is down the bar collapses to the single quick row. */
export const KEYBOARD_BAR_COLLAPSED_HEIGHT = KEYBOARD_BAR_ROW_HEIGHT;
/** While the keyboard is up a second (formatting) row sits above the quick row. */
export const KEYBOARD_BAR_EXPANDED_HEIGHT = KEYBOARD_BAR_ROW_HEIGHT * 2;
/** Expanded height, kept under its earlier name for existing callers/tests. */
export const QUICK_BAR_HEIGHT = KEYBOARD_BAR_EXPANDED_HEIGHT;

/** Height the docked bar actually renders for this keyboard state. */
export function keyboardBarHeight(keyboard: number | boolean): number {
  return keyboard ? KEYBOARD_BAR_EXPANDED_HEIGHT : KEYBOARD_BAR_COLLAPSED_HEIGHT;
}

/** Breathing room reserved below the board for the bar in this keyboard state. */
export function barSpaceForKeyboard(keyboard: number | boolean): number {
  return keyboardBarHeight(keyboard) + 8;
}

/** Below this width quick-button labels would overflow their columns. */
export const QUICK_BUTTON_ICON_ONLY_MAX_WIDTH = 379;

export function quickButtonsIconOnly(viewportWidth: number): boolean {
  return viewportWidth <= QUICK_BUTTON_ICON_ONLY_MAX_WIDTH;
}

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
 * real subtask. One-way only: on a line that already is a task it returns
 * null (a no-op), because turning it back to text would make the next sync
 * soft-delete the bound subtask — Enter/Backspace on an empty task line is
 * the exit path instead. A checklist keeps its checked state. Non-text
 * blocks (images, code, tables, maths) cannot become a task either.
 */
export function taskToggleUpdate(block: {
  type: string;
  props?: Record<string, unknown>;
}): { type: string; props?: Record<string, unknown> } | null {
  if (block.type === "taskItem") return null;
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

export interface BlockBeforeEntry {
  type: string;
  fingerprint: string;
}

/** Type + content + checked fingerprint of one block, for before/after diffs. */
function blockFingerprint(block: QuickBlockShape): string {
  return JSON.stringify([block.type, block.content ?? null, block.props?.checked ?? null]);
}

/**
 * Snapshot id -> type/content of a document before a paste, taken eagerly
 * (as plain strings) so the paste itself cannot rewrite the "before" side.
 */
export function blockSnapshotById(
  blocks: readonly QuickBlockShape[],
): Map<string, BlockBeforeEntry> {
  const snapshot = new Map<string, BlockBeforeEntry>();
  for (const block of flattenQuickBlocks(blocks)) {
    if (block.id) snapshot.set(block.id, { type: block.type, fingerprint: blockFingerprint(block) });
  }
  return snapshot;
}

interface BeforeEntry {
  type: string | null;
  fingerprint: string | null;
  /** Legacy id-set input: only membership is known, so seen ids are left alone. */
  legacySeen: boolean;
}

function beforeEntryFromValue(value: unknown): BeforeEntry {
  if (typeof value === "string") return { type: value, fingerprint: null, legacySeen: false };
  if (value && typeof value === "object") {
    const entry = value as { type?: unknown; fingerprint?: unknown; content?: unknown; props?: Record<string, unknown> };
    if (typeof entry.fingerprint === "string") {
      return { type: typeof entry.type === "string" ? entry.type : null, fingerprint: entry.fingerprint, legacySeen: false };
    }
    if (typeof entry.type === "string") {
      return { type: entry.type, fingerprint: blockFingerprint(entry as QuickBlockShape), legacySeen: false };
    }
  }
  return { type: null, fingerprint: null, legacySeen: true };
}

function normalizeBefore(before: unknown): Map<string, BeforeEntry> {
  const normalized = new Map<string, BeforeEntry>();
  if (before instanceof Map) {
    for (const [id, value] of before) normalized.set(String(id), beforeEntryFromValue(value));
    return normalized;
  }
  if (before && typeof before === "object" && !Array.isArray(before) && Symbol.iterator in Object(before) === false) {
    // A plain id -> type/block record.
    for (const [id, value] of Object.entries(before as Record<string, unknown>)) {
      normalized.set(id, beforeEntryFromValue(value));
    }
    return normalized;
  }
  const values = Array.from((before as Iterable<unknown>) ?? []);
  if (values.length && values.every((v) => typeof v === "string")) {
    for (const id of values as string[]) normalized.set(id, { type: null, fingerprint: null, legacySeen: true });
    return normalized;
  }
  for (const block of flattenQuickBlocks(values as QuickBlockShape[])) {
    if (block && typeof block === "object" && block.id) {
      normalized.set(block.id, { type: block.type, fingerprint: blockFingerprint(block), legacySeen: false });
    }
  }
  return normalized;
}

/**
 * The conversions a paste needs: any block in `after` that arrived as a
 * bullet/checklist item during the paste. `before` is diffed by id ->
 * type/content, so a first pasted bullet that reuses the cursor block's id
 * (its type became a bullet in the paste) still converts, while a
 * pre-existing bullet that did not change stays a bullet. A bare set of
 * before-ids keeps the older new-ids-only behaviour.
 */
export function pastedTaskConversions(
  before: Iterable<string>,
  after: readonly QuickBlockShape[],
): PastedTaskConversion[];
export function pastedTaskConversions(
  before: Iterable<QuickBlockShape>,
  after: readonly QuickBlockShape[],
): PastedTaskConversion[];
export function pastedTaskConversions(
  before: Map<string, unknown>,
  after: readonly QuickBlockShape[],
): PastedTaskConversion[];
export function pastedTaskConversions(
  before: Record<string, unknown>,
  after: readonly QuickBlockShape[],
): PastedTaskConversion[];
export function pastedTaskConversions(
  before: unknown,
  after: readonly QuickBlockShape[],
): PastedTaskConversion[] {
  const beforeById = normalizeBefore(before);
  const conversions: PastedTaskConversion[] = [];
  for (const block of flattenQuickBlocks(after)) {
    if (!block.id) continue;
    const checked = pastedListChecked(block);
    if (checked === null) continue;
    const prior = beforeById.get(block.id);
    if (prior?.legacySeen) continue;
    const becameList = !prior || prior.type !== block.type;
    const changedDuringPaste =
      !!prior && prior.fingerprint !== null && prior.fingerprint !== blockFingerprint(block);
    if (becameList || changedDuringPaste) conversions.push({ blockId: block.id, checked });
  }
  return conversions;
}
