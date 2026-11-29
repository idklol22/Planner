/** Source-level guards for the round-3 UX/a11y audit. The vitest environment is
 *  node, so the component contracts are checked against the shipped source,
 *  the same way as profile-ui.test.ts and sheet-ui.test.ts. */

import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

describe("popover keyboard reachability", () => {
  it("focuses the first menu item, roves with arrows and restores trigger focus", async () => {
    const day = await source("./DayView.tsx");
    expect(day).toContain('import { useMenuKeyboard } from "./shared/popup";');
    for (const call of [
      "useMenuKeyboard(menu, popover, nameButton, setMenu)",
      "useMenuKeyboard(mainMenu, mainPopover, mainButton, setMainMenu)",
      "useMenuKeyboard(listMenu, listPopover, listButton, setListMenu)",
    ]) {
      expect(day).toContain(call);
    }
    expect(day.match(/onKeyDown=\{(?:[A-Za-z]+\.)?onKeyDown\}/g) ?? []).toHaveLength(3);
    const row = await source("./TaskRow.tsx");
    expect(row).toContain("useMenuKeyboard(menu, popover, menuButton, setMenu)");
    expect(row).toContain('role="menu"');
    expect(row).toContain('data-popup-open="true"');
    const hook = await source("./shared/popup.ts");
    expect(hook).toContain("items[0]?.focus();");
    expect(hook).toContain("triggerRef.current?.focus();");
  });

  it("keeps global shortcuts off while a popover is open", async () => {
    const shell = await source("./AppShell.tsx");
    const from = shell.indexOf("function onKey(e: KeyboardEvent)");
    const guard = shell.indexOf("if (hasOpenPopup()) return;", from);
    const escape = shell.indexOf('if (e.key === "Escape")', from);
    expect(guard).toBeGreaterThan(from);
    expect(guard).toBeLessThan(escape);
    const row = await source("./TaskRow.tsx");
    expect(row).toContain("if (!menu) return;");
    expect(row.indexOf("if (!menu) return;")).toBeLessThan(row.indexOf("e.stopPropagation();"));
  });
});

describe("shared view resilience", () => {
  it("does not treat a superseded note refresh as a failure", async () => {
    const shared = await source("./SharedView.tsx");
    expect(shared).toContain("const result = await load();");
    expect(shared).toContain("else if (!result.stale)");
    expect(shared).toContain("{ ok: false, stale: true }");
  });

  it("shows the note error outside the error/null branch", async () => {
    const shared = await source("./SharedView.tsx");
    const banner = shared.indexOf("{noteError && (error || !configured) && (");
    const branch = shared.indexOf(") : error || !configured ? null : isEmpty ? (");
    expect(banner).toBeGreaterThan(-1);
    expect(banner).toBeLessThan(branch);
  });

  it("forgets the first-load flag when the hub is removed and blocks refresh while saving", async () => {
    const shared = await source("./SharedView.tsx");
    expect(shared).toContain("loadedOnce.current = false;");
    expect(shared).toContain("setFresh(false);");
    expect(shared).toContain("disabled={busy || saving}");
  });
});

describe("contrast and target sizes", () => {
  it("uses the muted token for 11px shared metadata and composer labels", async () => {
    const shared = await source("./SharedView.tsx");
    const composer = await source("./shared/NoteComposer.tsx");
    expect(shared).not.toContain("text-[11px] uppercase tracking-wider text-faint");
    expect(shared).not.toContain("text-[11px] font-semibold uppercase tracking-[0.12em] text-faint");
    expect(shared).not.toContain("text-[11px] tabular-nums text-faint");
    expect(shared).not.toContain('className="mt-1 text-[11px] text-faint"');
    expect(composer).not.toContain("text-[11px] font-semibold uppercase tracking-wider text-faint");
    expect(composer).not.toContain('${over ? "text-rose" : "text-faint"}');
  });

  it("gives note icon buttons 44px targets and a focus ring", async () => {
    const ui = await source("./ui.tsx");
    const start = ui.indexOf("export function IconButton");
    const icon = ui.slice(start, ui.indexOf("export function Input", start));
    expect(icon).toContain("h-11 min-h-11 w-11 min-w-11");
    expect(icon).toContain("focus-visible:ring-2 focus-visible:ring-accent");
    expect(icon).not.toContain("focus-visible:underline");
    const notes = await source("./NotesEditor.tsx");
    expect(notes).not.toContain('className="h-7 w-7"');
  });
});

describe("exit animation and docs", () => {
  it("makes collapsed content inert while it is aria-hidden", async () => {
    const collapse = await source("./Collapse.tsx");
    expect(collapse).toContain("aria-hidden={!open}");
    expect(collapse).toContain("inert={!open}");
  });

  it("documents S/O circles and category chips without task counts", async () => {
    const docs = await source("../../docs/SHARING.md");
    expect(docs).toContain("`S` = self, `O` = other");
    expect(docs).not.toContain("`M` = me, `H` = her");
    expect(docs).not.toContain("category chips with task counts");
  });
});
