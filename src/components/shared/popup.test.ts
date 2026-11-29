import { describe, expect, it } from "vitest";
import { hasOpenPopup, isTopmostPopup, nextMenuIndex } from "./popup";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

describe("open-popup detection", () => {
  it("ignores popovers kept mounted for their closing animation", () => {
    const selectors: string[] = [];
    const root = {
      querySelector(selector: string) {
        selectors.push(selector);
        return null;
      },
    } as unknown as Document;
    expect(hasOpenPopup(root)).toBe(false);
    expect(selectors).toEqual(["[data-popup-open]:not(.closing)"]);
  });

  it("picks the last open node as the topmost popup", () => {
    const first = {} as Element;
    const exiting = {} as Element;
    const top = {} as Element;
    const root = {
      querySelectorAll: () => [first, exiting, top],
    } as unknown as Document;
    expect(isTopmostPopup(first, root)).toBe(false);
    expect(isTopmostPopup(top, root)).toBe(true);
    expect(isTopmostPopup(null, root)).toBe(false);
  });

  it("stops Escape reaching any other popup handler", async () => {
    const popup = await source("./popup.ts");
    expect(popup).toContain("event.stopImmediatePropagation();");
    expect(popup).toContain("nodeRef && !isTopmostPopup(nodeRef.current)");
  });
});

describe("menu roving index", () => {
  it("wraps arrows and clamps Home/End", () => {
    expect(nextMenuIndex("ArrowDown", 0, 3)).toBe(1);
    expect(nextMenuIndex("ArrowDown", 2, 3)).toBe(0);
    expect(nextMenuIndex("ArrowUp", 0, 3)).toBe(2);
    expect(nextMenuIndex("ArrowUp", 1, 3)).toBe(0);
    expect(nextMenuIndex("Home", 1, 3)).toBe(0);
    expect(nextMenuIndex("End", 1, 3)).toBe(2);
    expect(nextMenuIndex("ArrowDown", -1, 3)).toBe(0);
    expect(nextMenuIndex("ArrowDown", 0, 0)).toBeNull();
    expect(nextMenuIndex("n", 0, 3)).toBeNull();
  });
});
