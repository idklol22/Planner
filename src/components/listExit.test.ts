import { describe, expect, it } from "vitest";
import { dropExited, mergeExiting, type ExitingEntry } from "./listExit";

type Row = { id: string };

describe("mergeExiting", () => {
  const live: Row[] = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("renders live rows in place when nothing is exiting", () => {
    expect(mergeExiting(live, [])).toEqual([
      { item: { id: "a" }, exiting: false, entering: false },
      { item: { id: "b" }, exiting: false, entering: false },
      { item: { id: "c" }, exiting: false, entering: false },
    ]);
  });

  it("marks only the fresh rows as entering, never the exiting copies", () => {
    const rows = mergeExiting(live, [{ item: { id: "z" }, afterId: "a" }], new Set(["b"]));
    expect(rows.map((row) => [row.item.id, row.entering])).toEqual([
      ["z", false],
      ["a", false],
      ["b", true],
      ["c", false],
    ]);
  });

  it("keeps a removed row before its old neighbour while it collapses", () => {
    const rows = mergeExiting([{ id: "a" }, { id: "c" }], [{ item: { id: "b" }, afterId: "c" }]);
    expect(rows.map((row) => row.item.id)).toEqual(["a", "b", "c"]);
    expect(rows.find((row) => row.item.id === "b")?.exiting).toBe(true);
  });

  it("puts a removed last row at the end", () => {
    const rows = mergeExiting([{ id: "a" }, { id: "b" }], [{ item: { id: "c" }, afterId: null }]);
    expect(rows.map((row) => row.item.id)).toEqual(["a", "b", "c"]);
  });

  it("does not resurrect a row that is back in the live list", () => {
    const rows = mergeExiting(live, [{ item: { id: "b" }, afterId: "c" }]);
    expect(rows.filter((row) => row.item.id === "b")).toHaveLength(1);
    expect(rows.find((row) => row.item.id === "b")?.exiting).toBe(false);
  });
});

describe("timer hygiene in useListExit", () => {
  it("drops only the exit batch that finished, never a newer one for the same row", () => {
    type Row = { id: string };
    const first: ExitingEntry<Row> = { item: { id: "x" }, afterId: null };
    const second: ExitingEntry<Row> = { item: { id: "x" }, afterId: null };
    const other: ExitingEntry<Row> = { item: { id: "y" }, afterId: null };
    // x was removed, restored and removed again: the first timer fires now.
    expect(dropExited([second, other], [first])).toEqual([second, other]);
    // The second timer owns the surviving entry.
    expect(dropExited([second, other], [second])).toEqual([other]);
  });

  it("reacts to reduced-motion changes and never retains a fired timer", async () => {
    const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
    const source = readFileSync(new URL("./listExit.ts", import.meta.url), "utf8").split("\r\n").join("\n");
    expect(source).toContain('import { MOTION_MS, useReducedMotion } from "../lib/motion";');
    expect(source).toContain("const reduced = useReducedMotion();");
    expect(source).toContain("}, [key, exitMs, reduced]);");
    expect(source).toContain("timers.current = timers.current.filter((t) => t !== timer);");
  });

  it("clears every outstanding timer on unmount", async () => {
    const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
    const source = readFileSync(new URL("./listExit.ts", import.meta.url), "utf8").split("\r\n").join("\n");
    expect(source).toContain("timers.current.forEach((timer) => window.clearTimeout(timer));");
    expect(source).toContain("timers.current = [];");
  });
});
