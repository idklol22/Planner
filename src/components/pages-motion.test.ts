import { describe, expect, it } from "vitest";

async function css(): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL("../motion/pages.css", import.meta.url), "utf8").split("\r\n").join("\n");
}

describe("pages motion", () => {
  it("uses only the shared duration tokens", async () => {
    const styles = await css();
    // Stagger delays are not durations; only the animation/transition times are tokens.
    const durations = styles.replace(/animation-delay:\s*\d+ms;/g, "");
    expect(durations).not.toMatch(/\d+(\.\d+)?m?s\b/);
    expect(styles).toContain("var(--motion-fast)");
    expect(styles).toContain("var(--motion)");
  });

  it("gives every opening thing a matching exit", async () => {
    const styles = await css();
    for (const name of ["page-push-in", "panel-rise", "toast-slide-in", "page-block-in"]) {
      expect(styles).toContain(`@keyframes ${name}`);
    }
    expect(styles).toContain(".page.is-exiting");
    expect(styles).toContain(".panel-sheet.is-closing");
    expect(styles).toContain(".toast-slot.is-closing");
    expect(styles).toContain(".row-shell.is-exiting");
  });

  it("collapses height with the 0fr/1fr grid technique and honours reduced motion", async () => {
    const styles = await css();
    expect(styles).toContain("grid-template-rows: 0fr");
    expect(styles).toContain("grid-template-rows: 1fr");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
  });

  it("promotes layers with will-change only while something moves", async () => {
    const styles = await css();
    // Every will-change sits in a rule for a moving state; no resting selector keeps a layer around.
    for (const rule of styles.matchAll(/([^{}]+)\{[^{}]*will-change[^{}]*\}/g)) {
      expect(rule[1]).toMatch(/is-moving|is-dragging|is-exiting|is-page-|data-task-motion/);
    }
    expect(styles).toContain("will-change: transform");
  });

  it("pushes and pops like iOS: transform + opacity on the iOS curve, parallax underneath", async () => {
    const styles = await css();
    expect(styles).toContain("page-push-in var(--motion-push) var(--ease-ios)");
    expect(styles).toContain("@keyframes behind-push");
    expect(styles).toContain("@keyframes behind-pop");
    expect(styles).toContain("transform: translateX(var(--push-parallax))");
    expect(styles).toContain("transition: transform var(--motion-slow) var(--ease-ios)");
    // The drag settle shares the curve, and dragging never swaps the animation (it would replay the push).
    expect(styles).not.toMatch(/\.page\.is-dragging[^{]*\{[^}]*animation:\s*none/);
  });

  it("keeps the blur off while a layer moves, and off nearly opaque bars", async () => {
    const styles = await css();
    expect(styles).toContain("html[data-theme] .page-behind .sheet");
    expect(styles).not.toMatch(/\.keyboard-bar\s*\{[^}]*backdrop-filter/);
  });
});
