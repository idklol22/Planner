import { useCallback, useEffect, useRef, useState } from "react";
import { monthGrid, todayISO, type ISODate } from "../domain/dates";
import type { Habit } from "../domain/model";
import { MOTION_MS, usePresence } from "../lib/motion";
import { createCoalescer } from "../lib/widgetToggles";
import { otherProfile, type SharedProfile } from "../shared/model";
import { selfWidgetSnapshot } from "../shared/widget";
import { useNavCommand } from "../state/deeplink";
import { useStore } from "../state/store";
import { useSync } from "../state/sync";
import { useToast } from "../state/toast";
import { useThemeState } from "../theme/store";
import { useAndroidBack } from "../state/androidBack";
import { ArchiveView } from "./ArchiveView";
import { CategoriesView } from "./CategoriesView";
import { HabitEditor } from "./HabitEditor";
import { HabitsView } from "./HabitsView";
import { SettingsView } from "./SettingsView";
import { SharedView } from "./SharedView";
import { TaskMark } from "./TaskMark";
import { hasOpenPopup } from "./shared/popup";
import { rollSelectedOnMidnight } from "./shared/sharedGuards";
import { useTodayTick } from "./shared/todayTick";
import { pushWidgetSnapshot } from "./shared/widgetBridge";
import { SkyMoreSheet, type SkyMenuPage } from "./sky/SkyMoreSheet";
import { SkyMoveSheet } from "./sky/SkyMoveSheet";
import { SkyNotes } from "./sky/SkyNotes";
import { SkyPage } from "./sky/SkyPrimitives";
import { SkyPlanner } from "./sky/SkyPlanner";
import { SkyStyleSheet } from "./sky/SkyStyleSheet";
import { SkySubjectPage } from "./sky/SkySubjectPage";

const PREFS_KEY = "planner.prefs";

function loadShowCompleted(): boolean {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return { showCompleted: true, ...JSON.parse(raw) }.showCompleted !== false;
  } catch {
    // ignore
  }
  return true;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable;
}

