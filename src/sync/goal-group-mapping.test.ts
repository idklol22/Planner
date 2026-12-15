import { describe, expect, it } from "vitest";
import { defaultData, makeGoalGroup, makeTask, type AppData, type Task } from "../domain/model";
import type { TaskRow } from "../storage/hub";
import { applyRemoteRow, taskToRow } from "./mapping";

const NOW = "2026-12-12T10:00:00.000Z";

const task = (extra: Partial<Task> = {}): Task => ({
  ...makeTask("2026-12-12", "Grouped", 0),
  id: "t1",
  updatedAt: NOW,
  ...extra,
});

const withGroup = (data: AppData): AppData => ({
  ...data,
  goalGroups: [{ ...makeGoalGroup("c1", "Group", 0), id: "g1" }],
});

describe("task goalGroupId sync mapping (GG-01 review 8: local-only)", () => {
  it("taskToRow never emits the link — it does not ride the hub wire", () => {
    expect(taskToRow(task({ goalGroupId: "g1" })).goalGroupId).toBeUndefined();
    expect("goalGroupId" in taskToRow(task({ goalGroupId: "g1" }))).toBe(false);
    expect(taskToRow(task()).goalGroupId).toBeUndefined();
  });

  it("a remote row carrying an orphan link (group exists only on the other device) is pruned", () => {
    // Cross-device orphan: this device has no group g1, so the task must land
    // ungrouped on the main board — never stranded with an unreachable link.
    const row: TaskRow = { ...taskToRow(task({ title: "Remote" })), goalGroupId: "g1" };
    const next = applyRemoteRow(defaultData(), "task", row, NOW);
    expect(next.tasks[0].title).toBe("Remote");
    expect(next.tasks[0].goalGroupId).toBeUndefined();
  });

  it("an explicit null on the wire does not clear a live local link", () => {
    const local = task({ goalGroupId: "g1", categoryId: "c1" });
    const data = withGroup({ ...defaultData(), tasks: [local] });
    const row: TaskRow = { ...taskToRow(task({ categoryId: "c1" })), goalGroupId: null };
    expect(applyRemoteRow(data, "task", row, NOW).tasks[0].goalGroupId).toBe("g1");
  });

  it("a remote write keeps the local link only while its group lives on this device", () => {
    const local = task({ goalGroupId: "g1", title: "Local", categoryId: "c1" });
    const withLiveGroup = withGroup({ ...defaultData(), tasks: [local] });
    const row = taskToRow(task({ title: "Remote", categoryId: "c1" }));
    const kept = applyRemoteRow(withLiveGroup, "task", row, NOW);
    expect(kept.tasks[0].title).toBe("Remote");
    expect(kept.tasks[0].goalGroupId).toBe("g1");

    // Same local task, but the group does not exist here (deleted/never synced):
    // the orphan link is pruned on apply.
    const withoutGroup = { ...defaultData(), tasks: [local] };
    const pruned = applyRemoteRow(withoutGroup, "task", row, NOW);
    expect(pruned.tasks[0].goalGroupId).toBeUndefined();
  });

  it("a hub that predates the column (key absent) keeps a live local link", () => {
    const local = task({ goalGroupId: "g1", title: "Local", categoryId: "c1" });
    const data = withGroup({ ...defaultData(), tasks: [local] });
    const row = taskToRow(task({ title: "Remote", categoryId: "c1" })) as unknown as Record<string, unknown>;
    delete row.goalGroupId;
    const next = applyRemoteRow(data, "task", row as unknown as TaskRow, NOW);
    expect(next.tasks[0].title).toBe("Remote");
    expect(next.tasks[0].goalGroupId).toBe("g1");
  });

  it("drops the local link when the remote write moves the task to another subject", () => {
    const local = task({ goalGroupId: "g1", categoryId: "c1" });
    const data = withGroup({ ...defaultData(), tasks: [local] });
    // g1 belongs to c1; the row now says the task is c2's.
    const row = taskToRow(task({ categoryId: "c2" }));
    const next = applyRemoteRow(data, "task", row, NOW);
    expect(next.tasks[0].categoryId).toBe("c2");
    expect(next.tasks[0].goalGroupId).toBeUndefined();
  });
});
