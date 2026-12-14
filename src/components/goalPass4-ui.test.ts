import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

/** GQ-04 pass 4: focus lifecycle, dead-subject writes, recurring links,
 *  keyboard lift, heading reorder and the shared sheet's guards. */
describe("goal pass 4 UI", () => {
  it("keys the sheet focus trap and Escape listener on the live target", async () => {
    const goals = await source("./CategoryGoals.tsx");
    // A flag derived from shownSheet stayed true after the exit animation, so
    // the hook never re-ran on reopen (no initial focus, no Tab trap).
    expect(goals).toContain(
      "useDialogFocus(dialogFocusActive(sheetTarget, sheetPresence.closing), sheetRef, sheetRef, sheetReturnRef);",
    );
    expect(goals).toContain("if (!sheetTarget) return;");
    const esc = /if \(!sheetTarget\) return;([\s\S]*?)window\.addEventListener\("keydown", onKeyDown, true\);/.exec(goals)?.[1] ?? "";
    expect(esc).toContain('if (e.key !== "Escape" || anyPopupOpen) return;');
  });

  it("never commits a goal or heading into a deleted subject", async () => {
    const store = await source("../state/store.tsx");
    expect(store.match(/if \(!goalSubjectExists\(dataRef\.current, categoryId\)\) return "";/g)?.length ?? 0).toBe(2);
    // Both guards run before the record id is minted.
    const addGoal = /addGoal\(categoryId, title, groupId = null\) \{([\s\S]*?)const id = uid\("goal"\);/.exec(store)?.[1] ?? "";
    expect(addGoal).toContain("goalSubjectExists");
    const addGroup = /addGoalGroup\(categoryId, title\) \{([\s\S]*?)const id = uid\("goalgroup"\);/.exec(store)?.[1] ?? "";
    expect(addGroup).toContain("goalSubjectExists");
  });

  it("reconciles a materialised occurrence's copied heading link", async () => {
    const store = await source("../state/store.tsx");
    expect(store).toContain("materializeOccurrences(d.tasks, dates).map((t) =>");
    expect(store).toContain("t.goalGroupId ? reconcileGoalGroupLink(d, t) : t");
    const recurrence = await source("../domain/recurrence.ts");
    expect(recurrence).toContain("...(template.goalGroupId ? { goalGroupId: template.goalGroupId } : {}),");
  });

  it("lifts the goal sheet content above the iOS keyboard", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("const keyboard = useKeyboardOverlap(sheetPresence.mounted);");
    expect(goals).toContain("style={keyboard > 0 ? { paddingBottom: keyboard } : undefined}");
    const keyboard = await source("../lib/keyboard.ts");
    // OffsetTop-aware, and it follows the visual viewport's scroll too: the
    // sheet is anchored to the layout bottom, so the full height over-lifted it.
    expect(keyboard).toMatch(
      /export function keyboardOverlap\(innerHeight: number, height: number, offsetTop = 0\): number \{\s*return keyboardInset\(innerHeight, height, offsetTop\);/,
    );
    expect(keyboard).toContain('viewport.addEventListener("scroll", measure);');
  });

  it("keeps focus on a surviving container when a bucket or confirm changes", async () => {
    const goals = await source("./CategoryGoals.tsx");
    const open = /function openSheet\(([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(open).toContain("const wasOpen = !!sheetTarget;");
    expect(open).toContain("flushSync(() => setSheetTarget(target));");
    expect(open).toContain("sheetRef.current?.focus({ preventScroll: true });");
    // Cancel autofocuses, so dismissing a confirm must hand focus back to the
    // sheet or popover that stays mounted (both Escape branches + both
    // Cancel buttons).
    expect(goals).toContain("(sheetRef.current ?? chipPopRef.current)?.focus({ preventScroll: true });");
    expect(goals.match(/focusAfterConfirm\(\);/g)?.length ?? 0).toBe(4);
  });

  it("keeps the pass-4 a11y choices pinned", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('aria-label={`Goals for ${categoryName}`}');
    // The delete confirms are alertdialogs whose actions are plain buttons
    // (menuitem roles made a screen reader announce a menu), and Cancel takes
    // focus when each opens.
    const confirms = goals.split('role="alertdialog"').slice(1);
    expect(confirms.length).toBe(2);
    for (const part of confirms) {
      const block = part.slice(0, part.indexOf("</div>"));
      expect(block).not.toContain('role="menuitem"');
      expect(block).toContain("autoFocus");
    }
    // Header Rename/Delete each clear the other layer before starting.
    const rename =
      /aria-label=\{`Rename subject \$\{categoryName\}`\}[\s\S]*?setEditingSubject\(true\);/.exec(goals)?.[0] ?? "";
    expect(rename).toContain("setConfirmDeleteSubject(false);");
    expect(rename).toContain("setGoalMenuFor(null);");
    const del =
      /aria-label=\{`Delete subject \$\{categoryName\}`\}[\s\S]*?setConfirmDeleteSubject\(true\);/.exec(goals)?.[0] ?? "";
    expect(del).toContain("setGoalMenuFor(null);");
  });

  it("offers Move up/down for headings in both heading menus", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("actions.reorderGoalGroups(reorderedIds(groups, group.id, next));");
    expect(goals.match(/aria-label="Move heading up"/g)?.length ?? 0).toBe(2);
    expect(goals.match(/aria-label="Move heading down"/g)?.length ?? 0).toBe(2);
    const store = await source("../state/store.tsx");
    expect(store).toContain("reorderGoalGroups(ids)");
    expect(store).toContain("applyGoalGroupOrder(d.goalGroups ?? [], ids, nowISO())");
  });

  it("guards the shared goal sheet against a double tap and returns focus to the chip", async () => {
    const shared = await source("./SharedView.tsx");
    expect(shared).toContain("goalSheetReturnRef.current = e.currentTarget;");
    expect(shared).toContain(
      "useDialogFocus(!!selectedGoalChip, goalSheetRef, goalSheetRef, goalSheetReturnRef)",
    );
    expect(shared.match(/sheetTapIgnored\(goalSheetOpenedAt\.current, Date\.now\(\)\)/g)?.length ?? 0).toBe(3);
  });

  it("keeps the sheet title rows full 44px targets", async () => {
    const goals = await source("./CategoryGoals.tsx");
    // Goal title and heading task title, both inside a min-h-11 row.
    expect(goals.match(/day-press min-h-11 min-w-0 flex-1 py-2 text-left text-\[13px\]/g)?.length ?? 0).toBe(2);
  });
});
