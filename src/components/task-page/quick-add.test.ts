import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { keyboardInset } from "../../lib/keyboard";
import {
  QUICK_BAR_HEIGHT,
  TASK_ITEM_KEYBOARD,
  barSpaceForKeyboard,
  blockSnapshotById,
  keyboardBarHeight,
  pastedTaskConversions,
  quickAddReferenceId,
  quickAddTaskBlock,
  quickButtonsIconOnly,
  taskToggleUpdate,
} from "./quick-add";
import { schema } from "./schema";

interface TestBlock {
  id: string;
  type: string;
  props?: Record<string, unknown>;
  content: { type: string; text: string; styles: Record<string, never> }[];
  children?: TestBlock[];
}

const block = (id: string, type: string, props?: Record<string, unknown>, children?: TestBlock[]): TestBlock => ({
  id,
  type,
  ...(props ? { props } : {}),
  content: [{ type: "text", text: id, styles: {} }],
  ...(children ? { children } : {}),
});

describe("TASK_ITEM_KEYBOARD (Enter / Backspace on a task line)", () => {
  it("keeps the type on Enter, so the next line is a task too", () => {
    expect(TASK_ITEM_KEYBOARD.splitKeepsType).toBe(true);
  });

  it("resets an empty task to plain text on Enter and on Backspace at its start", () => {
    expect(TASK_ITEM_KEYBOARD.emptyEnterResets).toBe(true);
    expect(TASK_ITEM_KEYBOARD.resetsTo).toEqual({ type: "paragraph" });
  });

  it("is what the editor schema actually resolves for taskItem blocks", () => {
    type Resolved = {
      keyboard: (block: unknown) => { splitKeepsType: boolean; emptyEnterResets: boolean; resetsTo: { type: string } };
    };
    const impl = (schema.blockSpecs as unknown as Record<string, { implementation: Resolved }>).taskItem
      .implementation;
    const resolved = impl.keyboard({
      type: "taskItem",
      props: { subtaskId: "", checked: false },
      content: [],
      children: [],
    });
    expect(resolved.splitKeepsType).toBe(true);
    expect(resolved.emptyEnterResets).toBe(true);
    expect(resolved.resetsTo).toEqual({ type: "paragraph" });
  });
});

describe("taskToggleUpdate (the toolbar Task button)", () => {
  it("turns a paragraph into an unchecked subtask-bound task", () => {
    expect(taskToggleUpdate({ type: "paragraph" })).toEqual({
      type: "taskItem",
      props: { subtaskId: "", checked: false },
    });
  });

  it("turns list and heading lines into tasks too", () => {
    for (const type of ["bulletListItem", "numberedListItem", "heading", "quote"]) {
      expect(taskToggleUpdate({ type })?.type, type).toBe("taskItem");
    }
  });

  it("preserves the checked state of a checklist line", () => {
    expect(taskToggleUpdate({ type: "checkListItem", props: { checked: true } })).toEqual({
      type: "taskItem",
      props: { subtaskId: "", checked: true },
    });
  });

  it("is a no-op on a line that is already a task, so a mis-tap cannot delete its subtask", () => {
    expect(taskToggleUpdate({ type: "taskItem", props: { subtaskId: "s1", checked: true } })).toBeNull();
  });

  it("leaves non-text blocks alone", () => {
    for (const type of ["image", "codeBlock", "table", "displayMath", "divider"]) {
      expect(taskToggleUpdate({ type }), type).toBeNull();
    }
  });
});

describe("quickAddTaskBlock (+ Task row)", () => {
  it("is a fresh unchecked task with no subtask bound yet", () => {
    expect(quickAddTaskBlock()).toEqual({ type: "taskItem", props: { subtaskId: "", checked: false } });
    expect(quickAddTaskBlock()).not.toBe(quickAddTaskBlock());
  });
});

