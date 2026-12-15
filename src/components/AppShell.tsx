import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { ChevronLeft } from "lucide-react";
import { addDays, todayISO, type ISODate } from "../domain/dates";
import { flagMoving, MOTION_MS, prefersReducedMotion, useAfterFirstPaint, usePresence, usePresenceEntered, useSceneHold } from "../lib/motion";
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
import { createCoalescer } from "../lib/widgetToggles";
import { pushWidgetSnapshot } from "./shared/widgetBridge";
import { useEdgeBackSwipe } from "./pageSwipe";

/** The day screen is the heaviest tree. Memoised, and handed a deferred `active`, so opening a menu page or the
 *  task page commits the new screen first and only then (at low priority) re-renders the day beneath it. */
const DayScreen = memo(DayView);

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
 *  the right, follows an edge drag 1:1 (the hook moves it directly, not through
 *  state), and pops back out on exit. The page body mounts one frame after the
 *  slide starts, so the commit that begins the push stays small. */
function MenuPageView({
  page,
  closing,
  onBack,
  bind,
  pageRef,
}: {
  page: MenuPage;
  closing: boolean;
  onBack: () => void;
  bind: ReturnType<typeof useEdgeBackSwipe>["bind"];
  pageRef: RefObject<HTMLDivElement | null>;
}) {
  const backRef = useRef<HTMLButtonElement>(null);
  const entered = usePresenceEntered(true);
  const bodyReady = useAfterFirstPaint();
  useSceneHold(MOTION_MS.sheet);
  useLayoutEffect(() => {
    flagMoving(pageRef.current, MOTION_MS.sheet);
  }, [pageRef]);
  // The page covers the app, so move focus to its Back button as it opens.
  // AppShell puts focus back on the trigger once the page has closed.
  useEffect(() => {
    backRef.current?.focus();
  }, [page]);
  return (
    <div
      {...bind}
      ref={pageRef}
      className={`page touch-pan-y fixed inset-0 z-50 overflow-y-auto overflow-x-hidden overscroll-contain ${
        closing ? "is-exiting" : entered ? "" : "is-pre"
      }`}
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
            {!bodyReady ? null : page === "categories" ? (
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
    const push = () => pushWidgetSnapshot(selfWidgetSnapshot(data, today));
    // Local store -> widget, never waiting for a hub round-trip. A tiny
    // debounce only coalesces bursts of edits.
    const coalescer = createCoalescer(push, 120);
    coalescer.schedule();
    // Re-push on resume so the home-screen widget is fresh without any code.
    const onVisible = () => {
      if (document.visibilityState === "visible") push();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      coalescer.cancel();
      document.removeEventListener("visibilitychange", onVisible);
    };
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
  const presence = usePresence(!!page, MOTION_MS.sheet);
  if (page && page !== shownPage) setShownPage(page);
  const menuTrigger = useRef<HTMLElement | null>(null);
  const openPage = useCallback((next: MenuPage) => {
    const active = document.activeElement;
    menuTrigger.current = active instanceof HTMLElement ? active : null;
    setPage(next);
  }, []);
  const back = useCallback(() => setPage(null), []);
  const manageCategories = useCallback(() => openPage("categories"), [openPage]);
  // Return focus to whatever opened the page, after the DOM has committed.
  useEffect(() => {
    if (page) return;
    const trigger = menuTrigger.current;
    if (!trigger) return;
    menuTrigger.current = null;
    trigger.focus();
  }, [page]);
  const pageRef = useRef<HTMLDivElement>(null);
  const behindRef = useRef<HTMLElement>(null);
  const edge = useEdgeBackSwipe({ enabled: presence.mounted && !presence.closing, onBack: back, pageRef, behindRef });
  const dayActive = useDeferredValue(!page && !onTask);

  // The day underneath is parallaxed while a page is pushed or popped. will-change is only set for that long.
  // The page is re-flagged on every direction change too: re-opening during the pop must keep its opaque
  // moving background until it has slid back in (the initial push is flagged on mount as well).
  useLayoutEffect(() => {
    if (!presence.mounted) return;
    flagMoving(behindRef.current, MOTION_MS.sheet);
    flagMoving(pageRef.current, MOTION_MS.sheet);
  }, [presence.mounted, presence.closing]);
  useEffect(() => {
    // The drag leaves its last position behind as the pop's starting point; clear it once the page is gone.
    if (presence.mounted) return;
    behindRef.current?.style.removeProperty("--behind-x");
    behindRef.current?.style.removeProperty("--behind-o");
  }, [presence.mounted]);
  useSceneHold(MOTION_MS.sheet, presence.closing);

  // The task page slides over the whole shell: give the shell the same parallax and dim, with no React work
  // (the attribute drives CSS keyframes in motion/composer.css). Layout effect: it must start with the page.
  const viewportRef = useRef<HTMLDivElement>(null);
  const wasOnTask = useRef(onTask);
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el || wasOnTask.current === onTask) return;
    wasOnTask.current = onTask;
    const ms = MOTION_MS.sheet;
    el.dataset.taskMotion = onTask ? "push" : "pop";
    const timer = window.setTimeout(() => {
      if (onTask) {
        // Hold the parallax for the whole task visit: the pop must start from
        // here, not from a snapped-back rest position under an opaque page.
        el.dataset.taskMotion = "covered";
        return;
      }
      delete el.dataset.taskMotion;
      el.style.removeProperty("--behind-x");
      el.style.removeProperty("--behind-o");
    }, ms + 40);
    return () => window.clearTimeout(timer);
  }, [onTask]);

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
      // A dialog (goal sheet, habit editor, task panel…) owns the keyboard too:
      // day shortcuts must not change the day, open a field or reorder behind it.
      if (document.querySelector('[role="dialog"]')) return;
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
    <div ref={viewportRef} className="app-viewport overflow-hidden" inert={onTask}>
      <main
        ref={behindRef}
        inert={!!page}
        className={`h-full overflow-y-auto overflow-x-hidden overscroll-contain ${
          presence.mounted ? "page-behind" : ""
        } ${presence.closing ? "is-page-exiting" : ""}`}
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
            <DayScreen
              selected={selected}
              onSelect={setSelected}
              addSignal={addSignal}
              onOpenPage={openPage}
              onManageCategories={manageCategories}
              active={dayActive}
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
          onBack={back}
          bind={edge.bind}
          pageRef={pageRef}
        />
      )}
    </div>
  );
}
