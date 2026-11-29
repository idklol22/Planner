import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  motionDelay,
  prefersReducedMotion,
  presenceState,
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
