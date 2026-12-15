/** Source-level checks for the shared-profile UI polish. The vitest environment
 *  is node and these components are providers/hooks based, so the contract is
 *  checked the same way as sheet-ui.test.ts: against the shipped source. */

import { describe, expect, it } from "vitest";
import { profileLabel } from "../shared/model";

async function source(path: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(path, import.meta.url), "utf8").split("\r\n").join("\n");
}

const switcher = () => source("./ProfileSwitcher.tsx");
const shared = () => source("./SharedView.tsx");
const shell = () => source("./AppShell.tsx");
const day = () => source("./DayView.tsx");
const settings = () => source("./SettingsView.tsx");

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
    expect(s).toContain("onChange(SHARED_PROFILES[next]);");
    expect(s).toContain("aria-pressed={active}");
    expect(s).toContain("aria-label={`View ${label}'s day`}");
  });

  it("labels the circles with fixed initials and uses the theme token", async () => {
    expect(profileLabel("me")).toBe("SJ");
    expect(profileLabel("her")).toBe("SA");
    const s = await switcher();
    expect(s).toContain("ui-press");
    expect(s).toContain("transition-colors");
    expect(s).toContain("duration-[var(--motion-fast)]");
    expect(s).toContain("focus-visible:ring-2 focus-visible:ring-accent");
    expect(s).toContain("data-profile-circle");
    expect(s).toContain("data-profile-switcher");
    expect(s).not.toContain('const LABELS: Record<SharedProfile, string>');
  });

  it("gives every circle a 44px tap target and never focuses the outgoing one", async () => {
    const s = await switcher();
    expect(s).toContain("h-11 min-h-11 w-11 min-w-11");
    expect(s).not.toContain("circles.current[next]?.focus();");
    expect(s).toContain("post-commit effect");
  });
});

describe("switching profiles", () => {
  it("replays the theme fade and restores keyboard focus to the active circle", async () => {
    const s = await shell();
    const motionImport = /import \{[^}]*\} from "\.\.\/lib\/motion";/.exec(s)?.[0] ?? "";
    for (const symbol of ["prefersReducedMotion", "useAfterFirstPaint", "usePresence", "useSceneHold"]) {
      expect(motionImport).toContain(symbol);
    }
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
    expect(s).toContain('profile !== self');
    expect(s).toContain("profile === other ? (");
    expect(s).toContain("<SharedView");

    const v = await day();
    expect(v).toContain("<ProfileSwitcher value={profile} onChange={onProfile} />");
    expect(v).toContain("focus-visible:ring-2 focus-visible:ring-accent");
  });
});

