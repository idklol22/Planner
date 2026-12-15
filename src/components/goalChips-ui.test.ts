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
    expect(goals).toContain("openSheet(chip.target, chipRefs.current.get(chip.id) ?? null)");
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
    expect(goals).toContain('aria-label="New heading"');
    expect(goals).toContain("onClick={(e) => createGroup(e.currentTarget)}");
    expect(goals).toContain('actions.addGoalGroup(categoryId, "New heading")');
    expect(goals).toContain("findUntouchedNewGroup(data, categoryId)");
    expect(goals).toContain('data-group-rename={sheetGroup.id}');
  });

  it("long-presses a chip into rename / delete, asking keep-items vs delete-items for headings", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("CHIP_LONG_PRESS_MS");
    expect(goals).toContain("window.setTimeout(");
    // GQ pass 1 follow-up: suppression is chip + timestamp scoped (chipPress.ts),
    // so a press released off-chip cannot swallow a later genuine click.
    expect(goals).toContain("pressFire.current = { chipId, firedAt: Date.now() }");
    expect(goals).toContain("chipClickSuppressed(pressFire.current, chip.id, Date.now())");
    expect(goals).not.toContain("pressFired");
    // GQ pass 1: only a primary-button press arms the long-press.
    expect(goals).toContain('if (e.pointerType === "mouse" && e.button !== 0) return;');
    expect(goals).toContain("startChipPress(chip.target)");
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
    // The snapshot chip keeps the label while the sheet animates out.
    expect(shared).toContain('aria-label={`Goals: ${shownGoalChip.name}`}');
    expect(shared).toContain("sharedGoalLabel(goal)");
    // Still read-only: no store actions anywhere in the shared view.
    expect(shared).not.toContain("actions.");
    expect(shared).not.toContain("useStore");
  });

  // ── Review fixes (01-GR-goals-rehaul) ──

  it("returns from a heading sheet to the subject sheet with Back (review 1)", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("function backToSubjectSheet()");
    expect(goals).toContain('aria-label={`Back to ${categoryName} goals`}');
    expect(goals).toContain("onClick={backToSubjectSheet}");
    expect(goals).toContain("<ChevronLeft size={18} aria-hidden />");
    expect(goals).toContain("Back");
    // The transition saves in-flight edits, lands on the standalone sheet,
    // and puts focus on the sheet container.
    const back = /function backToSubjectSheet\(\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(back).toContain("saveEdit()");
    expect(back).toContain("saveGroupTitle()");
    expect(back).toContain('setSheetTarget({ kind: "standalone", categoryId })');
    expect(back).toContain("setConfirmDeleteFor(null)");
    expect(back).toContain("sheetRef.current?.focus({ preventScroll: true })");
    // Heading rows inside the subject sheet still navigate to one heading;
    // Back is the way back (no Close + reopen, no lost place).
    expect(goals).toContain(
      'onClick={(e) => openSheet({ kind: "group", categoryId, groupId: group.id }, e.currentTarget)}',
    );
  });

  it("deletes the subject chip by archiving with confirm + Undo, in menu and sheet header (review 2)", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("function deleteSubjectWithUndo()");
    expect(goals).toContain("actions.archiveCategory(categoryId, true)");
    expect(goals).toContain("actions.archiveCategory(categoryId, false)");
    expect(goals).toContain('notify("Subject archived"');
    expect(goals).toContain("Delete subject");
    expect(goals).toContain("onClick={() => setConfirmDeleteSubject(true)}");
    // Exposed in both surfaces: long-press menu button and sheet header button.
    expect(goals.match(/Delete subject \$\{categoryName\}/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    // Confirm first, spelling out that goals/headings survive for restore.
    expect(goals).toContain("function subjectDeleteConfirm()");
    expect(goals).toContain("its goals and headings are kept");
    expect(goals).toContain("restore it from Archive or with Undo");
    const del = /function deleteSubjectWithUndo\(\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(del).toContain("closeSheet()");
    expect(del).toContain("setChipMenuFor(null)");
  });

  it("renders the chip menu and delete confirms in a portalled popover anchored to the chip (review 3)", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain('data-chip-popover="true"');
    expect(goals).toContain("ref={chipPopRef}");
    expect(goals).toContain("chipRefs.current.set(chip.id, el)");
    expect(goals).toContain("chipRefs.current.get(anchorId)?.getBoundingClientRect()");
    expect(goals).toContain("window.innerHeight");
    expect(goals).toContain('window.addEventListener("scroll", place, true)');
    expect(goals).toContain("origin-bottom-left");
    expect(goals).toContain("origin-top-left");
    expect(goals).toContain('aria-label="Close goals menu"');
    expect(goals).toContain("day-backdrop fixed inset-0 z-10");
    expect(goals).toContain("day-pop fixed z-20");
    // The day-view return ports the menu/confirm out of the flow: the old
    // in-flow menu block under the chips is gone.
    const returnAt = goals.indexOf("\n  return (\n    <>");
    expect(returnAt).toBeGreaterThan(0);
    const dayPart = goals.slice(returnAt);
    expect(dayPart).toContain("createPortal(");
    expect(dayPart).toContain("data-chip-popover");
    expect(dayPart).not.toContain("relative z-20 mb-1 mt-1");
    expect(dayPart).not.toContain("groupDeleteConfirm(confirmGroup)}");
  });

  it("focuses the sheet container on open, keeping the Add-goal field focus (review 4)", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain(
      "useDialogFocus(dialogFocusActive(sheetTarget, sheetPresence.closing), sheetRef, sheetRef, sheetReturnRef)",
    );
    const shared = await source("./SharedView.tsx");
    // Focus is claimed on the live target (null while the sheet animates
    // out, so never during the exit) and returns to the chip that opened it.
    expect(shared).toContain(
      "useDialogFocus(!!selectedGoalChip, goalSheetRef, goalSheetRef, goalSheetReturnRef)",
    );
    // The header Add-goal flow still claims focus after the dialog hook.
    expect(goals).toContain("pendingFocusAdd.current = true");
    expect(goals).toContain("input.focus({ preventScroll: true })");
  });

  it("uses subject/heading wording in every visible string and aria-label (review 5)", async () => {
    const goals = await source("./CategoryGoals.tsx");
    for (const heading of [
      "Rename heading",
      "Delete heading",
      "Add to heading",
      "Move out of heading",
      "Open heading",
      "Delete items in heading",
      "Heading options for",
      "Heading menu",
      'aria-label="Heading name"',
      'aria-label="New heading"',
      'notify("Heading deleted"',
      'notify("Heading and its items deleted"',
      'actions.addGoalGroup(categoryId, "New heading")',
      '?? "Heading"',
    ]) {
      expect(goals).toContain(heading);
    }
    for (const old of [
      '"Rename group"',
      "Rename group",
      "Delete group",
      "New goal group",
      "Add to group",
      "Move out of group",
      "Open group",
      "Group name",
      "Group options for",
      "Group menu",
      "Delete items in group",
      '"Group deleted"',
      "Group and its items deleted",
      '"New group"',
    ]) {
      expect(goals).not.toContain(old);
    }
  });
});
