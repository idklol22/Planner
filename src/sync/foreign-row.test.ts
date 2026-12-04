import { describe, expect, it, vi } from "vitest";
import { HubError, type HubOp } from "../storage/hub";
import { SyncEngine } from "./engine";

describe("a row owned by the other profile", () => {
  it("is set aside without blocking the rest of the queue", async () => {
    let queue = [
      { table: "task", row: { id: "theirs", updatedAt: "1" } },
      { table: "task", row: { id: "mine", updatedAt: "1" } },
    ] as unknown as HubOp[];
    const saved: string[] = [];
    const accepted: string[] = [];
    const engine = new SyncEngine({
      client: {
        push: vi.fn(async (ops: HubOp[]) => {
          if (ops.some((op) => op.row.id === "theirs")) {
            throw new HubError('{"error":"task theirs belongs to another profile"}', 403);
          }
          accepted.push(...ops.map((op) => op.row.id));
          return { applied: ops.length, cursor: 1 };
        }),
        pull: vi.fn(async () => ({ changes: [], cursor: 0, more: false })),
      },
      outbox: {
        pending: (n: number) => queue.slice(0, n),
        ack: (ops: HubOp[]) => {
          queue = queue.filter((op) => !ops.includes(op));
        },
        size: () => queue.length,
      } as never,
      conflicts: { save: (records: Array<{ row: { id: string } }>) => (saved.push(...records.map((r) => r.row.id)), true) } as never,
      getLocal: () => null,
      applyRemote: () => {},
      cursorStore: { get: () => 0, set: () => {} },
    });
    await engine.push();
    expect(accepted).toEqual(["mine"]);
    expect(saved).toEqual(["theirs"]);
    expect(queue).toEqual([]);
  });
});