describe("shared view states", () => {
  it("shows a themed skeleton only on the first load and refreshes inline", async () => {
    const s = await shared();
    expect(s).toContain('const pulse = prefersReducedMotion() ? "" : "animate-pulse";');
    expect(s).toContain("function SharedSkeleton(");
    expect(s).toContain("{loading ? (");
    expect(s).toContain("<SharedSkeleton pulse={pulse} />");
    expect(s).toContain("bg-[var(--hover)]");
    expect(s).toContain('aria-hidden="true"');
    expect(s).toContain("aria-busy={busy}");
    expect(s).toContain("`Loading ${profileLabel(other)}'s planner…`");
    expect(s).toContain("refreshing && (");
    expect(s).toContain("Refreshing…");
    // A refresh never replaces the tree: only `loading` shows the skeleton.
    expect(s).toContain("const [refreshing, setRefreshing] = useState(false);");
    expect(s).toContain("if (loadedOnce.current) setRefreshing(true);");
    expect(s).toContain("Nothing shared yet");
  });

  it("names an unreachable hub, with a retry, instead of a silent empty view", async () => {
    const s = await shared();
    expect(s).toContain('role="alert"');
    expect(s).toContain("Couldn't reach {profileLabel(other)}'s planner. {error}");
    expect(s).toContain("Unavailable");
    expect(s).toContain("Try again");
    expect(s).toContain("setError(friendlyHubError(cause));");
    expect(s).toContain("Connect a hub in Settings to see {profileLabel(other)}'s planner and leave notes.");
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

  it("stays read only and uses contrast-safe row dividers", async () => {
    const s = await shared();
    expect(s).toContain("Read only");
    expect(s.match(/<TaskMark/g) ?? []).toHaveLength(2); // tasks and goals
    for (const forbidden of ['type="checkbox"', "draggable", "onDrag", "useStore", "actions."]) {
      expect(s).not.toContain(forbidden);
    }
    expect(s.match(/border-b border-line-2/g) ?? []).toHaveLength(5); // error + skeleton + tasks + goals + notes
    expect(s).not.toContain("border-b border-line ");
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

  it("passes the derived other profile, draft, saving and error through", async () => {
    const s = await shared();
    expect(s).toContain("const other = otherProfile(self);");
    expect(s).toContain("target={other}");
    expect(s).toContain("self={self}");
    for (const prop of [
      "value={draft}",
      "onSubmit={addNote}",
      "saving={saving}",
      "disabled={!client || !configured}",
      "error={noteError}",
    ]) {
      expect(s).toContain(prop);
    }
    expect(s).toContain("await client.addSharedNote(other, text);");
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
    expect(s).toContain("if (superseded()) return { ok: false, stale: true };");
    expect(s).toContain("return () => sequencer.abortAll();");
    expect(s).toContain("setError(null);"); // no stale error without a hub
    expect(s).toContain("const [fresh, setFresh] = useState(false);");
    expect(s).toContain("busy || !fresh || error");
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
    expect(s).toContain('import { useTodayTick } from "./shared/todayTick";');
    expect(s).toContain("const today = useTodayTick();");
    expect(s).toContain("pushWidgetSnapshot(selfWidgetSnapshot(data, today));");
    expect(s).toContain("[widgetTasks, data.categories, profile, self, today]");
    expect(s).toContain('import { hasOpenPopup } from "./shared/popup";');
    expect(s).toContain("if (hasOpenPopup()) return;");
  });

  it("lets the topmost open menu take Escape before a page closes", async () => {
    const v = await day();
    expect(v).toContain('import { useMenuKeyboard } from "./shared/popup";');
    expect(v).toContain("useMenuKeyboard(mainMenu, mainPopover, mainButton, setMainMenu)");
    expect(v).toContain("useMenuKeyboard(listMenu, listPopover, listButton, setListMenu)");
    expect(v).toContain("useMenuKeyboard(menu, popover, nameButton, setMenu)");
    expect(v.match(/data-popup-open="true"/g) ?? []).toHaveLength(3);
    expect(v).toContain("lg:h-14");
    const s = await shared();
    expect(s).toContain("lg:h-14");
  });

  it("ignores modified arrow keys on the profile circles", async () => {
    const s = await switcher();
    expect(s).toContain('import { isPlainProfileKey } from "./shared/profileKeys";');
    expect(s).toContain("if (!isPlainProfileKey(event)) return;");
  });
});

describe("round-2 cross-profile audit", () => {
  it("exposes an explicit device-owner setting with token ownership copy", async () => {
    const s = await settings();
    expect(s).toContain("This device is");
    expect(s).toContain("aria-label=\"This device is\"");
    expect(s).toContain("SHARED_PROFILES.map((profile)");
    expect(s).toContain("sync.setCurrentProfile(profile)");
    expect(s).toContain("const self = sync.currentProfile();");
    expect(s).toContain("Current: {profileLabel(self)}");
    expect(s).toContain("Ownership follows the device token");
    expect(s).toContain("no data is cleared");
    expect(s).toContain("device profile and Hub URL/token");
  });

  it("derives self/other everywhere instead of hardcoding me/her", async () => {
    const shellSource = await shell();
    expect(shellSource).toContain('import { useSync } from "../state/sync";');
    expect(shellSource).toContain("const self = sync.currentProfile();");
    expect(shellSource).toContain("const other = otherProfile(self);");
    expect(shellSource).toContain("useState<SharedProfile>(() => self)");
    expect(shellSource).toContain("setProfile(self);");
    expect(shellSource).not.toContain('useState<SharedProfile>("me")');

    const sharedSource = await shared();
    expect(sharedSource).toContain("sharedView(other, request.signal)");
    expect(sharedSource).toContain("sharedNotesFor(data.notes, other)");
    expect(sharedSource).toContain("sharedWidgetSnapshot(data, other, date)");
    expect(sharedSource).toContain("disabled={busy || saving}");
  });

  it("keeps the note draft in the shell so a profile swap never clears it", async () => {
    const shellSource = await shell();
    expect(shellSource).toContain('const [noteDraft, setNoteDraft] = useState("");');
    expect(shellSource).toContain("draft={noteDraft}");
    expect(shellSource).toContain("onDraft={setNoteDraft}");
    const sharedSource = await shared();
    expect(sharedSource).toContain("draft: string;");
    expect(sharedSource).toContain("onDraft: (value: string) => void;");
    expect(sharedSource).toContain("if (shouldClearDraft(draftRef.current, text)) onDraft(\"\");");
    expect(sharedSource).not.toContain("const [draft, setDraft] = useState");
  });

  it("focuses a menu page's Back button and restores the trigger on close", async () => {
    const shellSource = await shell();
    expect(shellSource).toContain("const backRef = useRef<HTMLButtonElement>(null);");
    expect(shellSource).toContain("backRef.current?.focus();");
    expect(shellSource).toContain("ref={backRef}");
    expect(shellSource).toContain("const menuTrigger = useRef<HTMLElement | null>(null);");
    expect(shellSource).toContain("menuTrigger.current = active instanceof HTMLElement ? active : null;");
    expect(shellSource).toContain("trigger.focus();");
    expect(shellSource).toContain("onOpenPage={openPage}");
    expect(shellSource).toContain("const manageCategories = useCallback(() => openPage(\"categories\"), [openPage]);");
    expect(shellSource).toContain("onManageCategories={manageCategories}");
  });

  it("rolls the day view at midnight without overriding manual navigation", async () => {
    const shellSource = await shell();
    expect(shellSource).toContain("rollSelectedOnMidnight } from \"./shared/sharedGuards\"");
    expect(shellSource).toContain("const previousToday = useRef(today);");
    expect(shellSource).toContain("rollSelectedOnMidnight(old, today, current)");
  });
});
