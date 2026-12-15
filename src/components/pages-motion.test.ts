import { describe, expect, it } from "vitest";

async function css(): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL("../motion/pages.css", import.meta.url), "utf8").split("\r\n").join("\n");
}

describe("pages motion", () => {
  it("uses only the shared duration tokens", async () => {
    const styles = await css();
    // Stagger delays and the instant press-down duration are not animation
    // times; every other duration must be a token.
    const durations = styles
      .replace(/animation-delay:\s*\d+ms;/g, "")
      .replace(/transition-duration:\s*0ms;/g, "");
    expect(durations).not.toMatch(/\d+(\.\d+)?m?s\b/);
    expect(styles).toContain("var(--motion-fast)");
    expect(styles).toContain("var(--motion)");
    expect(styles).toContain("var(--motion-sheet)");
  });

  it("gives every opening thing a matching exit", async () => {
    const styles = await css();
    expect(styles).toContain("@keyframes page-block-in");
    expect(styles).toContain("@keyframes panel-fade-in");
    expect(styles).toContain(".page.is-pre");
    expect(styles).toContain(".page.is-exiting");
    expect(styles).toContain(".panel-sheet.is-pre");
    expect(styles).toContain(".panel-sheet.is-closing");
    expect(styles).toContain(".toast-card.is-pre");
    expect(styles).toContain(".toast-card.is-closing");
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
      expect(rule[1]).toMatch(/is-moving|is-dragging|is-exiting|is-closing|is-page-|data-task-motion/);
    }
    expect(styles).toContain("will-change: transform");
  });

  it("pushes and pops like iOS: transform + opacity on the iOS curve, parallax underneath", async () => {
    const styles = await css();
    expect(styles).toContain("transition: transform var(--motion-sheet) var(--ease-ios)");
    expect(styles).toContain("transform: translateX(var(--push-parallax))");
    // Both directions are transitions from a resting state, not keyframes, so a
    // reversal continues from the current position instead of restarting.
    expect(styles).not.toContain("@keyframes behind-");
    expect(styles).toMatch(/\.page-behind\s*\{[^}]*transition:\s*opacity var\(--motion-sheet\) var\(--ease-ios\),\s*transform var\(--motion-sheet\) var\(--ease-ios\)/);
    expect(styles).toMatch(/\.page-behind\.is-page-exiting\s*\{[^}]*transform: translateX\(0\)/);
    // The opaque fill comes from the moving states; no viewport-wide background animation.
    expect(styles).not.toContain("@keyframes page-cover");
    expect(styles).not.toContain("animation: page-cover");
    expect(styles).toMatch(/\.page\.is-pre,\s*\.page\.is-moving,\s*\.page\.is-dragging,\s*\.page\.is-exiting\s*\{[^}]*background-color: var\(--bg\)/);
  });

  it("keeps the blur off while a layer moves, and off nearly opaque bars", async () => {
    const styles = await css();
    expect(styles).toContain("html[data-theme] .page-behind .sheet");
    expect(styles).not.toMatch(/\.keyboard-bar\s*\{[^}]*backdrop-filter/);
  });
});