describe("quickAddReferenceId", () => {
  const doc = [
    block("a", "paragraph"),
    block("b", "paragraph", undefined, [block("b1", "paragraph")]),
    block("c", "paragraph"),
  ];

  it("inserts after the edited line, including a nested one", () => {
    expect(quickAddReferenceId(doc, "a")).toBe("a");
    expect(quickAddReferenceId(doc, "b1")).toBe("b1");
  });

  it("appends after the last top-level block when nothing was focused", () => {
    expect(quickAddReferenceId(doc)).toBe("c");
    expect(quickAddReferenceId(doc, null)).toBe("c");
  });

  it("falls back to the bottom for a stale cursor, and handles an empty board", () => {
    expect(quickAddReferenceId(doc, "gone")).toBe("c");
    expect(quickAddReferenceId([])).toBeUndefined();
  });
});

describe("pastedTaskConversions", () => {
  it("only converts blocks the paste just inserted, never pre-existing bullets", () => {
    const before = new Set(["old-bullet"]);
    const after = [
      block("old-bullet", "bulletListItem"),
      block("new-bullet", "bulletListItem", undefined, [block("new-child", "checkListItem", { checked: true })]),
      block("new-p", "paragraph"),
      block("new-num", "numberedListItem"),
    ];
    expect(pastedTaskConversions(before, after)).toEqual([
      { blockId: "new-bullet", checked: false },
      { blockId: "new-child", checked: true },
    ]);
  });

  it("converts a reused cursor id whose type became a bullet during the paste", () => {
    const beforeBlocks = [block("cursor-line", "paragraph"), block("old-bullet", "bulletListItem")];
    const after = [
      block("cursor-line", "bulletListItem"),
      block("old-bullet", "bulletListItem"),
      block("new-check", "checkListItem", { checked: true }),
    ];
    expect(pastedTaskConversions(blockSnapshotById(beforeBlocks), after)).toEqual([
      { blockId: "cursor-line", checked: false },
      { blockId: "new-check", checked: true },
    ]);
    // The blocks themselves (not just the snapshot map) diff the same way.
    expect(pastedTaskConversions(beforeBlocks, after)).toEqual([
      { blockId: "cursor-line", checked: false },
      { blockId: "new-check", checked: true },
    ]);
  });

  it("leaves a pre-existing bullet alone when the paste did not change it", () => {
    const beforeBlocks = [block("old-bullet", "bulletListItem")];
    const after = [block("old-bullet", "bulletListItem")];
    expect(pastedTaskConversions(blockSnapshotById(beforeBlocks), after)).toEqual([]);
  });
});

describe("keyboard-bar positioning (Android and iOS visual viewports)", () => {
  // Android shrinks the visual viewport with the keyboard up (offsetTop 0);
  // iOS does the same and then scrolls it a little. Both must lift the bar
  // by the hidden height so it sits just above the keyboard.
  it("reports the keyboard height on both platforms", () => {
    expect(keyboardInset(812, 375, 0)).toBe(437); // Android shell
    expect(keyboardInset(812, 375, 10)).toBe(427); // iOS shell, slight scroll
    expect(keyboardInset(812, 812, 0)).toBe(0); // keyboard down on either
  });

  it("is two 44px touch rows tall when expanded, so page padding clears it exactly", () => {
    expect(QUICK_BAR_HEIGHT).toBe(88);
  });

  it("collapses to one 44px row while the keyboard is down and expands above the keyboard", () => {
    expect(keyboardBarHeight(0)).toBe(44);
    expect(keyboardBarHeight(437)).toBe(88);
    expect(barSpaceForKeyboard(0)).toBe(52);
    expect(barSpaceForKeyboard(437)).toBe(96);
  });

  it("goes icon-only below 380px, keeping every 320px target at least 44px wide", () => {
    expect(quickButtonsIconOnly(320)).toBe(true);
    expect(quickButtonsIconOnly(379)).toBe(true);
    expect(quickButtonsIconOnly(380)).toBe(false);
    // At 320px with the narrow row padding/gaps removed: 7 format columns and
    // 5 quick columns (plus an auto Done) each clear the 44px minimum.
    expect(320 / 7).toBeGreaterThanOrEqual(44);
    expect(320 / 5).toBeGreaterThanOrEqual(44);
  });
});

