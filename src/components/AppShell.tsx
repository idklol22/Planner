import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { addDays, todayISO, type ISODate } from "../domain/dates";
import { MOTION_MS, prefersReducedMotion, usePresence } from "../lib/motion";
import { useNavCommand } from "../state/deeplink";
import { otherProfile, type SharedProfile } from "../shared/model";
import { selfWidgetSnapshot } from "../shared/widget";
import { useStore } from "../state/store";
import { useSync } from "../state/sync";
import { useThemeState } from "../theme/store";
import { ArchiveView } from "./ArchiveView";
import { CategoriesView } from "./CategoriesView";
import { DayView, type MenuPage } from "./DayView";
import { TaskMark } from "./TaskMark";
import { HabitsView } from "./HabitsView";
import { SettingsView } from "./SettingsView";
import { SharedView } from "./SharedView";
import { useAndroidBack } from "../state/androidBack";
import { hasOpenPopup } from "./shared/popup";
import { rollSelectedOnMidnight } from "./shared/sharedGuards";
import { useTodayTick } from "./shared/todayTick";
import { pushWidgetSnapshot } from "./shared/widgetBridge";
import { useEdgeBackSwipe } from "./pageSwipe";

const TITLES: Record<MenuPage, string> = {
  categories: "Categories",
  habits: "Habits",
  archive: "Archive",
  settings: "Settings",
};

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.tagName === "INPUT" ||
    el.tagName === "TEXTAREA" ||
    el.tagName === "SELECT" ||
    el.isContentEditable
  );
}

/** True while the task document page (`#/task/<id>`, rendered elsewhere) is open. */
function useOnTaskRoute(): boolean {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return hash.startsWith("#/task/");
}

/** Full-screen page opened from the menu, with a back arrow. It pushes in from
 *  the right, follows an edge drag 1:1, and pops back out on exit. */
