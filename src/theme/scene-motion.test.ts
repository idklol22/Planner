import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { sceneAnimated } from "./scenes";

function source(path: URL): string {
  return readFileSync(path, "utf8").split("\r\n").join("\n");
}

describe("scene reduced-motion changes", () => {
  it("runs only when animation is allowed and motion is not reduced", () => {
    expect(sceneAnimated(true, false)).toBe(true);
    expect(sceneAnimated(true, true)).toBe(false);
    expect(sceneAnimated(false, false)).toBe(false);
    expect(sceneAnimated(false, true)).toBe(false);
  });

  it("subscribes to the OS setting and stops/restarts the rAF loop without remounting", () => {
    const scene = source(new URL("./Scene.tsx", import.meta.url));
    expect(scene).toContain('import { useReducedMotion } from "../lib/motion";');
    expect(scene).toContain("const reduced = useReducedMotion();");
    expect(scene).toContain("const handleRef = useRef<SceneHandle | null>(null);");
    expect(scene).toContain("handle.setReduced(reduced);");
    expect(scene).toContain("handleRef.current?.setReduced(reduced);");
    expect(scene).toContain('"resize", onResize');
    expect(scene).toContain("handle.stop();");
    // The canvas keeps its key (kind), so a motion change never remounts it.
    expect(scene).toContain("<canvas key={kind}");
  });

  it("pauses and resumes the animation frame loop, and releases its listener", () => {
    const scenes = source(new URL("./scenes.ts", import.meta.url));
    expect(scenes).toContain("setReduced(reduced: boolean): void;");
    expect(scenes).toContain("let running = sceneAnimated(animate, reducedMotion());");
    expect(scenes).toContain('document.addEventListener("visibilitychange", kick)');
    expect(scenes).toContain('document.removeEventListener("visibilitychange", kick)');
    expect(scenes).toContain("if (raf) cancelAnimationFrame(raf);");
    expect(scenes).toContain("raf = requestAnimationFrame(tick);");
    expect(scenes).toContain("} else if (!running) {");
    expect(scenes).toContain("setReduced: l.setReduced");
    // The static scene has no loop, but still satisfies the handle contract.
    expect(scenes).toContain("setReduced() {}");
  });

  it("yields to touches and page transitions instead of competing for the main thread", () => {
    const scenes = source(new URL("./scenes.ts", import.meta.url));
    expect(scenes).toContain("export function holdScenes(ms: number): void");
    expect(scenes).toContain("export function pauseScenes(): void");
    expect(scenes).toContain("export function resumeScenes(delayMs = 0): void");
    expect(scenes).toContain("export const TOUCH_SETTLE_MS = 400;");
    // The loop checks the gate before it draws and the gate wakes it again (no idle polling).
    expect(scenes).toContain("if (!gateOpen()) {");
    expect(scenes).toContain("gateListeners.add(kick);");
    expect(scenes).toContain("gateListeners.delete(kick);");
    const scene = source(new URL("./Scene.tsx", import.meta.url));
    expect(scene).toContain("const untrack = trackTouchGate();");
    expect(scene).toContain("untrack();");
  });

  it("keeps the canvases small: DPR 1, a few frames a second", () => {
    const scenes = source(new URL("./scenes.ts", import.meta.url));
    expect(scenes).not.toContain("devicePixelRatio");
    expect(scenes).toContain("const l = loop(step, 30, opts.animate);");
    expect(scenes).toContain("}, 8, opts.animate);");
  });
});