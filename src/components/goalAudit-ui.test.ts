import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

/** GQ-01 pass 1: audit fixes around the goal chips/sheet. */
describe("goal audit pass 1 UI", () => {
  it("bounds the goal sheet height so a long list scrolls inside it instead of pushing the header off-screen", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('panel-sheet goal-sheet relative flex max-h-[92dvh]');
    // The scroll area stays the flex-1 min-h-0 child that engages under the bound.
    expect(goals).toContain('className="min-h-0 flex-1 overflow-y-auto overscroll-contain');
  });

  it("gives the sheet's Out an Undo that relinks the task into its heading", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('notify("Removed from heading"');
    expect(goals).toContain("if (link) actions.moveTaskToGoalGroup(task.id, link)");
  });

  it("confirms every goal move with a toast naming the destination", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('notify("Moved out of heading", "success")');
    expect(goals).toContain("notify(`Moved to ${group.title}`, \"success\")");
    expect(goals).toContain("notify(`Moved to ${cat.name} goals`, \"success\")");
    expect(goals).toContain("notify(`Moved to ${group.title} (${cat.name})`, \"success\")");
  });

  it("buzzes on a goal tick exactly like a task tick, and checks a completed chip", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('import { success } from "../lib/haptics";');
    expect(goals).toContain("if (isOpen) success();");
    expect(goals).toContain("chip.done === chip.total");
    const shared = await source("./SharedView.tsx");
    expect(shared).toContain("chip.done === chip.total");
    // Long shared goal titles wrap in the sheet instead of truncating away.
    expect(shared).toContain("min-w-0 flex-1 break-words text-[14px]");
  });

  it("arms the chip long-press only for a primary-button press", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('if (e.pointerType === "mouse" && e.button !== 0) return;');
  });

  it("scopes the popup outside-tap exemption to this instance's own triggers", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain(
      "if (trigger && (rootRef.current?.contains(trigger) || sheetRef.current?.contains(trigger))) return;",
    );
  });

  it("clears a pending add-field focus when the sheet closes", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("pendingFocusAdd.current = false;");
    const close = /function closeSheet\(\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(close).toContain("pendingFocusAdd.current = false");
  });

  it("blurs the add field after Escape so Android Back (Escape) can still close the sheet", async () => {
    const field = await source("./GoalAddField.tsx");
    const escape = /else if \(e\.key === "Escape"\) \{([\s\S]*?)\n    \}/.exec(field)?.[1] ?? "";
    expect(escape).toContain('dispatch({ type: "cancel" })');
    expect(escape).toContain("e.currentTarget.blur()");
  });

  it("lets a board task join or leave a heading of its own subject from its menu", async () => {
    const row = await source("./TaskRow.tsx");
    expect(row).toContain("groupsForCategory(data.goalGroups, task.categoryId)");
    expect(row).toContain("Add to heading {heading.title}");
    expect(row).toContain("Remove from heading");
    expect(row).toContain("actions.moveTaskToGoalGroup(task.id, heading.id)");
    expect(row).toContain("actions.moveTaskToGoalGroup(task.id, null)");
    // The menu scrolls when a subject has many headings.
    expect(row).toContain("max-h-[70dvh] w-48 origin-top-right overflow-y-auto");
  });

  it("resolves add-to-heading links against live groups in the store", async () => {
    const store = await source("../state/store.tsx");
    expect(store).toContain("resolveGoalGroupLink(d, categoryId, groupId)");
    expect(store).toContain("resolveGoalGroupLink(d, categoryId, goalGroupId)");
  });
});
