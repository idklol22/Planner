import { describe, expect, it } from "vitest";
import { defaultData, makeTask, type Task } from "../domain/model";
import type { TaskRow } from "../storage/hub";
import { applyRemoteRow, taskToRow } from "./mapping";

const NOW = "2026-12-12T10:00:00.000Z";

const task = (extra: Partial<Task> = {}): Task => ({
  ...makeTask("2026-12-12", "Grouped", 0),
  id: "t1",
  updatedAt: NOW,
  ...extra,
});

describe("task goalGroupId sync mapping (GG-01)", () => {
  it("taskToRow emits the link, and null when ungrouped", () => {
    expect(taskToRow(task({ goalGroupId: "g1" })).goalGroupId).toBe("g1");
    expect(taskToRow(task()).goalGroupId).toBeNull();
  });

  it("a remote row carrying the link sets it locally", () => {
    const row = taskToRow(task({ goalGroupId: "g1" }));
    const next = applyRemoteRow(defaultData(), "task", row, NOW);
    expect(next.tasks[0].goalGroupId).toBe("g1");
  });

  it("an explicit null on the wire clears the local link", () => {
    const local = task({ goalGroupId: "g1" });
    const data = { ...defaultData(), tasks: [local] };
    const row: TaskRow = { ...taskToRow(task()), goalGroupId: null };
    expect(applyRemoteRow(data, "task", row, NOW).tasks[0].goalGroupId).toBeUndefined();
  });

  it("a hub that predates the column (key absent) keeps the local link", () => {
    const local = task({ goalGroupId: "g1", title: "Local" });
    const data = { ...defaultData(), tasks: [local] };
    const row = taskToRow(task({ title: "Remote" })) as unknown as Record<string, unknown>;
    delete row.goalGroupId;
    const next = applyRemoteRow(data, "task", row as unknown as TaskRow, NOW);
    expect(next.tasks[0].title).toBe("Remote");
    expect(next.tasks[0].goalGroupId).toBe("g1");
  });
});
