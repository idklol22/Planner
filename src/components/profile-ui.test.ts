/** Source-level checks for the shared-profile UI polish. The vitest environment
 *  is node and these components are providers/hooks based, so the contract is
 *  checked the same way as sheet-ui.test.ts: against the shipped source. */

import { describe, expect, it } from "vitest";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

const switcher = () => source("./ProfileSwitcher.tsx");
const shared = () => source("./SharedView.tsx");
const shell = () => source("./AppShell.tsx");
const day = () => source("./DayView.tsx");

describe("profile circles", () => {
  it("are one tab stop with arrow, Home and End selection", async () => {
    const s = await switcher();
    expect(s).toContain('role="group"');
    expect(s).toContain("onKeyDown={onKeyDown}");
    expect(s).toContain("tabIndex={active ? 0 : -1}");
    for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"]) {
      expect(s).toContain(`case "${key}"`);
    }
    expect(s).toContain("event.preventDefault();");
    expect(s).toContain("event.stopPropagation();"); // keep the day's arrow shortcuts from firing too
    expect(s).toContain("onChange(profile);");
    expect(s).toContain("circles.current[next]?.focus();");
    expect(s).toContain("aria-pressed={active}");
    expect(s).toContain('aria-label={`View ${LABELS[profile]} profile`}');
  });

  it("use the theme's focus ring and motion token", async () => {
    const s = await switcher();
    expect(s).toContain("ui-press");
    expect(s).toContain("transition-colors");
    expect(s).toContain("duration-[var(--motion-fast)]");
    expect(s).toContain("focus-visible:ring-2 focus-visible:ring-accent");
    expect(s).toContain("data-profile-circle");
    expect(s).toContain("data-profile-switcher");
  });
});

describe("switching profiles", () => {
  it("replays the theme fade and restores keyboard focus to the active circle", async () => {
    const s = await shell();
    expect(s).toContain('prefersReducedMotion, usePresence } from "../lib/motion"');
    expect(s).toContain('const profileFade = prefersReducedMotion() ? "" : "animate-fade";');
    expect(s).toContain("key={profile}");
    expect(s).toContain("${profileFade}");
    expect(s).toContain("const switchProfile = useCallback(");
    expect(s).toContain("focusProfileCircle.current = true;");
    expect(s).toContain('[data-profile-circle][aria-pressed="true"]');
    expect(s).toContain("?.focus();");
    expect(s.match(/onProfile=\{switchProfile\}/g) ?? []).toHaveLength(2);
  });

  it("leaves the day view's shortcuts and route switch intact", async () => {
    const s = await shell();
    for (const key of ["n", "t", "ArrowLeft", "ArrowRight"]) {
      expect(s).toContain(`e.key === "${key}"`);
    }
    expect(s).toContain('profile !== "me"');
    expect(s).toContain('profile === "me" ? (');
    expect(s).toContain("<SharedView profile={profile} onProfile={switchProfile} />");

    const v = await day();
    expect(v).toContain("<ProfileSwitcher value={profile} onChange={onProfile} />");
    expect(v).toContain("focus-visible:ring-2 focus-visible:ring-accent");
  });
});

describe("shared view states", () => {
  it("shows a themed skeleton while loading and only claims emptiness on a real empty snapshot", async () => {
    const s = await shared();
    expect(s).toContain('const pulse = prefersReducedMotion() ? "" : "animate-pulse";');
    expect(s).toContain("function SharedSkeleton(");
    expect(s).toContain("<SharedSkeleton pulse={pulse} />");
    expect(s).toContain("bg-[var(--hover)]");
    expect(s).toContain('aria-hidden="true"');
    expect(s).toContain("aria-busy={loading}");
    expect(s).toContain('"Loading her planner…"');
    expect(s).toContain("loading ? (");
    expect(s).toContain("error || !configured ? null : isEmpty ? (");
    expect(s).toContain("Nothing shared yet");
  });

  it("names an unreachable hub, with a retry, instead of a silent empty view", async () => {
    const s = await shared();
    expect(s).toContain('role="alert"');
    expect(s).toContain("Couldn't reach her planner. {error}");
    expect(s).toContain("Unavailable");
    expect(s).toContain("Try again");
    expect(s).toContain("setError(friendlyHubError(cause));");
    expect(s).toContain("Connect a hub in Settings to see her planner and leave notes.");
  });

  it("keeps chips, task groups and notes usable on a narrow screen", async () => {
    const s = await shared();
    expect(s).toContain("overflow-x-auto");
    expect(s).toContain("no-scrollbar");
    expect(s).toContain("sm:flex-wrap");
    expect(s).toContain("sm:overflow-visible");
    expect(s).toContain("shrink-0 whitespace-nowrap");
    expect(s).toContain("min-w-0 flex-1 truncate");
    expect(s).toContain("whitespace-pre-wrap break-words");
  });

  it("stays read only: marks, never edit/complete/drag controls for their data", async () => {
    const s = await shared();
    expect(s).toContain("Read only");
    expect(s.match(/<TaskMark/g) ?? []).toHaveLength(2); // tasks and goals
    for (const forbidden of ['type="checkbox"', "draggable", "onDrag", "useStore", "actions."]) {
      expect(s).not.toContain(forbidden);
    }
  });
});