function useOnTaskRoute(): boolean {
  const [hash, setHash] = useState(() => window.location.hash);
  useEffect(() => {
    const onHash = () => setHash(window.location.hash);
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return hash.startsWith("#/task/");
}

const PAGE_TITLES: Record<SkyMenuPage, string> = {
  subjects: "Subjects",
  habits: "Habits",
  archive: "Archive",
  settings: "Settings",
};

function PageBody({ page }: { page: SkyMenuPage }) {
  return (
    <div className="sky-legacy-content">
      {page === "subjects" ? (
        <CategoriesView />
      ) : page === "habits" ? (
        <HabitsView date={todayISO()} />
      ) : page === "archive" ? (
        <ArchiveView />
      ) : (
        <SettingsView />
      )}
    </div>
  );
}

export function AppShell() {
  const today = useTodayTick();
  const { ready, data, actions } = useStore();
  const sync = useSync();
  const toast = useToast();
  useThemeState();

  const self = sync.currentProfile();
  const other = otherProfile(self);
  const [profile, setProfile] = useState<SharedProfile>(() => self);
  const [noteDraft, setNoteDraft] = useState("");

  const [selected, setSelected] = useState<ISODate>(todayISO());
  const [page, setPage] = useState<SkyMenuPage | null>(null);
  const [shownPage, setShownPage] = useState<SkyMenuPage | null>(null);
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [styleOpen, setStyleOpen] = useState(false);
  const [moveTaskId, setMoveTaskId] = useState<string | null>(null);
  const [habitEditor, setHabitEditor] = useState<{ habit: Habit } | null>(null);
  const [addSignal, setAddSignal] = useState(0);
  const [calorieSignal, setCalorieSignal] = useState(0);
  const [showCompleted, setShowCompleted] = useState(loadShowCompleted);

  const pagePresence = usePresence(!!page, MOTION_MS.sheet);
  const subjectPresence = usePresence(!!subjectId, MOTION_MS.sheet);
  if (page && page !== shownPage) setShownPage(page);
  const lastSubject = useRef<string | null>(null);
  if (subjectId) lastSubject.current = subjectId;
  const shownSubject = subjectId ?? lastSubject.current;

  useEffect(() => {
    setProfile(self);
  }, [self]);

  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}");
      localStorage.setItem(PREFS_KEY, JSON.stringify({ ...raw, showCompleted }));
    } catch {
      // ignore
    }
  }, [showCompleted]);

  const widgetTasks = data.tasks;
  useEffect(() => {
    if (profile !== self || !ready) return;
    const push = () => pushWidgetSnapshot(selfWidgetSnapshot(data, today));
    const coalescer = createCoalescer(push, 120);
    coalescer.schedule();
    const onVisible = () => {
      if (document.visibilityState === "visible") push();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      coalescer.cancel();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [widgetTasks, data.categories, profile, self, today, ready]);

  const previousToday = useRef(today);
  useEffect(() => {
    const old = previousToday.current;
    if (old === today) return;
    previousToday.current = today;
    setSelected((current) => rollSelectedOnMidnight(old, today, current));
  }, [today]);

  const monthKey = selected.slice(0, 7);
  useEffect(() => {
    actions.materialize(monthGrid(`${monthKey}-01`, 1));
  }, [monthKey, actions]);

  const onTask = useOnTaskRoute();
  const nav = useNavCommand();
  const lastNav = useRef(0);

  const openPage = useCallback((next: SkyMenuPage) => {
    setNotesOpen(false);
    setSubjectId(null);
    setPage(next);
  }, []);

  const openSubject = useCallback((id: string) => {
    setNotesOpen(false);
    setPage(null);
    setMoreOpen(false);
    setSubjectId(id);
  }, []);

  useEffect(() => {
    const onSubject = (event: Event) => {
      const id = (event as CustomEvent).detail;
      if (typeof id === "string" && id) openSubject(id);
    };
    window.addEventListener("planner:open-subject", onSubject as EventListener);
    return () => window.removeEventListener("planner:open-subject", onSubject as EventListener);
  }, [openSubject]);

  useEffect(() => {
    if (!nav.seq || nav.seq === lastNav.current) return;
    lastNav.current = nav.seq;
    setSelected(nav.date || todayISO());
    setPage(null);
    setSubjectId(null);
    setNotesOpen(false);
    setMoreOpen(false);
    setStyleOpen(false);
    setMoveTaskId(null);
    if (nav.openCalories) setCalorieSignal((n) => n + 1);
    if (window.location.hash.startsWith("#/task/")) window.location.hash = "";
  }, [nav]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (hasOpenPopup()) return;
      if (e.key !== "Escape") return;
      // Android Back also dispatches Escape. Let the task close first and
      // leave the subject or notes page that opened it in place.
      if (onTask || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (notesOpen) {
        e.preventDefault();
        setNotesOpen(false);
        return;
      }
      if (subjectId) {
        e.preventDefault();
        setSubjectId(null);
        return;
      }
      if (page) {
        e.preventDefault();
        setPage(null);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notesOpen, subjectId, page, onTask]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (hasOpenPopup()) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (page || subjectId || notesOpen || moreOpen || styleOpen || moveTaskId || onTask || profile !== self || isTyping(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "n") {
        e.preventDefault();
        setAddSignal((s) => s + 1);
      } else if (e.key === "t") {
        setSelected(todayISO());
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        const delta = e.key === "ArrowLeft" ? -1 : 1;
        setSelected((d) => {
          const date = new Date(`${d}T12:00:00`);
          date.setDate(date.getDate() + delta);
          return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        });
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [page, subjectId, notesOpen, moreOpen, styleOpen, moveTaskId, onTask, profile, self]);

  useAndroidBack(
    () => ({
      overlay:
        hasOpenPopup() ||
        !!document.querySelector('[role="dialog"]') ||
        notesOpen ||
        !!subjectId ||
        !!page ||
        moreOpen ||
        styleOpen ||
        !!moveTaskId ||
        onTask,
      viewingOther: profile !== self,
    }),
    () => setProfile(self),
  );

  function moveUnfinished(to: "today" | "tomorrow") {
    if (to === "tomorrow") {
      const count = actions.moveUnfinishedToTomorrow(selected);
      if (count) toast(`${count} task${count === 1 ? "" : "s"} moved to tomorrow`, "success");
      else toast("Nothing unfinished to move", "info");
      return;
    }
    const result = actions.moveUnfinishedToToday(selected);
    if (result.moved) {
      toast(`${result.moved} task${result.moved === 1 ? "" : "s"} moved to today`, "success", {
        label: "Undo",
        run: result.undo,
      });
    } else toast("Nothing unfinished to move", "info");
  }

  if (!ready) {
    return (
      <div className="app-viewport sky-frame" style={{ alignItems: "center", justifyContent: "center" }}>
        <div className="animate-pulse">
          <TaskMark size={40} done />
        </div>
      </div>
    );
  }

  return (
    <div className="app-viewport" inert={onTask}>
      {profile === other ? (
        <SharedView self={self} draft={noteDraft} onDraft={setNoteDraft} onProfile={setProfile} />
      ) : (
        <SkyPlanner
          onSwitchProfile={() => setProfile(other)}
          selected={selected}
          today={today}
          onSelect={setSelected}
          onOpenSubject={openSubject}
          onOpenTask={(id) => {
            window.location.hash = `#/task/${encodeURIComponent(id)}`;
          }}
          onOpenMove={setMoveTaskId}
          onOpenMore={() => setMoreOpen(true)}
          onOpenStyle={() => setStyleOpen(true)}
          onOpenNotes={() => setNotesOpen(true)}
          onEditHabit={(habit) => setHabitEditor({ habit })}
          showCompleted={showCompleted}
          addSignal={addSignal}
          calorieSignal={calorieSignal}
        />
      )}

      {subjectPresence.mounted && shownSubject ? (
        <SkySubjectPage
          categoryId={shownSubject}
          selected={selected}
          closing={subjectPresence.closing}
          onBack={() => setSubjectId(null)}
          onOpenTask={(id) => {
            window.location.hash = `#/task/${encodeURIComponent(id)}`;
          }}
          onOpenMove={setMoveTaskId}
        />
      ) : null}

      <SkyNotes
        open={notesOpen}
        today={today}
        onClose={() => setNotesOpen(false)}
        onOpenTask={(id) => {
          window.location.hash = `#/task/${encodeURIComponent(id)}`;
        }}
      />

      {pagePresence.mounted && shownPage ? (
        <SkyPage title={PAGE_TITLES[shownPage]} closing={pagePresence.closing} onBack={() => setPage(null)}>
          <PageBody page={shownPage} />
        </SkyPage>
      ) : null}

      <SkyMoreSheet
        open={moreOpen}
        onClose={() => setMoreOpen(false)}
        profile={profile}
        self={self}
        onPage={openPage}
        onShared={setProfile}
        onStyles={() => setStyleOpen(true)}
        showCompleted={showCompleted}
        onShowCompleted={setShowCompleted}
        selected={selected}
        today={today}
        onMoveUnfinished={moveUnfinished}
        reorder={() => openPage("subjects")}
      />
      <SkyStyleSheet open={styleOpen} onClose={() => setStyleOpen(false)} />
      <SkyMoveSheet taskId={moveTaskId} today={today} onClose={() => setMoveTaskId(null)} />

      {habitEditor ? (
        <HabitEditor
          habit={habitEditor.habit}
          categoryId={habitEditor.habit.categoryId}
          date={selected}
          onClose={() => setHabitEditor(null)}
        />
      ) : null}
    </div>
  );
}
