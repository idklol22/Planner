import { describe, expect, it } from "vitest";
import {
  CHIP_CLICK_SUPPRESS_MS,
  IDLE_CHIP_PRESS,
  chipClickSuppressed,
  contextMenuArmsSuppression,
  refreshedChipPress,
} from "./chipPress";

describe("chip long-press click suppression (GQ pass 1 follow-up)", () => {
  it("swallows only the prompt click trailing the same chip's long-press", () => {
    const fire = { chipId: "g1", firedAt: 10_000 };
    expect(chipClickSuppressed(fire, "g1", 10_000)).toBe(true);
    expect(chipClickSuppressed(fire, "g1", 10_000 + CHIP_CLICK_SUPPRESS_MS)).toBe(true);
    // A click on any other chip is a different tap and must go through.
    expect(chipClickSuppressed(fire, "g2", 10_100)).toBe(false);
    expect(chipClickSuppressed(fire, "standalone:c1", 10_100)).toBe(false);
  });

  it("never swallows a stale click: a press released outside the chip leaves no latch", () => {
    const fire = { chipId: "g1", firedAt: 10_000 };
    // The next genuine activation (seconds later, e.g. keyboard Enter or a
    // screen-reader double-tap, which carry no pointer events) must fire.
    expect(chipClickSuppressed(fire, "g1", 10_000 + CHIP_CLICK_SUPPRESS_MS + 1)).toBe(false);
    expect(chipClickSuppressed(fire, "g1", 60_000)).toBe(false);
  });

  it("treats a backwards clock jump as expired instead of swallowing a later click", () => {
    // NTP can correct the clock backwards right after a long-press: a negative
    // elapsed time is inside the numeric window but must not latch.
    const fire = { chipId: "g1", firedAt: 10_000 };
    expect(chipClickSuppressed(fire, "g1", 9_999)).toBe(false);
    expect(chipClickSuppressed(fire, "g1", 1_000)).toBe(false);
  });

  it("is idle by default and after the trailing click is consumed", () => {
    expect(chipClickSuppressed(IDLE_CHIP_PRESS, "g1", 10_000)).toBe(false);
    expect(chipClickSuppressed({ chipId: null, firedAt: 10_000 }, "g1", 10_100)).toBe(false);
    expect(chipClickSuppressed({ chipId: "g1", firedAt: 0 }, "g1", 10_100)).toBe(false);
  });

  it("arms the latch from a touch/pen context menu, never a mouse or keyboard one", () => {
    expect(contextMenuArmsSuppression("touch")).toBe(true);
    expect(contextMenuArmsSuppression("pen")).toBe(true);
    expect(contextMenuArmsSuppression("mouse")).toBe(false);
    expect(contextMenuArmsSuppression(null)).toBe(false);
  });

  it("re-arms the window at release, so a long hold still swallows its trailing click", () => {
    const fired = { chipId: "g1", firedAt: 10_000 };
    const released = refreshedChipPress(fired, "g1", 30_000);
    expect(released).toEqual({ chipId: "g1", firedAt: 30_000 });
    // The click after a 20s hold is still suppressed…
    expect(chipClickSuppressed(released, "g1", 30_050)).toBe(true);
    // …while the old fire time no longer would.
    expect(chipClickSuppressed(fired, "g1", 30_050)).toBe(false);
    // Another chip's press and an idle latch are left untouched.
    expect(refreshedChipPress(fired, "g2", 30_000)).toEqual(fired);
    expect(refreshedChipPress(IDLE_CHIP_PRESS, "g1", 30_000)).toEqual(IDLE_CHIP_PRESS);
  });
});
