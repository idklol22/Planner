import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

/** GQ-03 pass 3: unmount safety, empty states, a11y labels and the two QoL
 *  additions (other-day hint, direct heading move). */
describe("goal pass 3 UI", () => {
  it("flushes an in-progress rename/edit when the sheet unmounts without a blur", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("const flushOnUnmount = useRef<() => void>(() => {});");
    expect(goals).toContain("useEffect(() => () => flushOnUnmount.current(), []);");
    expect(goals).toContain("flushOnUnmount.current = flushEdits;");
    // The hook must be above the early return, or an empty category (where the
    // day remount can still be mid-rename through the header Add goal flow)
    // would skip it.
    const effectAt = goals.indexOf("useEffect(() => () => flushOnUnmount.current(), []);");
    const early = goals.indexOf(
      "if (!hasGoalContent && !addRevealed && !sheetPresence.mounted) return null;",
    );
    expect(effectAt).toBeGreaterThan(-1);
    expect(effectAt).toBeLessThan(early);
  });

  it("does not claim the subject is empty while headings hold goals", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("{open.length === 0 && done.length === 0 && groups.length === 0 && (");
  });

  it("labels the options buttons as menus and the goal title as an edit", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals.match(/aria-haspopup="menu"/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(goals).toContain("aria-label={`Edit goal: ${g.title}`}");
  });

  it("shows how many heading tasks sit on other days in both heading lists", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("tasksInGroupOnOtherDays(data.tasks, group.id, displayDate)");
    expect(goals).toContain("tasksInGroupOnOtherDays(data.tasks, sheetGroup.id, displayDate)");
    expect(goals).toContain("{otherDayTasks} more on other days");
  });

  it("moves a linked board task straight to another heading, with a guarded Undo", async () => {
    const row = await source("./TaskRow.tsx");
    expect(row).toContain("headingLinkItem(heading, linkedHeading?.id ?? null)");
    expect(row).toContain("Move to heading {heading.title}");
    expect(row).toContain("Add to heading {heading.title}");
    // A relinked task is only moved back while the move's own link is current.
    expect(row).toContain("canUndoTaskLink(current, heading.id)");
    expect(row).toContain("actions.moveTaskToGoalGroup(task.id, from)");
  });

  it("positions the chip popover with the visual-viewport height cap", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("maxHeight: chipPopPos.maxHeight");
    // Measure the natural height: offsetHeight may already be clipped.
    expect(goals).toContain("height: el.scrollHeight");
  });
});
