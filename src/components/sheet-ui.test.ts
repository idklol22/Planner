import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

async function css(): Promise<string> {
  return source("../index.css");
}

describe("the one content sheet", () => {
  it("defines one solid surface with 28px top corners and a lit edge", async () => {
    const styles = await css();
    const sheet = /\.sheet\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(sheet).not.toContain("border-top:");
    expect(sheet).toContain("border-radius: 28px 28px 0 0");
    expect(sheet).toContain("inset 0 1px 0 color-mix(");
    expect(sheet).toContain("background: var(--surface-2)");
    expect(styles).toContain('html[data-theme="contrast"] .sheet');
  });

  it("blurs only on scene themes: a flat theme's sheet costs nothing to composite", async () => {
    const styles = await css();
    const sheet = /\.sheet\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(sheet).not.toContain("backdrop-filter");
    expect(sheet).not.toContain("will-change");
    const scene = /html\[data-scene="1"\] \.sheet\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(scene).toContain("backdrop-filter: blur(2px)");
    expect(scene).toContain("color-mix(in srgb, var(--surface-2) 49%, transparent)");
  });

  it("promotes the sheet only while it is pulled, and keeps its surface under its bottom edge", async () => {
    const styles = await css();
    expect(/\.sheet\[data-folding="true"\]\s*\{([^}]*)\}/.exec(styles)?.[1]).toContain("will-change: transform");
    const tail = /\.sheet\[data-folding="true"\]::after\s*\{([^}]*)\}/.exec(styles)?.[1] ?? "";
    expect(tail).toContain("height: 100vh");
    expect(tail).toContain("background: inherit");
  });

  it("keeps menu page content in the Sky page window", async () => {
    const shell = await source("./AppShell.tsx");
    expect(shell).toContain("<SkyPage");
    expect(shell).toContain("<SkyPlanner");
    const page = await source("./sky/SkyPrimitives.tsx");
    expect(page).toContain("sky-page-window");
    expect(page).toContain("sky-page-scroll");
  });
});

describe("a plus on every category, no docked bar or composer", () => {
  it("removed the docked add bar and add panel from code and styles", async () => {
    const styles = await css();
    expect(styles).not.toContain(".add-dock");
    expect(styles).not.toContain(".add-task-button");
    expect(styles).not.toContain(".composer-panel");
    const dayMotion = await source("../motion/composer.css");
    expect(dayMotion).not.toContain(".composer-anchor");
    expect(dayMotion).not.toContain("composer-panel-in");
    // The task screen and keyboard bar animations still live in that file.
    expect(dayMotion).toContain(".task-page");
    expect(dayMotion).toContain(".keybar-anchor");
  });

  it("gives every header a 44px + aimed at its own category", async () => {
    const view = await source("./DayView.tsx");
    expect(view).not.toContain("Composer");
    expect(view).not.toContain("Add a task");
    expect(view).toContain('aria-label={`Add task to ${name}`}');
    expect(view).toContain("inline-add-trigger");
    expect(view).toContain('data-inline-add-keep-tap');
    const styles = await css();
    expect(styles).toMatch(/\.inline-add-trigger\s*\{[^}]*background:\s*none/);
    expect(styles).toContain("min-height: 44px");
  });

  it("keeps the sheet and shows empty categories through the day section rule", async () => {
    const view = await source("./DayView.tsx");
    expect(view).toContain("className=\"sheet mt-3 flex-1\"");
    expect(view).toContain("Nothing planned");
    const sections = await source("../domain/daySections.ts");
    expect(sections).toContain("if (row.section.category) return true");
    expect(sections).toContain("noCategories");
  });

  it("opens a goals popover from the category name", async () => {
    const view = await source("./DayView.tsx");
    expect(view).toContain('aria-label={`Add goal to ${name}`}');
    expect(view).toContain("Archive");
    expect(view).toContain("createPortal(");
    expect(view).toContain("day-pop fixed z-20");
  });

  it("keeps that popover anchored on scroll/resize and flips it above when cramped", async () => {
    const view = await source("./DayView.tsx");
    expect(view).toContain('window.addEventListener("scroll", place, true)');
    expect(view).toContain('window.addEventListener("resize", place)');
    expect(view).toContain('window.removeEventListener("scroll", place, true)');
    expect(view).toContain('window.removeEventListener("resize", place)');
    expect(view).toContain("const height = el.offsetHeight;");
    expect(view).toContain("below + height + edge > window.innerHeight");
    expect(view).toContain("above >= edge");
    expect(view).toContain('popoverPos.above ? "origin-bottom-left" : "origin-top-left"');
  });

  it("follows viewport changes for the calendar week/month mode", async () => {
    const view = await source("./DayView.tsx");
    expect(view).toContain('window.matchMedia?.("(min-width: 1024px)").matches');
    expect(view).toContain('window.matchMedia("(min-width: 1024px)")');
    expect(view).toContain('query.addEventListener("change", update)');
    expect(view).toContain("query.removeEventListener(\"change\", update)");
    expect(view).toContain("query.addListener(update)");
    expect(view).toContain("query.removeListener(update)");
    expect(view).toContain('setMode(query.matches ? "month" : "week")');
  });
});