describe("wiring (source)", () => {
  const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8").split("\r\n").join("\n");

  it("keeps slash commands working alongside the buttons", () => {
    const page = read("./TaskPage.tsx");
    expect(page).toContain('triggerCharacter="/"');
    expect(page).toContain("TASK_SLASH_TITLE");
    expect(page).toContain("+ Task");
  });

  it("docks the safe-area quick toolbar above the keyboard", () => {
    const bar = read("./KeyboardBar.tsx");
    for (const label of ['label="Task"', 'label="Indent"', 'label="Outdent"', 'label="Heading"']) {
      expect(bar, label).toContain(label);
    }
    expect(bar).toContain("canNestBlock");
    expect(bar).toContain("canUnnestBlock");
    expect(bar).toContain("var(--safe-bottom)");
    expect(bar).toContain("translateY(${-keyboard}px)");
  });

  it("docks '+ Task' in the keyboard bar at keyboard > 0, adjacent to the keys", () => {
    const bar = read("./KeyboardBar.tsx");
    const page = read("./TaskPage.tsx");
    expect(bar).toContain('label="Add task"');
    expect(bar).toContain("+ Task");
    expect(bar).toContain("onAddTask");
    expect(page).toContain("onAddTask={addTaskLine}");
    // The formatting row expands only while the keyboard is up, and renders
    // before (above) the quick row, so quick actions + Done sit by the keys.
    expect(bar).toContain("open={expanded}");
    expect(bar.indexOf("keyboard-bar-format-row")).toBeLessThan(bar.indexOf("keyboard-bar-quick-row"));
    // Page padding / cursor reveal derive from the height actually rendered.
    expect(page).toContain("barSpaceForKeyboard(keyboard.open)");
    expect(page).toContain("keyboard={keyboard.overlap}");
    expect(page).toContain("expanded={keyboard.open}");
    expect(barSpaceForKeyboard(true)).toBe(96);
    expect(barSpaceForKeyboard(false)).toBe(52);
    expect(page).not.toContain("QUICK_BAR_HEIGHT");
  });

  it("collapses Done's column instead of resizing the quick row in one frame", () => {
    const bar = read("./KeyboardBar.tsx");
    const css = read("../../motion/composer.css");
    expect(bar).toContain("bar-done-slot");
    expect(bar).toContain("inert={!expanded}");
    expect(css).toContain(".bar-done-slot");
    expect(css).toMatch(/\.bar-done-slot\.is-open\s*\{[^}]*grid-template-columns:\s*1fr/);
    expect(css).toMatch(/\.bar-done-slot\s*\{[^}]*transition:\s*grid-template-columns/);
  });

  it("keeps editor focus when '+ Task' is tapped, capturing the cursor first", () => {
    const bar = read("./KeyboardBar.tsx");
    const page = read("./TaskPage.tsx");
    expect(bar).toContain("onPressStart={onAddTaskStart}");
    expect(page).toContain("onAddTaskStart={captureCursorBlockId}");
    expect(page).toContain("onPointerDown={keepFocusOnQuickAdd}");
    expect(page).toContain("onMouseDown={keepFocusOnQuickAdd}");
    expect(page).toContain("captureCursorBlockId();");
    expect(page).toContain("event.preventDefault()");
    // The task pane rechecks focus as its visible area changes.
    expect(page).toContain("new ResizeObserver(scheduleReveal)");
    expect(page).toContain('viewport?.addEventListener("resize", scheduleReveal)');
  });

  it("makes the toolbar Task button one-way", () => {
    const bar = read("./KeyboardBar.tsx");
    expect(bar).toContain('disabled={type === "taskItem"}');
  });

  it("keeps quick labels from overflowing on narrow phones", () => {
    const css = read("./task-page.css");
    expect(css).toContain("@media (max-width: 379px)");
    expect(css).toContain(".bar-button-label");
    expect(css).toContain("display: none");
    expect(css).toContain("min-height: 44px");
    expect(css).toContain("overflow: hidden");
    expect(css).toContain("repeat(5, minmax(0, 1fr)) auto");
  });

  it("gives the task block its Enter/Backspace keyboard behaviour", () => {
    const schemaSource = read("./schema.tsx");
    expect(schemaSource).toContain("experimental_keyboard: TASK_ITEM_KEYBOARD");
  });
});
