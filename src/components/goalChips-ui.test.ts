import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

/** GR-01: one compact chip per subject/heading instead of a row per goal. */
describe("goal chips UI (GR-01)", () => {
  it("renders a wrap row of small chips with name + progress, and no per-goal rows on the day view", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("goalChipsForCategory(data, categoryId, displayDate)");
    expect(goals).toContain('className="flex flex-wrap items-center gap-1"');
    expect(goals).toContain("goal-chip-pill");
    expect(goals).toContain("{chip.title}");
    expect(goals).toContain("{chip.done}/{chip.total}");
    expect(goals).toContain("Long-press for options.");
    // The day-view markup (the component's own return, sheet excluded)
    // holds no per-goal rows and no add fields: those live only in the sheet.
    const returnAt = goals.indexOf("\n  return (\n    <>");
    expect(returnAt).toBeGreaterThan(0);
    const dayPart = goals.slice(returnAt);
    expect(dayPart).not.toContain("Mark goal achieved");
    expect(dayPart).not.toContain("<GoalAddField");
    expect(dayPart).not.toContain("row(g,");
  });

  it("opens a bottom sheet from a chip tap, with tick / add / edit / reorder / move / delete-undo", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('role="dialog"');
    expect(goals).toContain('aria-modal="true"');
    expect(goals).toContain("panel-sheet goal-sheet");
    expect(goals).toContain("createPortal(");
    expect(goals).toContain("openSheet(chip.target)");
    // Tick, edit in place, reorder, move between subjects, delete with undo.
    expect(goals).toContain("actions.achieveGoal(g.id)");
    expect(goals).toContain("actions.unachieveGoal(g.id)");
    expect(goals).toContain('aria-label="Edit goal"');
    expect(goals).toContain("Move up");
    expect(goals).toContain("actions.moveGoalToSubject(g.id, cat.id, null)");
    expect(goals).toContain("actions.moveGoalToSubject(g.id, cat.id, group.id)");
    expect(goals).toContain("actions.deleteGoal(g.id)");
    expect(goals).toContain('notify("Goal deleted"');
    // One-tap add field whose Enter keeps the keyboard open (GoalAddField).
    expect(goals).toContain("<GoalAddField");
    const field = await source("./GoalAddField.tsx");
    expect(field).toContain('e.key === "Enter"');
    expect(field).toContain(".focus({ preventScroll: true })");
  });

  it("shows the subject sheet's groups and their day tasks (GG lane) inside the sheet", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("groups.map((group) => groupSection(group))");
    expect(goals).toContain("tasksInGroup(data.tasks, group.id, displayDate)");
    expect(goals).toContain("actions.toggleTask(task.id)");
    expect(goals).toContain("actions.moveTaskToGoalGroup(task.id, null)");
    expect(goals).toContain("showKindToggle");
  });

  it("has a + chip that creates a new heading, opening it for renaming", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('aria-label="New goal group"');
    expect(goals).toContain("onClick={createGroup}");
    expect(goals).toContain('actions.addGoalGroup(categoryId, "New group")');
    expect(goals).toContain("findUntouchedNewGroup(data, categoryId)");
    expect(goals).toContain('data-group-rename={sheetGroup.id}');
  });

  it("long-presses a chip into rename / delete, asking keep-items vs delete-items for headings", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("CHIP_LONG_PRESS_MS");
    expect(goals).toContain("window.setTimeout(");
    expect(goals).toContain("pressFired.current = true");
    expect(goals).toContain("if (pressFired.current)");
    expect(goals).toContain("onPointerDown={() => startChipPress(chip.target)}");
    expect(goals).toContain("onContextMenu=");
    expect(goals).toContain("Rename heading");
    expect(goals).toContain("Delete heading");
    expect(goals).toContain("Rename subject");
    expect(goals).toContain("Keep items");
    expect(goals).toContain("Delete items");
    expect(goals).toContain('actions.deleteGoalGroup(group.id, "keep")');
    expect(goals).toContain('actions.deleteGoalGroup(group.id, "delete")');
    expect(goals).toContain("actions.undoDeleteGoalGroup(snapshot ?? undefined)");
    expect(goals).toContain("actions.updateCategory(categoryId, { name: text })");
  });

  it("keeps every chip a 44px touch target with a small pill inside", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("min-h-11 min-w-11 shrink-0 items-center justify-center px-1");
    const styles = await source("../motion/pages.css");
    expect(styles).toContain(".goal-chip-pill");
    expect(styles).toContain("height: 32px");
    expect(styles).toContain(".goal-sheet");
  });

  it("opens the subject sheet from the header Add goal, focusing its add field", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('setSheetTarget({ kind: "standalone", categoryId })');
    expect(goals).toContain("data-goal-add-for={categoryId}");
    expect(goals).toContain("pendingFocusAdd.current = true");
    const view = await source("./DayView.tsx");
    expect(view).toContain("focusAddSignal={goalFocus?.categoryId === cat.id ? goalFocus.seq : 0}");
    expect(view).toContain("<CategoryGoals");
  });

  it("collapses the shared view's goals to read-only chips behind a sheet", async () => {
    const shared = await source("./SharedView.tsx");
    expect(shared).toContain("sharedGoalChips(goals, data.categories)");
    expect(shared).toContain("data-goal-chips");
    expect(shared).toContain("{chip.done}/{chip.total}");
    expect(shared).toContain('aria-label={`Goals: ${selectedGoalChip.name}`}');
    expect(shared).toContain("sharedGoalLabel(goal)");
    // Still read-only: no store actions anywhere in the shared view.
    expect(shared).not.toContain("actions.");
    expect(shared).not.toContain("useStore");
  });
});
