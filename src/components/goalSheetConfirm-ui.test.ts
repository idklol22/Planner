import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

/** PF review fix: opening a delete confirmation from inside the goal sheet
 *  crashed the app ("Too many re-renders"). The chip popover's exit
 *  snapshots are synced from the live confirm state during render and were
 *  cleared whenever the popover was unmounted — which is always the case
 *  while the sheet is up — so sync and clear fought every pass. The clear
 *  is now guarded on every live source being clear
 *  (`canClearChipPopSnapshots`, exercised in chipPopover.test.ts). */
describe("goal sheet delete confirms (PF review)", () => {
  it("guards the chip popover snapshot clear on every live source", async () => {
    const goals = await source("./CategoryGoals.tsx");
    // The snapshot sync from live state is unchanged...
    expect(goals).toContain(
      "if (confirmDeleteFor && confirmDeleteFor !== shownConfirmFor) setShownConfirmFor(confirmDeleteFor);",
    );
    expect(goals).toContain("if (confirmDeleteSubject && !shownConfirmSubject) setShownConfirmSubject(true);");
    // ...but the clear only runs when unmounted AND all live sources clear.
    expect(goals).toContain("canClearChipPopSnapshots({");
    expect(goals).toContain("mounted: chipPopPresence.mounted,");
    expect(goals).toContain("chipMenuFor: !!chipMenuFor,");
    expect(goals).toContain("confirmDeleteFor: !!confirmDeleteFor,");
    expect(goals).toContain("confirmDeleteSubject,");
    expect(goals).not.toContain("if (!chipPopPresence.mounted) {");
  });

  it("goal sheet Delete subject shows the live confirm and Cancel returns", async () => {
    const goals = await source("./CategoryGoals.tsx");
    // The subject sheet header's Delete sets the live subject confirm
    // (while the chip popover is unmounted behind the sheet).
    const del =
      /aria-label=\{`Delete subject \$\{categoryName\}`\}[\s\S]*?setConfirmDeleteSubject\(true\);/.exec(goals)?.[0] ??
      "";
    expect(del).toContain("setGoalMenuFor(null);");
    expect(del).toContain("setConfirmDeleteSubject(true);");
    // The confirm renders from live state inside the sheet.
    expect(goals).toContain("<Collapse open={confirmDeleteSubject}>");
    expect(goals).toContain("{subjectDeleteConfirm()}");
    // Cancel clears the live confirm (the guarded snapshot clear then runs).
    const confirm = /function subjectDeleteConfirm\(\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(confirm).toContain("setConfirmDeleteSubject(false);\n            focusAfterConfirm();");
  });

  it("heading sheet Delete heading shows the live confirm and Cancel returns", async () => {
    const goals = await source("./CategoryGoals.tsx");
    // The heading sheet's own menu sets the live heading confirm; it is
    // deliberately not anchored to the chip popover while its sheet is up.
    expect(goals).toContain("onClick={() => setConfirmDeleteFor(sheetGroup.id)}");
    expect(goals).toContain(
      '!!confirmDeleteFor && !(sheetTarget?.kind === "group" && sheetTarget.groupId === confirmDeleteFor)',
    );
    // The confirm renders from live state inside the sheet.
    expect(goals).toContain("<Collapse open={confirmDeleteFor === sheetGroup.id}>");
    expect(goals).toContain("{groupDeleteConfirm(sheetGroup)}");
    // Cancel clears the live confirm (the guarded snapshot clear then runs).
    const confirm = /function groupDeleteConfirm\(group: GoalGroup\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(confirm).toContain("setConfirmDeleteFor(null);\n            focusAfterConfirm();");
  });

  it("closeSheet clears both live confirms so the guarded clear still runs on close", async () => {
    const goals = await source("./CategoryGoals.tsx");
    const close = /function closeSheet\(\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(close).toContain("setConfirmDeleteFor(null);");
    expect(close).toContain("setConfirmDeleteSubject(false);");
  });
});
