import { describe, expect, it } from "vitest";
import { defaultData, makeCategory, makeGoal, makeNote, makeTask } from "../domain/model";
import { mapCategory, mapGoal, mapTask, patchNote } from "./store";

/** A row from a hub whose clock is ahead of this device's. */
const FUTURE = "2099-06-01T12:00:00.000Z";
const beatsFuture = (stamp: string) => Date.parse(stamp) > Date.parse(FUTURE);

function futureData() {
  const note = { ...makeNote("task-1"), updatedAt: FUTURE };
  return {
    ...defaultData(),
    tasks: [
      {
        ...makeTask("2026-11-20", "Task", 0),
        id: "task-1",
        updatedAt: FUTURE,
        note,
      },
      { ...makeTask("2026-11-20", "Untouched", 1), id: "task-2", updatedAt: FUTURE },
    ],
    categories: [{ ...makeCategory("Subject", 0), id: "cat-1", updatedAt: FUTURE }],
    goals: [{ ...makeGoal("cat-1", "Goal", 0), id: "goal-1", updatedAt: FUTURE }],
  };
}

describe("local edits outrank the stored row's stamp", () => {
  it("stamps a task edit newer than a future-dated task", () => {
    const next = mapTask(futureData(), "task-1", (t) => ({ ...t, title: "Edited" }));
    expect(next.tasks[0].title).toBe("Edited");
    expect(beatsFuture(next.tasks[0].updatedAt)).toBe(true);
    expect(next.tasks[1].updatedAt).toBe(FUTURE);
  });

  it("stamps a note edit newer than the future-dated note and its task", () => {
    const next = patchNote(futureData(), "task-1", (n) => ({ ...n, content: "Hello" }));
    expect(next.tasks[0].note?.content).toBe("Hello");
    expect(beatsFuture(next.tasks[0].note!.updatedAt)).toBe(true);
    expect(beatsFuture(next.tasks[0].updatedAt)).toBe(true);
  });

  it("stamps category and goal edits newer than future-dated rows", () => {
    const data = futureData();
    const category = mapCategory(data, "cat-1", (c) => ({ ...c, name: "Renamed" }));
    expect(category.categories[0].name).toBe("Renamed");
    expect(beatsFuture(category.categories[0].updatedAt)).toBe(true);

    const goal = mapGoal(data, "goal-1", (g) => ({ ...g, title: "Changed" }));
    expect(goal.goals[0].title).toBe("Changed");
    expect(beatsFuture(goal.goals[0].updatedAt)).toBe(true);
  });

  it("keeps advancing the stamp on successive edits of the same future-dated row", () => {
    const first = mapTask(futureData(), "task-1", (t) => ({ ...t, title: "First" }));
    const second = mapTask(first, "task-1", (t) => ({ ...t, title: "Second" }));
    expect(Date.parse(second.tasks[0].updatedAt)).toBeGreaterThan(
      Date.parse(first.tasks[0].updatedAt),
    );
  });
});
