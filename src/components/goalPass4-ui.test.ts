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
    // Height-only on purpose: offsetTop moves when the page scrolls.
    expect(keyboard).toMatch(
      /export function keyboardOverlap\(innerHeight: number, height: number\): number \{\s*return keyboardOpenFromHeight\(innerHeight, height\) \? Math\.round\(innerHeight - height\) : 0;/,
    );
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
