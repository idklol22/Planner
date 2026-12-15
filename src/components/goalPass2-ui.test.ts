import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

/** GQ-02 pass 2: overlay layering, focus order and sheet mechanics. */
describe("goal pass 2 UI: overlays and focus", () => {
  it("closes the goal sheet before a task page opens (portals paint above #root)", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("onClick={() => openTaskFromSheet(task.id)}");
    const open = /function openTaskFromSheet\(id: string\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(open).toContain("closeForTaskNavigation()");
    expect(open).toContain("openTask(id)");
    const close = /function closeForTaskNavigation\(\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(close).toContain("closeAllPopups()");
    expect(close).toContain("closeSheet()");
    // Any task navigation (notification, deep link) closes it too.
    expect(goals).toContain('if (window.location.hash.startsWith("#/task/")) closeForTaskRef.current();');
    expect(goals).toContain('window.addEventListener("hashchange", onHash);');
  });

  it("closes the shared goal sheet on task navigation", async () => {
    const shared = await source("./SharedView.tsx");
    expect(shared).toContain('window.addEventListener("hashchange", onHash);');
    const block = /const onHash = \(\) => \{([\s\S]*?)\};/.exec(shared)?.[1] ?? "";
    expect(block).toContain('startsWith("#/task/")');
    expect(block).toContain("setOpenGoalChip(null)");
  });

  it("keeps the shared goal sheet's header visible while its list scrolls", async () => {
    const shared = await source("./SharedView.tsx");
    expect(shared).toContain(
      "panel-sheet goal-sheet relative flex max-h-[92dvh] w-full max-w-[460px] flex-col overflow-hidden",
    );
    expect(shared).toContain("min-h-0 flex-1 overflow-y-auto overscroll-contain px-5");
  });

  it("runs the rename focus after the dialog and popover focus effects", async () => {
    const goals = await source("./CategoryGoals.tsx");
    const popover = goals.indexOf("useDialogFocus(chipPopOpen");
    const sheet = goals.indexOf("useDialogFocus(dialogFocusActive(sheetTarget");
    expect(popover).toBeGreaterThan(-1);
    expect(sheet).toBeGreaterThan(popover);
    // Passive effect, declared after both hooks: a layout effect (or an
    // earlier one) would have its focus stolen by the dialog hook.
    expect(goals).toMatch(
      /useEffect\(\(\) => \{\s*if \(!editingGroup\) return;\s*focusGroupRename\(editingGroup\);\s*\}, \[editingGroup\]\);/,
    );
    expect(goals).not.toMatch(/useLayoutEffect\(\(\) => \{\s*if \(!editingGroup\)/);
  });

  it("keeps day keyboard shortcuts out of an open dialog", async () => {
    const shell = await source("./AppShell.tsx");
    expect(shell).toContain("if (hasOpenPopup()) return;");
    expect(shell).toContain('if (document.querySelector(\'[role="dialog"]\')) return;');
  });

  it("re-arms chip click suppression at release and cancels a pending hold on keydown", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("refreshedChipPress(pressFire.current, chip.id, Date.now())");
    expect(goals).toMatch(/onPointerUp=\{\(\) => \{[\s\S]*?refreshedChipPress/);
    // A long hold opens the menu at 500ms; the latch is restamped on release.
    expect(goals).toMatch(
      /pressTimer\.current = window\.setTimeout\(\(\) => \{[\s\S]*?tap\(\);[\s\S]*?pressFire\.current = \{ chipId, firedAt: Date\.now\(\) \};/,
    );
    const keydown = /onKeyDown=\{\(\) => \{([\s\S]*?)\}\}/.exec(goals)?.[1] ?? "";
    expect(keydown).toContain("cancelChipPress();");
    expect(keydown).toContain("pressFire.current = IDLE_CHIP_PRESS;");
  });
});

/** GQ-02 pass 2: the sheet's scroll/draft lifecycle. */
describe("goal pass 2 UI: sheet mechanics", () => {
  it("remounts the scroll content per bucket and brings a delete confirm back into view", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("key={sheetTargetKey}");
    expect(goals).toContain("ref={sheetScrollRef}");
    expect(goals).toMatch(
      /if \(!confirmDeleteFor \|\| !sheetScrollRef\.current\) return;\s*sheetScrollRef\.current\.scrollTop = 0;/,
    );
    // A focused add field is blurred on close so its draft settles at once.
    expect(goals).toContain('active.closest("[data-goal-add-field]")');
  });

  it("ignores the second tap of a chip double-tap on the backdrop and on the sheet", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("sheetTapIgnored");
    // The backdrop's onClick still consults the guard…
    const backdrop = /aria-label="Close goals"[\s\S]*?onClick=\{\(\) => \{([\s\S]*?)\n          \}\}/.exec(goals)?.[1] ?? "";
    expect(backdrop).toContain("sheetTapIgnored(sheetOpenedAt.current, Date.now())");
    // …and so does the sheet surface, which paints above that backdrop: a
    // normal double tap (second tap ~200-300 ms) lands there, not on it.
    const sheet = /data-goal-sheet([\s\S]*?)className=\{`panel-sheet goal-sheet/.exec(goals)?.[1] ?? "";
    expect(sheet).toContain("onPointerDownCapture");
    expect(sheet).toContain("onClickCapture");
    expect(sheet.match(/sheetTapIgnored\(sheetOpenedAt\.current, Date\.now\(\)\)/g)?.length).toBe(2);
    expect(goals.match(/markSheetOpened\(\);/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
  });

  it("scrolls an opened goal menu into view", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("data-goal-options={g.id}");
    expect(goals).toContain('[data-goal-options="${CSS.escape(goalMenuFor)}"]');
    expect(goals).toContain('scrollIntoView({ block: "nearest" })');
  });

  it("flushes in-progress edits before switching to another sheet", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect((goals.match(/flushEdits\(\);/g) ?? []).length).toBeGreaterThanOrEqual(3);
    const open = /function openSheet\(target: GoalChipTarget, opener: HTMLElement \| null = null\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(open).toContain("flushEdits()");
    const create = /function createGroup\(opener: HTMLElement \| null = null\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(create).toContain("flushEdits()");
    const rename = /function renameGroupInSheet\(group: GoalGroup\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(rename).toContain("flushEdits()");
    expect(goals).toMatch(/function flushEdits\(\) \{[\s\S]*?if \(editing\) saveEdit\(\);[\s\S]*?if \(editingGroup\) saveGroupTitle\(\);[\s\S]*?if \(editingSubject\) saveSubjectName\(\);/);
  });

  it("keeps the add field focused for the kind toggle and Add on touch", async () => {
    const field = await source("./GoalAddField.tsx");
    expect(field.match(/onPointerDown=\{keepFocus\}/g)?.length ?? 0).toBe(2);
    expect(field.match(/onMouseDown=\{keepFocus\}/g)?.length ?? 0).toBe(2);
    // Keyboard focus moving to those controls does not settle the draft either.
    expect(field).toContain('e.currentTarget.closest("[data-goal-add-field]")?.contains(next)');
  });

  it("lets an IME own Enter and Escape", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals.match(/isComposingKey\(e\)/g)?.length ?? 0).toBeGreaterThanOrEqual(4);
    const field = await source("./GoalAddField.tsx");
    expect(field).toContain("isComposingKey(e)");
    expect(goals).toMatch(/if \(isComposingKey\(e\)\) \{\s*e\.stopPropagation\(\);\s*return;\s*\}/);
    expect(field).toMatch(/if \(isComposingKey\(e\)\) \{\s*e\.stopPropagation\(\);\s*return;\s*\}/);
  });

  it("repositions the chip popover when the visual viewport scrolls", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('window.visualViewport?.addEventListener("scroll", place)');
    expect(goals).toContain('window.visualViewport?.removeEventListener("scroll", place)');
  });

  it("refreshes the sheet's Escape handler when a rename starts or its draft changes", async () => {
    const goals = await source("./CategoryGoals.tsx");
    // closeSheet saves through saveGroupTitle/saveSubjectName, which read the
    // drafts from this render: the listener must re-subscribe for both, or a
    // Back after a rename input lost focus without a React blur saves the
    // title as it was when the rename started.
    expect(goals).toContain(
      "}, [sheetTarget, anyPopupOpen, editing, editingGroup, editingSubject, groupDraft, subjectDraft, hasGoalContent]);",
    );
  });

  it("closes the sheet through closeSheet after deleting a heading", async () => {
    const goals = await source("./CategoryGoals.tsx");
    const confirm = /function groupDeleteConfirm\(group: GoalGroup\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(confirm).not.toContain("setSheetTarget(null)");
    // Both the keep-items and delete-items handlers run the close cleanup
    // (blur add field, reset focus-add and addRevealed, save renames).
    expect(confirm.match(/if \(sheetTarget\?\.kind === "group" && sheetTarget\.groupId === group\.id\) closeSheet\(\);/g)?.length).toBe(2);
  });
});

/** GQ-02 pass 2: heading links follow their subject. */
describe("goal pass 2 UI: links", () => {
  it("repairs a heading link when a task changes subject (edit or drag)", async () => {
    const store = await source("../state/store.tsx");
    expect(store).toContain("reconcileGoalGroupLink(d, next)");
    expect(store).toContain("reconcileGoalGroupLink(d, t)");
    const mapping = await source("../sync/mapping.ts");
    expect(mapping).toContain("g.categoryId === r.categoryId");
  });

  it("guards unlink Undo against a newer link", async () => {
    for (const path of ["./CategoryGoals.tsx", "./TaskRow.tsx"]) {
      const file = await source(path);
      expect(file).toContain("canRestoreTaskLink(current, link)");
      expect(file).toContain("const current = getData().tasks.find((t) => t.id === task.id);");
    }
  });

  it("names the goals and headings a subject delete takes", async () => {
    const view = await source("./CategoriesView.tsx");
    expect(view).toContain("countCategoryGoalItems(data, cat.id)");
    expect(view).toContain("goalItems={shownDelete.goalItems}");
    expect(view).toContain("parts.push");
    expect(view).toContain('"goal" : "goals"');
    expect(view).toContain('"heading" : "headings"');
  });
});