describe("the inline field", () => {
  it("renders the task InlineAdd at the end of a list, and goals only via the persistent field", async () => {
    const view = await source("./DayView.tsx");
    expect(view).toContain("placeholder=\"New task\"");
    expect(view).toContain("<InlineAdd");
    // GG-01 review 1: ONE goal-adding path — CategoryGoals must not render a
    // goal InlineAdd alongside the persistent GoalAddField any more.
    const goals = await source("./CategoryGoals.tsx");
    expect(goals).not.toContain("placeholder=\"New goal\"");
    expect(goals).not.toContain("<InlineAdd");
    expect(goals).toContain("<GoalAddField");
  });

  it("mounts and focuses from the same tap, never after a timer", async () => {
    const view = await source("./DayView.tsx");
    expect(view).toContain("flushSync(");
    expect(view).toContain("openInline(");
    const field = await source("./InlineAdd.tsx");
    expect(field).toContain("useLayoutEffect(");
    expect(field).toContain(".focus(");
    expect(field).toContain("scrollIntoView(");
    expect(field).not.toContain("setTimeout");
  });

  it("saves on every escape route and swallows the dismissing click", async () => {
    const field = await source("./InlineAdd.tsx");
    expect(field).toContain('reason: "blur"');
    expect(field).toContain('reason: "keyboard-hide"');
    expect(field).toContain('reason: "unmount"');
    expect(field).toContain('reason: "background"');
    expect(field).toContain("visibilitychange");
    expect(field).toContain("pagehide");
    expect(field).toContain("keyboard === 0");
    const view = await source("./DayView.tsx");
    expect(view).toContain('commit("outside")');
    expect(view).toContain('commit("day-change")');
    expect(view).toContain('commit("navigation")');
    expect(view).toContain('commit("switch")');
    expect(view).toContain('"pointerdown", onPointerDown, true');
    expect(view).toContain('"click", onClickCapture, true');
    expect(view).toContain("suppressClick.current");
  });

  it("gives the page room above the keyboard while the field is open", async () => {
    const view = await source("./DayView.tsx");
    expect(view).toContain("useKeyboardInset");
    expect(view).toContain("keyboard + 104");
  });

  it("keeps the save-once rule in a pure module", async () => {
    const rule = await source("./inlineSave.ts");
    expect(rule).toContain("export function reduceDraft");
    expect(rule).toContain("settled");
    expect(rule).toContain("cancel");
  });

  it("shares the keyboard hook with the task page", async () => {
    const page = await source("./task-page/TaskPage.tsx");
    const habit = await source("./HabitEditor.tsx");
    for (const editor of [page, habit]) {
      expect(editor).toContain("= useEditorViewport()");
      expect(editor).not.toContain("function useEditorViewport");
    }
    expect(page).toContain("keyboard.overlap");
    expect(habit).toContain("overflow-y-auto overscroll-contain");
  });
});
