import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Collapse } from "../components/Collapse";
import {
  MOTION_EASE,
  MOTION_MS,
  flipDeltas,
  motionDelay,
  prefersReducedMotion,
  presenceState,
  sheetBackdropOpacity,
  sheetDragOffset,
  sheetReleaseVelocity,
  sheetShouldDismiss,
  usePresence,
} from "./motion";

type Listener = () => void;

function mockMatchMedia(matches: boolean) {
  const listeners = new Set<Listener>();
  const query = {
    matches,
    media: "(prefers-reduced-motion: reduce)",
    onchange: null,
    addEventListener: (_type: string, fn: Listener) => listeners.add(fn),
    removeEventListener: (_type: string, fn: Listener) => listeners.delete(fn),
    addListener: (fn: Listener) => listeners.add(fn),
    removeListener: (fn: Listener) => listeners.delete(fn),
    dispatchEvent: () => true,
  };
  vi.stubGlobal("window", { matchMedia: () => query });
  return { query, listeners };
}

afterEach(() => vi.unstubAllGlobals());

describe("reduced motion", () => {
  it("is false without a matchMedia implementation", () => {
    vi.stubGlobal("window", undefined);
    expect(prefersReducedMotion()).toBe(false);
    expect(motionDelay(340)).toBe(340);
  });

  it("zeroes a delay when the OS asks for reduced motion", () => {
    mockMatchMedia(true);
    expect(prefersReducedMotion()).toBe(true);
    expect(motionDelay(340)).toBe(0);
  });

  it("keeps the delay when motion is allowed", () => {
    mockMatchMedia(false);
    expect(prefersReducedMotion()).toBe(false);
    expect(motionDelay(140)).toBe(140);
  });
});

describe("presenceState", () => {
  it("stays mounted and animates out only when motion is allowed", () => {
    expect(presenceState(true, false, false)).toEqual({ mounted: true, closing: false });
    expect(presenceState(false, true, false)).toEqual({ mounted: true, closing: true });
    expect(presenceState(false, false, false)).toEqual({ mounted: false, closing: false });
  });

  it("never reports a closing frame under reduced motion", () => {
    expect(presenceState(false, true, true)).toEqual({ mounted: true, closing: false });
    expect(presenceState(true, true, true)).toEqual({ mounted: true, closing: false });
  });
});

describe("usePresence", () => {
  function rendered(open: boolean) {
    let seen: { mounted: boolean; closing: boolean } | undefined;
    const Probe = () => {
      seen = usePresence(open, 240);
      return null;
    };
    renderToStaticMarkup(createElement(Probe));
    return seen!;
  }

  it("mounts an open node without an exit state", () => {
    mockMatchMedia(false);
    expect(rendered(true)).toEqual({ mounted: true, closing: false });
  });

  it("does not mount a node that starts closed", () => {
    mockMatchMedia(false);
    expect(rendered(false)).toEqual({ mounted: false, closing: false });
  });

  it("releases timers and media-query listeners on cleanup", async () => {
    const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
    const source = readFileSync(new URL("./motion.ts", import.meta.url), "utf8");
    expect(source).toContain("window.clearTimeout(timer)");
    expect(source).toContain("query.removeEventListener(\"change\", update)");
    expect(source).toContain("query.removeListener(update)");
  });
});

describe("timing tokens", () => {
  it("exports the shared durations and the two small offsets", () => {
    expect(MOTION_MS).toEqual({ fast: 150, base: 220, sheet: 280, stagger: 20, tick: 40 });
  });

  it("matches the CSS custom properties exactly", async () => {
    const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
    const css = readFileSync(new URL("../motion/index.css", import.meta.url), "utf8").split("\r\n").join("\n");
    expect(css).toContain(`--motion-fast: ${MOTION_MS.fast}ms;`);
    expect(css).toContain(`--motion: ${MOTION_MS.base}ms;`);
    expect(css).toContain(`--motion-sheet: ${MOTION_MS.sheet}ms;`);
    expect(css).toContain(`--motion-stagger: ${MOTION_MS.stagger}ms;`);
    expect(css).toContain(`--motion-tick-delay: ${MOTION_MS.tick}ms;`);
    expect(css).toContain(`--ease-ios: ${MOTION_EASE.ios};`);
    expect(css).toContain(`--ease-out: ${MOTION_EASE.out};`);
    expect(css).toContain(`--ease-in: ${MOTION_EASE.in};`);
    expect(css).toContain(`--ease-spring: ${MOTION_EASE.spring};`);
  });
});

