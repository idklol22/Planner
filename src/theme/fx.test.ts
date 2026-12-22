import { beforeEach, describe, expect, it, vi } from "vitest";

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
});