function MenuPageView({
  page,
  closing,
  dragging,
  dragDx,
  onBack,
  bind,
}: {
  page: MenuPage;
  closing: boolean;
  dragging: boolean;
  dragDx: number;
  onBack: () => void;
  bind: ReturnType<typeof useEdgeBackSwipe>["bind"];
}) {
  const backRef = useRef<HTMLButtonElement>(null);
  // The page covers the app, so move focus to its Back button as it opens.
  // AppShell puts focus back on the trigger once the page has closed.
  useEffect(() => {
    backRef.current?.focus();
  }, [page]);
  return (
    <div
      {...bind}
      className={`page touch-pan-y fixed inset-0 z-50 overflow-y-auto overflow-x-hidden overscroll-contain ${
        closing ? "is-exiting" : ""
      } ${dragging ? "is-dragging" : ""}`}
      style={dragging ? { transform: `translateX(${dragDx}px)` } : undefined}
    >
      <div className="mx-auto flex min-h-full w-full max-w-[720px] flex-col overscroll-contain">
        <header className="page-header flex shrink-0 flex-col items-start px-2 pb-3 pt-[calc(6px+var(--safe-top))] md:px-4">
          <button
            ref={backRef}
            onClick={onBack}
            aria-label="Back"
            className="page-back ui-press flex h-11 min-w-11 items-center justify-center text-accent"
          >
            <ChevronLeft size={26} strokeWidth={2.25} />
          </button>
          <h1 className="page-title min-w-0 max-w-full truncate px-3 text-[32px] font-bold leading-tight tracking-tight md:px-1">
            {TITLES[page]}
          </h1>
        </header>
        <div className="sheet flex-1">
          <div className="px-4 pb-[max(28px,var(--safe-bottom))] pt-5 md:px-6">
            {page === "categories" ? (
              <CategoriesView />
            ) : page === "habits" ? (
              <HabitsView date={todayISO()} />
            ) : page === "archive" ? (
              <ArchiveView />
            ) : (
              <SettingsView />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AppShell() {
  const today = useTodayTick();
  const { ready, data } = useStore();
  const sync = useSync();
  useThemeState(); // re-render the tree when the theme changes: category colours are re-lit per theme

  // Ownership is a device property from Settings, not a hardcoded "me". The
  // view toggles between that profile and the paired one.
  const self = sync.currentProfile();
  const other = otherProfile(self);
  const [profile, setProfile] = useState<SharedProfile>(() => self);
  // A note half-typed before a profile swap must survive the view swap.
  const [noteDraft, setNoteDraft] = useState("");

  // If the device owner changes in Settings, return to that profile's day.
  useEffect(() => {
    setProfile(self);
  }, [self]);

  // Keep the native home-screen widget in sync with today's top-level tasks.
  // While the other profile is on screen SharedView owns the snapshot instead.
  const widgetTasks = data.tasks;

  // A swap replaces the whole view, so replay the theme's short fade on the new
  // tree. Reduced motion (JS check plus the global CSS rule) keeps it instant.
  const profileFade = prefersReducedMotion() ? "" : "animate-fade";

  // The two circles live in the header of whichever view is mounted. Let the
  // post-commit effect move focus to the new active circle; never focus the
  // outgoing one here, since that node is about to be unmounted.
  const focusProfileCircle = useRef(false);
  const switchProfile = useCallback((next: SharedProfile) => {
    focusProfileCircle.current = true;
    setProfile(next);
  }, []);
  useEffect(() => {
    if (!focusProfileCircle.current) return;
    focusProfileCircle.current = false;
    document.querySelector<HTMLButtonElement>('[data-profile-circle][aria-pressed="true"]')?.focus();
  }, [profile]);

  useEffect(() => {
    if (profile !== self) return;
    // `today` is a dependency: without it a midnight tick leaves yesterday's
    // tasks on the native widget until some other edit happens.
    pushWidgetSnapshot(selfWidgetSnapshot(data, today));
    // Categories carry the names used by the snapshot's counts.
  }, [widgetTasks, data.categories, profile, self, today]);

  const onTask = useOnTaskRoute();
  const [selected, setSelected] = useState<ISODate>(todayISO());

  // Midnight rollover: an untouched "today" follows the ticking date; a date
  // the user navigated to is left exactly where they put it.
  const previousToday = useRef(today);
  useEffect(() => {
    const old = previousToday.current;
    if (old === today) return;
    previousToday.current = today;
    setSelected((current) => rollSelectedOnMidnight(old, today, current));
  }, [today]);

  const [page, setPage] = useState<MenuPage | null>(null);
  const [shownPage, setShownPage] = useState<MenuPage | null>(null);
  const [addSignal, setAddSignal] = useState(0);
  const nav = useNavCommand();
  const lastNav = useRef(0);

  // Keep the last page mounted until its pop-out animation has finished.
  const presence = usePresence(!!page, MOTION_MS.base);
  if (page && page !== shownPage) setShownPage(page);
  const menuTrigger = useRef<HTMLElement | null>(null);
  const openPage = useCallback((next: MenuPage) => {
    const active = document.activeElement;
    menuTrigger.current = active instanceof HTMLElement ? active : null;
    setPage(next);
  }, []);
  const back = useCallback(() => setPage(null), []);
  // Return focus to whatever opened the page, after the DOM has committed.
  useEffect(() => {
    if (page) return;
    const trigger = menuTrigger.current;
    if (!trigger) return;
    menuTrigger.current = null;
    trigger.focus();
  }, [page]);
  const edge = useEdgeBackSwipe({ enabled: presence.mounted && !presence.closing, onBack: back });

  // planner://today and planner://calories: show today and leave any menu page.
  useEffect(() => {
    if (!nav.seq || nav.seq === lastNav.current) return;
    lastNav.current = nav.seq;
    setSelected(nav.date || todayISO());
    setPage(null);
    if (window.location.hash.startsWith("#/task/")) window.location.hash = "";
  }, [nav]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      // An open menu/popover owns the keyboard: its capture handler closes it on
      // Escape, and arrows/letters belong to the menu, not to the day beneath.
      if (hasOpenPopup()) return;
      if (e.key === "Escape") {
        // A full-screen sheet (e.g. the habit editor) owns Escape while it is open.
        if (page && !document.querySelector('[role="dialog"]')) setPage(null);
        return;
      }
      if (page || onTask || profile !== self || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n") {
        e.preventDefault();
        setAddSignal((s) => s + 1);
      } else if (e.key === "t") {
        setSelected(todayISO());
      } else if (e.key === "ArrowLeft") {
        setSelected((d) => addDays(d, -1));
      } else if (e.key === "ArrowRight") {
        setSelected((d) => addDays(d, 1));
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page, onTask, profile, self]);

  useAndroidBack(
    () => ({
      overlay: hasOpenPopup() || !!document.querySelector('[role="dialog"]') || onTask || !!page,
      viewingOther: profile !== self,
    }),
    () => switchProfile(self),
  );

  if (!ready) {
    return (
      <div className="app-viewport flex flex-col items-center justify-center gap-3">
        <div className="animate-pulse">
          <TaskMark size={40} done />
        </div>
      </div>
    );
  }

  return (
    /* The task screen is an opaque overlay: keep the day painted so it shows under the slide,
       and so its rows do not replay their entrance on the way back. */
    <div className="app-viewport overflow-hidden" inert={onTask}>
      <main
        inert={!!page}
        className={`h-full overflow-y-auto overflow-x-hidden overscroll-contain ${
          presence.mounted ? "page-behind" : ""
        } ${edge.dragging ? "is-page-dragging" : ""} ${presence.closing ? "is-page-exiting" : ""}`}
      >
        <div
          key={profile}
          className={`mx-auto flex min-h-full w-full max-w-[560px] flex-col lg:max-w-[1200px] ${profileFade}`}
        >
          {profile === other ? (
            <SharedView
              self={self}
              draft={noteDraft}
              onDraft={setNoteDraft}
              onProfile={switchProfile}
            />
          ) : (
            <DayView
              selected={selected}
              onSelect={setSelected}
              addSignal={addSignal}
              onOpenPage={openPage}
              onManageCategories={() => openPage("categories")}
              active={!page && !onTask}
              profile={profile}
              self={self}
              onProfile={switchProfile}
            />
          )}
        </div>
      </main>
      {presence.mounted && shownPage && (
        <MenuPageView
          page={shownPage}
          closing={presence.closing}
          dragging={edge.dragging}
          dragDx={edge.dx}
          onBack={back}
          bind={edge.bind}
        />
      )}
    </div>
  );
}
