import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

describe("goal groups UI (GG-01 + review fixes, GR-01 chips)", () => {
  it("shows each group as a compact chip (title + done/total) opening a sheet, never inline", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("goalChipsForCategory(data, categoryId, displayDate)");
    expect(goals).toContain("data-goal-chips={categoryId}");
    expect(goals).toContain("goal-chip-pill");
    expect(goals).toContain("{chip.done}/{chip.total}");
    expect(goals).toContain("data-goal-sheet");
    expect(goals).toContain("panel-sheet goal-sheet");
    expect(goals).toContain("goalGroupProgress(data, group.id, displayDate)");
    expect(goals).toContain("tasksInGroup(data.tasks, group.id, displayDate)");
    expect(goals).toContain("openGoalsInGroup");
    // GR-01: no inline expansion on the day view any more.
    expect(goals).not.toContain("isGoalGroupExpanded(group)");
  });

  it("grouped tasks toggle the shared task object and open its page", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("actions.toggleTask(task.id)");
    // Opening a task closes the sheet first: the portalled sheet would cover
    // the task page (it paints above #root) and keep its focus trap.
    expect(goals).toContain("onClick={() => openTaskFromSheet(task.id)}");
    expect(goals).toContain("function openTaskFromSheet(id: string) {");
    expect(goals).toContain("closeForTaskNavigation();");
    expect(goals).toContain("actions.moveTaskToGoalGroup(task.id, null)");
  });

  it("goals move in and out of a group from their overflow menu", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("Move out of heading");
    expect(goals).toContain("Move to {group.title}");
    expect(goals).toContain("actions.moveGoalToGroup(g.id, null)");
    expect(goals).toContain("actions.moveGoalToGroup(g.id, group.id)");
    expect(goals).toContain("Goal options:");
    // GR-01: moves between subjects ride the same menu.
    expect(goals).toContain("Move to {cat.name} goals");
    expect(goals).toContain("actions.moveGoalToSubject(g.id, cat.id, null)");
    expect(goals).toContain("actions.moveGoalToSubject(g.id, cat.id, group.id)");
  });

  it("deleting a group asks keep-items vs delete-items first, with explicit board consequences", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("Keep items");
    expect(goals).toContain("Delete items");
    expect(goals).toContain('actions.deleteGoalGroup(group.id, "keep")');
    expect(goals).toContain('actions.deleteGoalGroup(group.id, "delete")');
    // Review 6: the wording must say linked tasks are deleted from the main board too.
    expect(goals).toContain("are also deleted from the");
    expect(goals).toContain("main day board, including subtasks and archived linked tasks");
    expect(goals).toContain("including subtasks and archived linked tasks");
    expect(goals).toContain("tasks stay on the main day board");
  });

  it("has a persistent add field on the goals area and inside each group", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("<GoalAddField");
    expect(goals).toContain("showKindToggle");
    expect(goals).toContain("actions.addGoal(categoryId, text, group.id)");
    expect(goals).toContain("actions.addTask(frozenDate, text, categoryId, null, group.id)");
    expect(goals).toContain("actions.addGoal(categoryId, text)");
    expect(goals).toContain("actions.addGoalGroup(categoryId");
    // Review 2: the live DayView date must never be used directly for a grouped task.
    expect(goals).not.toContain("actions.addTask(addDate");
  });

  it("the persistent field adds on Enter, stays focused, and toggles goal/task without blurring", async () => {
    const field = await source("./GoalAddField.tsx");
    expect(field).toContain('e.key === "Enter"');
    expect(field).toContain('enterKeyHint="send"');
    expect(field).toContain(".focus({ preventScroll: true })");
    expect(field).toContain("aria-pressed={kind === option}");
    expect(field).toContain("Add as ${option}");
    expect(field).toContain("data-goal-add-field");
  });

  it("DayView hands its day and task opener to the goals area", async () => {
    const view = await source("./DayView.tsx");
    expect(view).toContain("date={date}");
    expect(view).toContain("onOpenTask={onOpenTask}");
  });

  // ── Review 1: ONE goal-adding path, coordinated with the outside-tap guard ──
  it("has no goal InlineAdd left: the header Add-goal focuses the persistent field", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).not.toContain("<InlineAdd");
    expect(goals).not.toContain('placeholder="New goal"');
    expect(goals).toContain("focusAddSignal");
    expect(goals).toContain("data-goal-add-for={categoryId}");
    expect(goals).toContain("pendingFocusAdd");
    const view = await source("./DayView.tsx");
    expect(view).toContain("onFocusGoal");
    expect(view).toContain("focusAddSignal={goalFocus?.categoryId === cat.id ? goalFocus.seq : 0}");
    expect(view).not.toContain('onAdd(cat.id, "goal")');
  });

  it("marks the persistent field keep-tap so the DayView guard never swallows Add/toggle taps", async () => {
    const field = await source("./GoalAddField.tsx");
    // Input, Add button and both kind-toggle buttons carry the marker.
    expect(field.match(/data-inline-add-keep-tap/g)?.length ?? 0).toBeGreaterThanOrEqual(3);
    expect(field).toContain("data-inline-add-field");
    const view = await source("./DayView.tsx");
    expect(view).toContain('[data-goal-add-field]');
    expect(view).toContain("[data-inline-add-field],[data-goal-add-field]");
  });

  // ── Review 2: GoalAddField reuses the InlineAdd draft lifecycle ──
  it("reuses reduceDraft with keyboard-inset scrolling after successive adds", async () => {
    const field = await source("./GoalAddField.tsx");
    expect(field).toContain("reduceDraft");
    expect(field).toContain("emptyDraft");
    expect(field).toContain("useKeyboardInset");
    // Only the focused field scrolls: one field per heading shares the inset.
    expect(field).toContain("if (keyboard > 0 && document.activeElement === inputRef.current) {");
    expect(field).toContain('inputRef.current?.scrollIntoView({ block: "center", inline: "nearest" })');
    // Submit must scroll back into view, not just focus with preventScroll.
    const submit = /function submit\(\) \{([\s\S]*?)\n  \}/.exec(field)?.[1] ?? "";
    expect(submit).toContain("scrollToField()");
    expect(submit).toContain('dispatch({ type: "enter" })');
  });

  it("freezes the task date per draft and saves on every escape route", async () => {
    const field = await source("./GoalAddField.tsx");
    expect(field).toContain("frozenDateRef");
    expect(field).toContain('reason: "day-change"');
    expect(field).toContain('reason: "blur"');
    expect(field).toContain('reason: "unmount"');
    expect(field).toContain('reason: "background"');
    expect(field).toContain('reason: "keyboard-hide"');
    expect(field).toContain("visibilitychange");
    expect(field).toContain("pagehide");
    expect(field).toContain("onAddRef.current(result.save");
  });

  // ── Review 3: no permanent add row in empty categories ──
  it("renders nothing for a category with no goal content until revealed", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("const hasGoalContent = open.length > 0 || done.length > 0 || groups.length > 0;");
    // GR-01: an open (or closing) sheet keeps the component mounted even when
    // its last goal is deleted inside it.
    expect(goals).toContain("if (!hasGoalContent && !addRevealed && !sheetPresence.mounted) return null;");
    expect(goals).toContain("setAddRevealed(true)");
  });

  // ── Review 4: group creation/rename in place, deduped, Escape-guarded ──
  it("creates a group directly in rename mode in its sheet, text selected and scrolled to", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("findUntouchedNewGroup(data, categoryId)");
    expect(goals).toContain("data-group-rename={sheetGroup.id}");
    expect(goals).toContain("input.select()");
    expect(goals).toContain("scrollIntoView({ block: \"center\"");
    expect(goals).toContain("setEditingGroup(id);");
    expect(goals).toContain("setSheetTarget({ kind: \"group\", categoryId, groupId: id })");
    expect(goals).toContain("groupCancelled.current = true");
    expect(goals).toContain("if (groupCancelled.current)");
    // GR-01: the rename input replaces the sheet title (no heading row anymore).
    expect(goals).toContain("Rename replaces the sheet title in place");
  });

  // ── Review 5: de-crowded rows, 44px targets, no hover-only controls ──
  it("keeps reorder/move/delete in one overflow menu and hides Move when it has no offer", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).not.toContain("opacity-0");
    expect(goals).not.toContain("group-hover:opacity-100");
    expect(goals).toContain("const hasMoveOffer = !!g.groupId || destinations.length > 0 || otherSubjects.length > 0;");
    expect(goals).toContain("hasMoveOffer && g.groupId");
    expect(goals).not.toContain("No groups yet");
    expect(goals).toContain('aria-label={`Goal options: ${g.title}`}');
    expect(goals).toContain("Move up");
    expect(goals).toContain("Move down");
  });

  it("uses at least 44px targets for Out, Add and the goal/task toggle", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("min-h-11 min-w-11 shrink-0 items-center justify-center px-3");
    const field = await source("./GoalAddField.tsx");
    // The toggle's one class string renders both goal/task buttons; Add is the other.
    expect(field.match(/min-w-11/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(field).toContain("min-h-11 min-w-11");
  });

  // ── Review 6: destructive actions undoable; popups dismissible ──
  it("undoes goal removal and group deletion via toast snapshots", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("actions.snapshotGoalChange()");
    expect(goals).toContain("actions.undoGoalChange(snapshot ?? undefined)");
    expect(goals).toContain('notify("Goal deleted"');
    expect(goals).toContain("actions.snapshotGoalGroupDelete()");
    expect(goals).toContain("actions.undoDeleteGoalGroup(snapshot ?? undefined)");
  });

  it("closes every popup on outside tap and Escape, and closing the sheet clears them", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("data-goal-popup");
    expect(goals).toContain("data-popup-open=\"true\"");
    expect(goals).toContain('document.addEventListener("pointerdown", onPointerDown, true)');
    expect(goals).toContain('window.addEventListener("keydown", onKeyDown, true)');
    expect(goals).toContain('e.key !== "Escape"');
    expect(goals).toContain("function closeSheet() {");
    expect(goals).toContain("setGoalMenuFor(null);");
    expect(goals).toContain("setConfirmDeleteFor(null);");
  });

  // ── Review 7: grouped tasks show only the day on screen ──
  it("scopes grouped tasks and heading progress to the day on screen", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("tasksInGroup(data.tasks, group.id, displayDate)");
    expect(goals).toContain("goalGroupProgress(data, group.id, displayDate)");
    const domain = await source("../domain/goals.ts");
    expect(domain).toContain("(!date || t.date === date)");
  });

  // ── Review 8: local-only link; hub needs no column, in any deploy order ──
  it("keeps task.goalGroupId off the wire and prunes orphan links on apply", async () => {
    const mapping = await source("../sync/mapping.ts");
    expect(mapping).toContain("goalGroupId deliberately omitted");
    expect(mapping).toContain("(data.goalGroups ?? []).some((g) => g.id === old.goalGroupId");
    const pgStore = await source("../../supabase/functions/hub/pg-store.ts");
    expect(pgStore).not.toContain("goal_group_id");
    expect(pgStore).not.toContain("goalGroupId");
  });

  // ── Review 9 revisited (GR-01): the persisted collapsed flag no longer
  // drives the day view — chips are always compact and the heading's content
  // lives in its sheet, whatever the flag says. ──
  it("has no session expandedOverrides and never expands inline from the flag", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).not.toContain("expandedOverrides");
    expect(goals).not.toContain("isGoalGroupExpanded");
    expect(goals).toContain("const chips = goalChipsForCategory(data, categoryId, displayDate);");
  });
});
