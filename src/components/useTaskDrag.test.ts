import { describe, expect, it } from "vitest";
import { LONG_PRESS_MS, MOUSE_DRAG_THRESHOLD_PX, TOUCH_MOVE_TOLERANCE_PX } from "./constants";
import { classifyHold, edgeScrollStep, mouseDragDecision } from "./useTaskDrag";

describe("hold and threshold decisions", () => {
  it("waits, then drags, once a still touch has been held long enough", () => {
    expect(classifyHold({ elapsedMs: LONG_PRESS_MS - 1, distancePx: TOUCH_MOVE_TOLERANCE_PX - 1 })).toBe("wait");
    expect(classifyHold({ elapsedMs: LONG_PRESS_MS, distancePx: TOUCH_MOVE_TOLERANCE_PX - 1 })).toBe("drag");
  });
  it("hands an early move back to scrolling and swiping", () => {
    expect(classifyHold({ elapsedMs: 10, distancePx: TOUCH_MOVE_TOLERANCE_PX })).toBe("cancel");
  });
  it("starts a mouse drag only with the primary button past the threshold", () => {
    expect(mouseDragDecision({ button: 0, distancePx: MOUSE_DRAG_THRESHOLD_PX })).toBe(true);
    expect(mouseDragDecision({ button: 0, distancePx: MOUSE_DRAG_THRESHOLD_PX - 1 })).toBe(false);
    expect(mouseDragDecision({ button: 2, distancePx: 50 })).toBe(false);
  });
  it("scrolls only within 64px of an edge", () => {
    expect(edgeScrollStep(400, 0, 800)).toBe(0);
    expect(edgeScrollStep(10, 0, 800)).toBeLessThan(0);
    expect(edgeScrollStep(790, 0, 800)).toBeGreaterThan(0);
  });
});
