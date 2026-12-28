import { describe, expect, it } from "vitest";
import { destination, jumpFrames, STRIDE, surfaceY } from "./calendarJourney";

describe("calendar journey", () => {
  it("queues quick ticks, scrolls between jumps and stops on the last landing", () => {
    expect(destination(1, 3, 3, true, 2)).toEqual({ step: 2, first: 2, finished: false, jumping: true });
    expect(destination(2, 3, 3, true)).toEqual({ step: 3, first: 2, finished: true, jumping: true });
    expect(destination(3, 3, 3, true)).toEqual({ step: 3, first: 2, finished: true, jumping: false });
  });

  it("snaps to the right surface on undo, date changes, bulk sync or reduced motion", () => {
    expect(destination(0, 5, 6, true, 4).step).toBe(1);
    expect(destination(0, 3, 6, true, 4).jumping).toBe(false);
    expect(destination(0, 0, 0, true).finished).toBe(false);
    expect(destination(3, 2, 3, true).jumping).toBe(false);
    expect(destination(1, 2, 3, false).jumping).toBe(false);
    expect(destination(0, 12, 14, true)).toEqual({ step: 12, first: 12, finished: false, jumping: false });
  });

  it.each([true, false])("clears the gap between every pair of heights (rooftop %s)", (rooftop) => {
    for (let step = 1; step <= 8; step++) {
      const frames = jumpFrames(step, rooftop);
      const rise = surfaceY(step - 1, rooftop) - surfaceY(step, rooftop);
      expect(frames[0].transform).toBe(`translate(${-STRIDE}px,${rise}px)`);
      const middle = frames.find(f => Math.abs(Number(f.offset) - .35) < .001);
      expect(middle?.transform).toContain(`translate(${-STRIDE / 2}px,${rise / 2 - (rooftop ? 21 : 16)}px)`);
      expect(frames.at(-1)?.transform).toBe("none");
    }
  });
});