describe("shared note composer wiring", () => {
  it("uses the reusable composer instead of a second inline form", async () => {
    const s = await shared();
    expect(s).toContain('import { NoteComposer } from "./shared/NoteComposer";');
    expect(s).toContain("<NoteComposer");
    expect(s).not.toContain("<form");
    expect(s).not.toContain('type="submit"');
    expect(s).not.toContain("FormEvent");
  });

  it("passes the viewed profile, draft, saving and error through, without changing the hub call", async () => {
    const s = await shared();
    // SharedView is mounted for "her"; passing the prop keeps the composer label
    // in step with the profile the note is addressed to.
    expect(s).toContain("target={profile}");
    for (const prop of [
      "value={draft}",
      "onSubmit={addNote}",
      "saving={saving}",
      "disabled={!client || !configured}",
      "error={noteError}",
    ]) {
      expect(s).toContain(prop);
    }
    expect(s).toContain("await client.addSharedNote(profile, text);");
    expect(s).toContain("setNoteError(message);");
    expect(s).toContain("setNoteError(null);");
    expect(s).toContain("disabledReason=");
    expect(s).toContain("Connect a hub in Settings to leave a note.");
  });
});

describe("round-1 audit guards", () => {
  it("sequences shared loads, drops stale data and reports refresh failure distinctly", async () => {
    const s = await shared();
    expect(s).toContain("createRequestSequencer()");
    expect(s).toContain("const request = sequencer.start();");
    expect(s).toContain("if (request.isStale()) return false;");
    expect(s).toContain("return () => sequencer.abortAll();");
    expect(s).toContain("setError(null);"); // no stale error without a hub
    expect(s).toContain("const [fresh, setFresh] = useState(false);");
    expect(s).toContain("loading || !fresh || error");
    expect(s).toContain("shouldClearDraft(draftRef.current, text)");
    expect(s).toContain('notify("Note added", "success");');
    expect(s).toContain('notify("Note added but couldn\'t refresh", "info");');
    expect(s).toContain('role="status" aria-live="polite"');
    expect(s).toContain('import { pushWidgetSnapshot } from "./shared/widgetBridge";');
    expect(s).not.toContain("PlannerWidget.update");
  });

  it("rolls the shared date at midnight only while following today", async () => {
    const s = await shared();
    expect(s).toContain("const today = useTodayTick();");
    expect(s).toContain("rolledDate(followToday.current, current, today)");
    expect(s).toContain("followToday.current = next === today;");
    expect(s).toContain("moveDate(addDays(date, -1))");
    expect(s).toContain("moveDate(addDays(date, 1))");
  });

  it("re-pushes the self widget when the day changes", async () => {
    const s = await shell();
    expect(s).toContain("import { useTodayTick } from \"./shared/todayTick\";");
    expect(s).toContain("const today = useTodayTick();");
    expect(s).toContain("pushWidgetSnapshot(selfWidgetSnapshot(data, today));");
    expect(s).toContain("[widgetTasks, data.categories, profile, today]");
    expect(s).toContain("import { hasOpenPopup } from \"./shared/popup\";");
    expect(s).toContain("if (hasOpenPopup()) return;");
  });

  it("lets open menus take Escape before a page closes", async () => {
    const v = await day();
    expect(v).toContain('import { useEscapeCloses } from "./shared/popup";');
    expect(v).toContain("useEscapeCloses(mainMenu || listMenu");
    expect(v).toContain("useEscapeCloses(menu, () => setMenu(false));");
    expect(v.match(/data-popup-open="true"/g) ?? []).toHaveLength(3);
    expect(v).toContain("lg:h-14");
    const s = await shared();
    expect(s).toContain("lg:h-14");
  });

  it("ignores modified arrow keys on the profile circles", async () => {
    const s = await switcher();
    expect(s).toContain("import { isPlainProfileKey } from \"./shared/profileKeys\";");
    expect(s).toContain("if (!isPlainProfileKey(event)) return;");
  });
});