describe("flipDeltas", () => {
  const box = (top: number, left: number) => ({ top, left });

  it("returns the translate that puts every shared id back where it was", () => {
    const before = new Map([
      ["a", box(10, 0)],
      ["b", box(50, 0)],
    ]);
    const after = new Map([
      ["a", box(30, 0)],
      ["b", box(20, 12)],
    ]);
    expect(flipDeltas(before, after)).toEqual(
      new Map([
        ["a", { dx: 0, dy: -20 }],
        ["b", { dx: -12, dy: 30 }],
      ]),
    );
  });

  it("drops entering ids and sub-pixel jitter, keeps a one-axis move", () => {
    const before = new Map([["a", box(10, 10)]]);
    const after = new Map([
      ["a", box(10.4, 10)],
      ["b", box(80, 0)],
    ]);
    expect(flipDeltas(before, after).size).toBe(0);
    expect(flipDeltas(before, new Map([["a", box(10, 40)]]))).toEqual(
      new Map([["a", { dx: -30, dy: 0 }]]),
    );
    // A custom threshold lets a caller ignore a small but visible move too.
    expect(flipDeltas(new Map([["a", box(0, 0)]]), new Map([["a", box(3, 0)]]), 4).size).toBe(0);
  });
});

describe("bottom-sheet drag helpers", () => {
  it("follows the finger down 1:1 and rubber-bands upward", () => {
    expect(sheetDragOffset(60)).toBe(60);
    expect(sheetDragOffset(0)).toBe(0);
    expect(sheetDragOffset(-100)).toBe(-30);
  });

  it("fades the backdrop over one sheet height, clamped to 0..1", () => {
    expect(sheetBackdropOpacity(0, 400)).toBe(1);
    expect(sheetBackdropOpacity(200, 400)).toBe(0.5);
    expect(sheetBackdropOpacity(400, 400)).toBe(0);
    expect(sheetBackdropOpacity(900, 400)).toBe(0);
    expect(sheetBackdropOpacity(-50, 400)).toBe(1);
  });

  it("measures release speed from the last ~100ms of samples", () => {
    expect(sheetReleaseVelocity([])).toBe(0);
    expect(sheetReleaseVelocity([{ y: 0, t: 0 }])).toBe(0);
    const samples = [
      { y: 0, t: 0 },
      { y: 0, t: 300 },
      { y: 50, t: 400 },
    ];
    expect(sheetReleaseVelocity(samples)).toBeCloseTo(0.5);
  });

  it("dismisses past the distance threshold or on a downward flick", () => {
    expect(sheetShouldDismiss(10, 0, 400)).toBe(false);
    // 35% of a 400px sheet = 140px, below the 120px cap... capped at 120.
    expect(sheetShouldDismiss(121, 0, 400)).toBe(true);
    expect(sheetShouldDismiss(80, 0, 160)).toBe(true); // max(72, 56)
    expect(sheetShouldDismiss(60, 0.6, 800)).toBe(true); // short, fast flick
    expect(sheetShouldDismiss(60, 0.2, 800)).toBe(false);
  });
});

describe("Collapse", () => {
  it("renders an open 0fr/1fr row and an inert clipped closed one", () => {
    const open = renderToStaticMarkup(createElement(Collapse, { open: true, children: "detail" }));
    expect(open).toContain("collapse-grid is-open");
    expect(open).toContain("detail");
    const closed = renderToStaticMarkup(createElement(Collapse, { open: false, children: "detail" }));
    expect(closed).toContain("collapse-grid");
    expect(closed).not.toContain("is-open");
    expect(closed).toContain("inert");
    expect(closed).toContain('aria-hidden="true"');
  });
});
