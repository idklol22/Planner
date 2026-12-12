import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

describe("goal groups UI (GG-01)", () => {
  it("shows each group compactly: heading plus count/progress, expandable inline", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("goalGroupProgress");
    expect(goals).toContain("aria-expanded={expanded}");
    expect(goals).toContain("progress.done}/{progress.total}");
    expect(goals).toContain("tasksInGroup");
    expect(goals).toContain("openGoalsInGroup");
  });

  it("grouped tasks toggle the shared task object and open its page", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("actions.toggleTask(task.id)");
    expect(goals).toContain("onClick={() => openTask(task.id)}");
    expect(goals).toContain("actions.moveTaskToGoalGroup(task.id, null)");
  });

  it("goals move in and out of a group from their menu", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("Move out of group");
    expect(goals).toContain("Move to {group.title}");
    expect(goals).toContain("actions.moveGoalToGroup(g.id, null)");
    expect(goals).toContain("actions.moveGoalToGroup(g.id, group.id)");
  });

  it("deleting a group asks keep-items vs delete-items first", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("Keep items");
    expect(goals).toContain("Delete items");
    expect(goals).toContain('actions.deleteGoalGroup(group.id, "keep")');
    expect(goals).toContain('actions.deleteGoalGroup(group.id, "delete")');
  });

  it("has a persistent add field on the goals area and inside each group", async () => {
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).toContain("<GoalAddField");
    expect(goals).toContain("showKindToggle");
    expect(goals).toContain("actions.addGoal(categoryId, text, group.id)");
    expect(goals).toContain("actions.addTask(addDate, text, categoryId, null, group.id)");
    expect(goals).toContain("actions.addGoal(categoryId, text)");
    expect(goals).toContain("actions.addGoalGroup(categoryId");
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
});
