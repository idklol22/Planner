import { describe, expect, it } from "vitest";
import { dialogFocusActive, tabTarget } from "./dialogFocus";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

function control(): Element {
  return {
    getAttribute: () => null,
    hasAttribute: () => false,
  } as unknown as Element;
}

describe("dialog focus lifecycle", () => {
  it("stays armed only while the dialog is really open", () => {
    expect(dialogFocusActive({ kind: "group" }, false)).toBe(true);
    expect(dialogFocusActive({ kind: "group" }, true)).toBe(false);
    // The sheet keeps its last content for the exit animation: a flag read
    // from that content stayed true after unmount and the hook never re-ran
    // on reopen. The live target is null once closed.
    expect(dialogFocusActive(null, false)).toBe(false);
    expect(dialogFocusActive(null, true)).toBe(false);
    expect(dialogFocusActive(undefined, false)).toBe(false);
  });
});

describe("modal Tab containment", () => {
  it("wraps at the ends and leaves interior Tab to the browser", () => {
    const items = [control(), control(), control()];
    const dialog = {
      querySelectorAll: () => items,
      contains: (node: Element | null) => items.includes(node as (typeof items)[number]),
    } as unknown as Element;

    expect(tabTarget({ key: "Tab", shiftKey: false }, dialog, items[2])).toBe(items[0]);
    expect(tabTarget({ key: "Tab", shiftKey: true }, dialog, items[0])).toBe(items[2]);
    expect(tabTarget({ key: "Tab", shiftKey: false }, dialog, items[1])).toBeNull();
    // The container itself is focused on open: Tab enters at the near edge.
    expect(tabTarget({ key: "Tab", shiftKey: false }, dialog, dialog)).toBe(items[0]);
    expect(tabTarget({ key: "Tab", shiftKey: true }, dialog, dialog)).toBe(items[2]);
    // Focus that escaped the sheet is pulled back to the appropriate end.
    expect(tabTarget({ key: "Tab", shiftKey: false }, dialog, null)).toBe(items[0]);
    expect(tabTarget({ key: "Tab", shiftKey: true }, dialog, null)).toBe(items[2]);
    expect(tabTarget({ key: "ArrowRight", shiftKey: false }, dialog, items[1])).toBeNull();
  });

  it("marks both sheets modal and wires the shared focus hook", async () => {
    for (const path of ["../HabitEditor.tsx", "../CategoriesView.tsx"]) {
      const sheet = await source(path);
      expect(sheet).toContain('role="dialog"');
      expect(sheet).toContain('aria-modal="true"');
      expect(sheet).toContain("tabIndex={-1}");
      expect(sheet).toContain("useDialogFocus(");
    }
    const hook = await source("./dialogFocus.ts");
    expect(hook).toContain("const target = returnRef?.current ?? trigger;");
    expect(hook).toContain("if (target?.isConnected) target.focus();");
  });
});
