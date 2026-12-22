import { describe, expect, it } from "vitest";
import {
  canSubmitSharedNote,
  SHARED_NOTE_INPUT_MAX,
  SHARED_NOTE_MAX,
  sharedNoteLength,
} from "./NoteComposer";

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
    expect(toggle).toContain("target: SharedProfile, self: SharedProfile");
    expect(toggle).toContain("profileLabel(target)");
    expect(toggle).not.toContain('"her view"');
  });

  it("uses the shared component in the category editor with derived profiles", async () => {
    const categories = await source("../CategoriesView.tsx");
    expect(categories).toContain('import { PrivacyToggle } from "./shared/PrivacyToggle";');
    expect(categories).toContain("<PrivacyToggle");
    expect(categories).toContain("shared={isSharedCategory(cat)}");
    expect(categories).toContain("self={sync.currentProfile()}");
    expect(categories).toContain("target={otherProfile(sync.currentProfile())}");
    expect(categories).not.toContain("aria-label={`Share ${cat.name}`}");
  });

  it("tells the user in Settings that categories start shared", async () => {
    const settings = await source("../SettingsView.tsx");
    expect(settings).toContain("Categories are shared by default");
    expect(settings).toContain("no confirmation is");
  });
});

describe("shared note draft", () => {
  it("counts Unicode code points and matches the hub's 20,000-code-point cap", () => {
    expect(SHARED_NOTE_MAX).toBe(20_000);
    expect(sharedNoteLength("abc")).toBe(3);
    const emoji = "\u{1F600}";
    // Two UTF-16 units, but one code point — exactly what the hub counts.
    expect(emoji.length).toBe(2);
    expect(sharedNoteLength(emoji)).toBe(1);
    expect(sharedNoteLength(emoji.repeat(SHARED_NOTE_MAX))).toBe(SHARED_NOTE_MAX);
    expect(canSubmitSharedNote(emoji.repeat(SHARED_NOTE_MAX), { saving: false })).toBe(true);
    expect(sharedNoteLength(emoji.repeat(SHARED_NOTE_MAX + 1))).toBe(SHARED_NOTE_MAX + 1);
    expect(canSubmitSharedNote(emoji.repeat(SHARED_NOTE_MAX + 1), { saving: false })).toBe(false);
  });

  it("leaves room in the input for a surrogate pair per code point", () => {
    expect(SHARED_NOTE_INPUT_MAX).toBe(SHARED_NOTE_MAX * 2);
    // The input bound never truncates a valid all-emoji note at the cap.
    expect("\u{1F600}".repeat(SHARED_NOTE_MAX).length).toBeLessThanOrEqual(SHARED_NOTE_INPUT_MAX);
  });

  it("blocks empty, over-limit, saving and unavailable drafts", () => {
    expect(canSubmitSharedNote(" hi ", { saving: false })).toBe(true);
    expect(canSubmitSharedNote("   ", { saving: false })).toBe(false);
    expect(canSubmitSharedNote("x".repeat(SHARED_NOTE_MAX + 1), { saving: false })).toBe(false);
    expect(canSubmitSharedNote("hi", { saving: true })).toBe(false);
    expect(canSubmitSharedNote("hi", { saving: false, disabled: true })).toBe(false);
    expect(canSubmitSharedNote("xxxxx", { saving: false, limit: 4 })).toBe(false);
  });

  it("keeps the composer reachable when the shared view is empty", async () => {
    const shared = await source("../SharedView.tsx");
    const emptyStart = shared.indexOf("Nothing shared yet");
    expect(emptyStart).toBeGreaterThan(-1);
    const emptyEnd = shared.indexOf(") : (", emptyStart);
    expect(emptyEnd).toBeGreaterThan(emptyStart);
    // The only cross-profile write must not disappear with the first snapshot.
    expect(shared.slice(emptyStart, emptyEnd)).toContain("{composer}");
  });

  it("shows the count, loading and error states in the composer", async () => {
    const composer = await source("./NoteComposer.tsx");
    expect(composer).toContain("export const SHARED_NOTE_MAX = 20_000");
    expect(composer).toContain("Array.from(text).length");
    expect(composer).toContain("maxLength={SHARED_NOTE_INPUT_MAX}");
    expect(composer).toContain("{count}/{limit}");
    // The counter is visible, but it must not announce on every keystroke.
    expect(composer).not.toContain('aria-live="polite"');
    expect(composer).toContain("disabled={disabled || saving}");
    expect(composer).toContain("disabledReason");
    expect(composer).toContain('aria-invalid={over || Boolean(error)}');
    expect(composer).toContain("disabled={!ready}");
    expect(composer).toContain('saving ? "Adding…" : "Add"');
    expect(composer).toContain('role="alert"');
    // Sky language: the field and Add chip reuse the shared Sky classes.
    expect(composer).toContain('className="sky-field"');
    expect(composer).toContain('className="sky-chip"');
    // Copy uses the fixed SJ / SA initials, never a raw profile id.
    expect(composer).toContain("profileLabel(target)");
  });
});
