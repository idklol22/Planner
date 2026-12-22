import { beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_LIST } from "./themes";

/** `data-style` is the structural axis; the legacy fx/glass/scene switch still governs the 15 legacy themes. */
describe("theme + style switch", () => {
  const mem = new Map<string, string>();
  const root = { dataset: {} as Record<string, string> };
  beforeEach(() => {
    mem.clear();
    root.dataset = {};
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
    });
    vi.stubGlobal("document", { documentElement: root, querySelector: () => null });
    vi.resetModules();
  });

  it("defaults to wabi + morning with fx off, flat layout and no scene", async () => {
    const s = await import("./store");
    s.initTheme();
    expect(s.loadTheme()).toBe("wabi");
    expect(s.loadStyle()).toBe("morning");
    expect(root.dataset).toMatchObject({ theme: "wabi", style: "morning", fx: "0", scene: "0", layout: "flat", sky: "morning" });
  });

  it("with fx off every legacy theme is flat and sceneless, even those that default to glass", async () => {
    const s = await import("./store");
    for (const t of THEME_LIST) {
      s.setTheme(t.id);
      expect(root.dataset.style, t.id).toBe("legacy");
      expect(root.dataset.layout, t.id).toBe("flat");
      expect(root.dataset.scene, t.id).toBe("0");
      expect(root.dataset.sky, t.id).toBe("none");
    }
  });

  it("with fx on, legacy scene themes get their scene and glass themes their tiles", async () => {
    const s = await import("./store");
    s.setFx(true);
    s.setTheme("midnight");
    expect(root.dataset).toMatchObject({ style: "legacy", fx: "1", scene: "1", layout: "tiles" });
    s.setTheme("contrast");
    expect(root.dataset).toMatchObject({ scene: "0", layout: "flat" });
    s.setTheme("wabi");
    expect(root.dataset).toMatchObject({ scene: "0", layout: "flat" });
  });

  it("Sky styles ignore fx and scenes, and carry their sky key", async () => {
    const s = await import("./store");
    s.setFx(true);
    s.setStyle("night");
    expect(root.dataset).toMatchObject({ theme: "wabi", style: "night", scene: "0", layout: "flat", sky: "night" });
    s.setStyle("paper");
    expect(root.dataset).toMatchObject({ style: "paper", sky: "none" });
  });

  it("cycles the six Sky styles, then wraps", async () => {
    const s = await import("./store");
    const seen: string[] = [];
    for (let i = 0; i < 7; i++) {
      s.cycleStyle();
      seen.push(root.dataset.style);
    }
    expect(seen).toEqual(["noon", "dusk", "night", "paper", "glyph", "morning", "noon"]);
  });

  it("selecting a legacy theme stores both the theme and the legacy style", async () => {
    const s = await import("./store");
    s.setStyle("dusk");
    s.setTheme("blue");
    expect(mem.get("planner.theme")).toBe("blue");
    expect(mem.get("planner.style")).toBe("legacy");
    expect(root.dataset).toMatchObject({ theme: "blue", style: "legacy", sky: "none" });
  });
});
