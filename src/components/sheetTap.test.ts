import { describe, expect, it } from "vitest";
import { SHEET_DOUBLE_TAP_MS, sheetTapIgnored } from "./sheetTap";

describe("goal sheet fresh-open tap guard (GQ pass 2 review)", () => {
  it("ignores taps inside the window, on the backdrop and on the sheet alike", () => {
    const openedAt = 10_000;
    expect(sheetTapIgnored(openedAt, openedAt)).toBe(true);
    expect(sheetTapIgnored(openedAt, openedAt + 200)).toBe(true);
    expect(sheetTapIgnored(openedAt, openedAt + SHEET_DOUBLE_TAP_MS - 1)).toBe(true);
  });

  it("lets every tap through at or after the window", () => {
    const openedAt = 10_000;
    expect(sheetTapIgnored(openedAt, openedAt + SHEET_DOUBLE_TAP_MS)).toBe(false);
    expect(sheetTapIgnored(openedAt, openedAt + SHEET_DOUBLE_TAP_MS + 1)).toBe(false);
    expect(sheetTapIgnored(openedAt, 60_000)).toBe(false);
  });

  it("never ignores a tap before any sheet has opened", () => {
    expect(sheetTapIgnored(0, 0)).toBe(false);
    expect(sheetTapIgnored(0, 10_000)).toBe(false);
  });

  it("does not lock the sheet when the device clock jumps backwards", () => {
    // A negative delta is a clock change, not a fresh open: the guard must
    // let taps through instead of ignoring them until the clock catches up.
    expect(sheetTapIgnored(10_000, 9_000)).toBe(false);
  });
});
