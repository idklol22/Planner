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
    // Undo only while the task is still unlinked: a newer link must win.
    expect(goals).toContain("canRestoreTaskLink(current, link)");
    expect(goals).toContain("actions.moveTaskToGoalGroup(task.id, link)");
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
    expect(goals).toContain('import { success, tap } from "../lib/haptics";');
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

/** GQ-01 pass 1 follow-up: second review of the audit commit above. */
describe("goal audit pass 1 follow-up UI", () => {
  it("saves heading/subject renames when the sheet or popover dismisses, not only goal edits", async () => {
    const goals = await source("./CategoryGoals.tsx");
    const close = /function closeSheet\(\) \{([\s\S]*?)\n  \}/.exec(goals)?.[1] ?? "";
    expect(close).toContain("if (editingGroup) saveGroupTitle();");
    expect(close).toContain("if (editingSubject) saveSubjectName();");
    const closeAll = /const closeAllPopups = useCallback\(\(\) => \{([\s\S]*?)\}, \[/.exec(goals)?.[1] ?? "";
    expect(closeAll).toContain("if (editingSubject) saveSubjectName();");
  });

  it("lets a rename input inside the chip popover own Escape instead of closing the whole menu", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("chipPopRef.current?.contains(active)");
  });

  it("scopes long-press click suppression to the fired chip within a short window", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("chipClickSuppressed(pressFire.current, chip.id, Date.now())");
    expect(goals).toContain("? { chipId: chip.id, firedAt: Date.now() }");
    expect(goals).not.toContain("pressFired");
    const helper = await source("./chipPress.ts");
    expect(helper).toContain("elapsed >= 0 && elapsed <= CHIP_CLICK_SUPPRESS_MS");
  });

  it("arms the context-menu latch only for touch/pen and clears it on keyboard activation", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("contextMenuArmsSuppression(lastPointerType.current)");
    expect(goals).toContain("lastPointerType.current = e.pointerType || null;");
    expect(goals).toContain("onAuxClick={() => {");
    expect(goals).toContain("lastPointerType.current = null;");
    const helper = await source("./chipPress.ts");
    expect(helper).toContain('return pointerType === "touch" || pointerType === "pen";');
  });

  it("marks sheet backdrops keep-tap so the day guard never eats the closing tap", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals.match(/data-inline-add-keep-tap/g)?.length ?? 0).toBeGreaterThanOrEqual(6);
    // The chip popover is portalled outside any keep-tap ancestor, so both it
    // and its backdrop need the marker or the first tap on them is swallowed.
    expect(goals).toMatch(/aria-label="Close goals menu"[\s\S]{0,120}data-inline-add-keep-tap/);
    expect(goals).toMatch(/data-chip-popover="true"[\s\S]{0,120}data-inline-add-keep-tap/);
    const shared = await source("./SharedView.tsx");
    expect(shared).toContain("data-inline-add-keep-tap");
  });

  it("wraps long goal/task titles inside the sheet instead of one-line truncating them", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).not.toContain("day-title-wrap");
    expect(goals).toContain("[overflow-wrap:anywhere]");
    expect(goals).toContain("line-through decoration-faint");
  });

  it("spells out what archiving a subject does to its tasks, and scrolls the edit field into view", async () => {
    const goals = await source("./CategoryGoals.tsx");
    // Verified: archived-category tasks stay on the day under Inbox
    // (sectionsForDay's loose bucket), so the confirm says exactly that.
    expect(goals).toContain("Its tasks keep showing on the day");
    expect(goals).toContain("under Inbox, while it is archived");
    expect(goals).toContain('onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center", inline: "nearest" })}');
  });

  it("shows an empty state in an empty heading sheet", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("No goals or tasks in this heading yet. Add the first one below.");
  });

  it("clamps the chip popover to the visual viewport so the keyboard cannot cover it", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("placeChipPopover(");
    expect(goals).toContain("top: vv?.offsetTop ?? 0");
    expect(goals).toContain("left: vv?.offsetLeft ?? 0");
    expect(goals).toContain('window.visualViewport?.addEventListener("resize", place)');
  });

  it("traps Tab inside the chip popover and returns focus to its chip", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("useDialogFocus(chipPopOpen, chipPopRef, chipPopRef, chipPopReturnRef)");
    expect(goals).toContain("chipPopReturnRef.current = chipRefs.current.get(chip.id) ?? null;");
    expect(goals).toMatch(/ref=\{chipPopRef\}\s+tabIndex=\{-1\}/);
  });
});
