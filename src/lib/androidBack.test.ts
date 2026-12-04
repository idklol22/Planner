import { describe, expect, it } from "vitest";
import { backAction } from "./androidBack";

describe("Android back button", () => {
  it("closes overlays first, then returns to self, then minimizes", () => {
    expect(backAction({ overlay: true, viewingOther: true })).toBe("dismiss");
    expect(backAction({ overlay: false, viewingOther: true })).toBe("self");
    expect(backAction({ overlay: false, viewingOther: false })).toBe("minimize");
  });
});
