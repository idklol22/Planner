import { describe, expect, it } from "vitest";

async function css(file: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(file, import.meta.url), "utf8").split("\r\n").join("\n");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const stripComments = (styles: string) => styles.replace(/\/\*[\s\S]*?\*\//g, "");
const rule = (styles: string, selector: string) =>
  new RegExp(`${escape(selector)}\\s*\\{([^}]*)\\}`).exec(stripComments(styles))?.[1] ?? "";
const keyframeBodies = (styles: string) =>
  [...styles.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1]);

/** The only collapse slots allowed to interpolate grid rows (MO-01). */
const COLLAPSE_SLOTS = [
  ".collapse-grid",
  ".row-shell",
  ".toast-slot",
  ".day-slot",
  ".cal-collapse",
  ".cal-block-slot",
];

describe("WebKit-safe collapses", () => {
  it("interpolates grid rows only for the sanctioned collapse slots", async () => {
    for (const file of ["pages.css", "day.css", "calendar.css"]) {
      const styles = stripComments(await css(`./${file}`));
      for (const match of styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!match[2].includes("grid-template-rows")) continue;
        if (!match[2].includes("transition")) continue;
        for (const selector of match[1].split(",").map((s) => s.trim())) {
          expect(
            COLLAPSE_SLOTS.some((slot) => selector.includes(slot)),
            `${file}: ${selector} must be a collapse slot to animate grid rows`,
          ).toBe(true);
        }
      }
      // Keyframes never interpolate fr rows: a cancelled animation must not
      // leave a half-sized row behind.
      for (const body of keyframeBodies(styles)) {
        expect(body, file).not.toContain("grid-template-rows");
      }
    }
  });

  it("clips every animated collapse so its content cannot paint outside", async () => {
    const pages = stripComments(await css("./pages.css"));
    const clip = (selector: string) =>
      new RegExp(`${escape(selector)}[^{}]*\\{([^}]*)\\}`).exec(pages)?.[1] ?? "";
    expect(clip(".collapse-inner")).toContain("min-height: 0");
    expect(clip(".collapse-inner")).toContain("overflow: hidden");
    expect(clip(".row-shell > *")).toContain("min-height: 0");
    expect(clip(".row-shell > *")).toContain("overflow: hidden");
    expect(rule(pages, ".toast-slot > *")).toContain("min-height: 0");
    expect(rule(pages, ".toast-slot > *")).toContain("overflow: hidden");
    const day = await css("./day.css");
    expect(rule(day, ".day-slot > .day-slot-inner")).toContain("min-height: 0");
    expect(rule(day, ".day-slot > .day-slot-inner")).toContain("overflow: hidden");
    const calendar = await css("./calendar.css");
    expect(rule(calendar, ".cal-collapse > .cal-collapse-inner")).toContain("min-height: 0");
    expect(rule(calendar, ".cal-collapse > .cal-collapse-inner")).toContain("overflow: hidden");
    expect(rule(calendar, ".cal-block-slot > *")).toContain("min-height: 0");
    expect(rule(calendar, ".cal-block-slot > *")).toContain("overflow: hidden");
  });

  it("snaps a closed collapse-grid and keeps it untappable", async () => {
    const styles = await css("./pages.css");
    expect(rule(styles, ".collapse-grid")).toContain("pointer-events: none");
    expect(rule(styles, ".collapse-grid.is-open")).toContain("pointer-events: auto");
    expect(rule(styles, ".row-shell.is-exiting")).toContain("pointer-events: none");
    expect(rule(styles, ".toast-slot.is-closing")).toContain("pointer-events: none");
  });

  it("snaps the calendar form collapse and releases a closed panel", async () => {
    const styles = await css("./calendar.css");
    expect(rule(styles, ".cal-collapse")).toContain("pointer-events: none");
    expect(rule(styles, '.cal-collapse[data-open="true"]')).toContain("pointer-events: auto");
  });

  it("closing layers take no taps and hold no space", async () => {
    const pages = await css("./pages.css");
    expect(rule(pages, ".task-panel.is-closing")).toContain("pointer-events: none");
    const calendar = await css("./calendar.css");
    const block = rule(calendar, ".cal-block.is-closing");
    expect(block).toContain("pointer-events: none");
    // The block fades/slides out as a transition (interruptible on re-open);
    // it never animates height.
    expect(block).toContain("transition:");
    expect(block).not.toContain("animation:");
    expect(block).not.toMatch(/\bheight\s*:/);
    expect(calendar).not.toMatch(/transition:\s*height/);
  });

  it("never lets focus reopen an explicitly closed calendar collapse", async () => {
    const styles = await css("./calendar.css");
    expect(styles).not.toMatch(/\.cal-collapse:focus-within\s*\{/);
    const openFocus = /\.cal-collapse\[data-open="true"\]:focus-within\s*\{([^}]*)\}/.exec(styles)?.[1];
    expect(openFocus).toBeTruthy();
    expect(openFocus).toContain("grid-template-rows: 1fr");
  });

  it("a closing desktop task panel releases its flex width", async () => {
    const pages = await css("./pages.css");
    const closing = rule(pages, ".task-panel.is-closing");
    expect(closing).toMatch(/\bwidth: 0;/);
    expect(closing).toContain("overflow: hidden");
  });

  it("a leaving day row collapses instead of holding its full height", async () => {
    const day = await css("./day.css");
    const leaving = rule(day, ".day-slot.leave");
    expect(leaving).toContain("grid-template-rows: 0fr");
    expect(leaving).toContain("overflow: hidden");
    expect(leaving).toContain("pointer-events: none");
    expect(leaving).not.toMatch(/\bheight\s*:/);
  });

  it("an entering day row or list row starts at no height", async () => {
    const day = await css("./day.css");
    const entering = rule(day, ".day-slot.is-pre");
    expect(entering).toContain("grid-template-rows: 0fr");
    expect(entering).toContain("overflow: hidden");
    const pages = await css("./pages.css");
    const row = rule(pages, ".row-shell.is-pre");
    expect(row).toContain("grid-template-rows: 0fr");
    expect(row).toContain("overflow: hidden");
  });
});

describe("reduced motion", () => {
  it("shortens durations, drops delays and stops infinite loops", async () => {
    const styles = await css("../index.css");
    expect(styles).toContain("@media (prefers-reduced-motion: reduce)");
    expect(styles).toContain("animation-duration: 0.01ms !important;");
    expect(styles).toContain("animation-delay: 0ms !important;");
    expect(styles).toContain("animation-iteration-count: 1 !important;");
    expect(styles).toContain("transition-duration: 0.01ms !important;");
    expect(styles).toContain("transition-delay: 0ms !important;");
  });
});
