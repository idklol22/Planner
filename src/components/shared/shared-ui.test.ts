import { describe, expect, it } from "vitest";
import { canSubmitSharedNote, SHARED_NOTE_MAX, sharedNoteLength } from "./NoteComposer";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

describe("category privacy toggle", () => {
  it("is a labelled, described switch with a visible state and theme-true motion", async () => {
    const toggle = await source("./PrivacyToggle.tsx");
    expect(toggle).toContain('role="switch"');
    expect(toggle).toContain("aria-checked={shared}");
    expect(toggle).toContain("aria-label={`Share ${name}`}");
    expect(toggle).toContain("aria-describedby={hintId}");
    expect(toggle).toContain("ui-switch-knob");
    expect(toggle).toContain("bg-accent");
    expect(toggle).toContain("min-h-11");
    // Small screens: the copy wraps above the switch instead of squashing it.
    expect(toggle).toContain("flex-wrap");
    expect(toggle).toContain("basis-44");
    // Explanatory text replaces a confirmation dialog.
    expect(toggle).toContain("No confirmation needed");
    expect(toggle).toContain("visible in ${view}.");
    expect(toggle).toContain("hidden from ${view}.");
    expect(toggle).toContain("export function privacyViewLabel(");
    expect(toggle).toContain("target?: SharedProfile;");
  });

  it("uses the shared default and the shared component in the category editor", async () => {
    const categories = await source("../CategoriesView.tsx");
    expect(categories).toContain('import { PrivacyToggle } from "./shared/PrivacyToggle";');
    expect(categories).toContain("<PrivacyToggle");
    expect(categories).toContain("shared={isSharedCategory(cat)}");
    expect(categories).not.toContain("aria-label={`Share ${cat.name}`}");
  });

  it("tells the user in Settings that categories start shared", async () => {
    const settings = await source("../SettingsView.tsx");
    expect(settings).toContain("Categories are shared by default");
    expect(settings).toContain("no confirmation is");
  });
});

describe("shared note draft", () => {
  it("counts characters and matches the hub's 20,000 cap", () => {
    expect(SHARED_NOTE_MAX).toBe(20_000);
    expect(sharedNoteLength("abc")).toBe(3);
  });

  it("blocks empty, over-limit, saving and unavailable drafts", () => {
    expect(canSubmitSharedNote(" hi ", { saving: false })).toBe(true);
    expect(canSubmitSharedNote("   ", { saving: false })).toBe(false);
    expect(canSubmitSharedNote("x".repeat(SHARED_NOTE_MAX + 1), { saving: false })).toBe(false);
    expect(canSubmitSharedNote("hi", { saving: true })).toBe(false);
    expect(canSubmitSharedNote("hi", { saving: false, disabled: true })).toBe(false);
    expect(canSubmitSharedNote("xxxxx", { saving: false, limit: 4 })).toBe(false);
  });

  it("shows the count, loading and error states in the composer", async () => {
    const composer = await source("./NoteComposer.tsx");
    expect(composer).toContain("export const SHARED_NOTE_MAX = 20_000");
    expect(composer).toContain("maxLength={limit}");
    expect(composer).toContain("{count}/{limit}");
    // The counter is visible, but it must not announce on every keystroke.
    expect(composer).not.toContain('aria-live="polite"');
    expect(composer).toContain("disabled={disabled || saving}");
    expect(composer).toContain("disabledReason");
    expect(composer).toContain('aria-invalid={over || Boolean(error)}');
    expect(composer).toContain("disabled={!ready}");
    expect(composer).toContain('saving ? "Adding…" : "Add"');
    expect(composer).toContain('role="alert"');
  });
});
