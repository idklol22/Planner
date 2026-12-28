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

  it("defaults to wabi + rooftop with fx off, flat layout and no scene", async () => {
    const s = await import("./store");
    s.initTheme();
    expect(s.loadTheme()).toBe("wabi");
    expect(s.loadStyle()).toBe("rooftop");
    expect(root.dataset).toMatchObject({ theme: "wabi", style: "rooftop", fx: "0", scene: "0", layout: "flat", sky: "none" });
  });

  it("preserves an explicit Morning selection", async () => {
    mem.set("planner.style", "morning");
    const s = await import("./store");
    expect(s.loadStyle()).toBe("morning");
    expect(root.dataset.style).toBe("morning");
  });

  it("Sky styles ignore fx and scenes, and carry their sky key", async () => {
    const s = await import("./store");
    s.setFx(true);
    s.setStyle("night");
    expect(root.dataset).toMatchObject({ theme: "wabi", style: "night", scene: "0", layout: "flat", sky: "night" });
    s.setStyle("paper");
    expect(root.dataset).toMatchObject({ style: "paper", sky: "none" });
  });

  it("introduces Rooftop once on Android, then cycles to Sprout and keeps later choices", async () => {
    const { readFileSync } = await import("node:fs");
    const { runInNewContext } = await import("node:vm");
    const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
    const boot = html.match(/<script>([\s\S]*?)<\/script>/)![1];
    const launch = (android: boolean) => runInNewContext(boot, {
      window: android ? { androidBridge: {} } : {},
      document: { documentElement: { setAttribute: vi.fn() }, querySelector: () => null },
      localStorage,
    });
    mem.set("planner.style", "night");
    launch(false);
    expect(mem.get("planner.style")).toBe("night");
    launch(true);
    const { Capacitor } = await import("@capacitor/core");
    const platform = vi.spyOn(Capacitor, "getPlatform").mockReturnValue("android");
    try {
      const s = await import("./store");
      expect(s.loadStyle()).toBe("rooftop");
      s.cycleStyle();
      expect(s.loadStyle()).toBe("sprout");
      launch(true);
      expect(s.loadStyle()).toBe("sprout");
      s.setStyle("dusk");
      launch(true);
      expect(s.loadStyle()).toBe("dusk");
    } finally {
      platform.mockRestore();
    }
  });

  it("cycles all Sky styles, then wraps", async () => {
    const s = await import("./store");
    const seen: string[] = [];
    for (let i = 0; i < 9; i++) {
      s.cycleStyle();
      seen.push(root.dataset.style);
    }
    expect(seen).toEqual(["morning", "noon", "dusk", "night", "paper", "glyph", "sprout", "rooftop", "morning"]);
  });
});
