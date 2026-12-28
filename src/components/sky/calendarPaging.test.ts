import { describe, expect, it } from "vitest";
import { makeTask } from "../../domain/model";
import { adjacentPage, calendarCounts, calendarPages, swipeStep } from "./calendarPaging";

describe("calendar paging", () => {
  it("keeps a contiguous Monday-first week across the new year", () => {
    const pages = calendarPages("2026-12-31", true);
    expect(pages.map(p => p.days[0])).toEqual(["2026-12-21", "2026-12-28", "2027-01-04"]);
    expect(pages.flatMap(p => p.days)).toHaveLength(21);
    expect(new Set(pages.flatMap(p => p.days)).size).toBe(21);
    expect(adjacentPage("2026-12-31", true, 1)).toBe("2027-01-07");
  });

  it("clamps month paging at February and always shows all six rows", () => {
    expect(adjacentPage("2028-01-31", false, 1)).toBe("2028-02-29");
    expect(adjacentPage("2027-03-31", false, -1)).toBe("2027-02-28");
    expect(calendarPages("2028-02-29", false).map(p => p.days.length)).toEqual([42, 42, 42]);
  });

  it("ignores taps and diagonal or vertical scrolls, accepts deliberate drags and flicks", () => {
    expect(swipeStep(11, 1, 330, 2)).toBe(0);
    expect(swipeStep(36, 2, 330, 350)).toBe(0);
    expect(swipeStep(80, 100, 360, 175)).toBe(0);
    expect(swipeStep(36, 2, 330, 50)).toBe(-1);
    expect(swipeStep(-82, 10, 360, 350)).toBe(1);
    expect(swipeStep(240, 0, 360, 180)).toBe(-1);
  });

  it("counts all live top-level tasks independently of the completed-row filter", () => {
    const task = makeTask("2026-12-28", "One", 0);
    const counts = calendarCounts([task, { ...task, id: "two", done: true },
      { ...task, id: "sub", parentId: task.id }, { ...task, id: "gone", deletedAt: "1" },
      { ...task, id: "old", archivedAt: "1" }, { ...task, id: "next", date: "2026-12-29", done: true }]);
    expect(counts.get("2026-12-28")).toEqual({ total: 2, done: 1 });
    expect(counts.get("2026-12-29")).toEqual({ total: 1, done: 1 });
    expect(counts.get("2026-12-30")).toBeUndefined();
  });
});
