import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertCircle, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { addDays, formatDayTitle, todayISO, type ISODate } from "../domain/dates";
import { prefersReducedMotion } from "../lib/motion";
import {
  emptySharedView,
  groupSharedTasks,
  isSharedCategory,
  normalizeSharedView,
  sharedGoalLabel,
  sharedNotesFor,
  tasksForSharedDate,
  type SharedProfile,
  type SharedViewData,
} from "../shared/model";
import { sharedWidgetSnapshot } from "../shared/widget";
import { useSync } from "../state/sync";
import { useToast } from "../state/toast";
import { catColor } from "../theme/store";
import { ProfileSwitcher } from "./ProfileSwitcher";
import { NoteComposer } from "./shared/NoteComposer";
import {
  createRequestSequencer,
  friendlyHubError,
  rolledDate,
  shouldClearDraft,
  validSharedFilter,
} from "./shared/sharedGuards";
import { useTodayTick } from "./shared/todayTick";
import { pushWidgetSnapshot } from "./shared/widgetBridge";
import { TaskMark } from "./TaskMark";

/** Flat, theme-coloured placeholders. No bespoke shimmer keyframes: the app's
 *  global reduced-motion rule already governs the one pulse we reuse. */
function SharedSkeleton({ pulse }: { pulse: string }) {
  const bar = `rounded-full bg-[var(--hover)] ${pulse}`.trim();
  return (
    <div aria-hidden="true" className="page-block">
      <div className="mb-4 flex gap-2 px-1">
        {[0, 1, 2].map((chip) => (
          <span key={chip} className={`h-7 w-20 shrink-0 ${bar}`} />
        ))}
      </div>
      {[0, 1].map((group) => (
        <div key={group} className="mb-6">
          <span className={`mb-2 block h-3 w-24 ${bar}`} />
          {[0, 1].map((row) => (
            <div key={row} className="flex items-center gap-2.5 border-b border-line py-3">
              <span className={`h-4 w-4 shrink-0 ${bar}`} />
              <span className={`h-3 flex-1 ${bar}`} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Read-only window onto the other person's planner. The only write it offers
 *  is a note addressed to them; tasks and goals are never editable here. */
export function SharedView({
  profile,
  onProfile,
}: {
  profile: SharedProfile;
  onProfile: (profile: SharedProfile) => void;
}) {
  const { client, configured } = useSync();
  const notify = useToast();
  const today = useTodayTick();
  const [date, setDate] = useState<ISODate>(() => todayISO());
  const [data, setData] = useState<SharedViewData>(emptySharedView);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Only a successfully loaded snapshot is safe to push to the widget. */
  const [fresh, setFresh] = useState(false);
  const sequencer = useRef(createRequestSequencer()).current;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const followToday = useRef(true);
  const pulse = prefersReducedMotion() ? "" : "animate-pulse";

  // A midnight tick rolls an untouched view forward, but never overrides a
  // date the user navigated to.
  useEffect(() => {
    setDate((current) => rolledDate(followToday.current, current, today));
  }, [today]);

  function moveDate(next: ISODate) {
    followToday.current = next === today;
    setDate(next);
  }

  /** Returns true only when a fresh snapshot was loaded, so a note can report
   *  "added but not refreshed" instead of claiming a full success. */
  const load = useCallback(async (): Promise<boolean> => {
    const request = sequencer.start();
    if (!client || !configured) {
      // A cleared/removed hub leaves no stale error behind.
      setLoading(false);
      setError(null);
      setNoteError(null);
      setFresh(false);
      return false;
    }
    setLoading(true);
    try {
      const view = normalizeSharedView(await client.sharedView(profile));
      if (request.isStale()) return false;
      setData(view);
      setFilter((current) => validSharedFilter(current, view.categories));
      setError(null);
      setFresh(true);
      return true;
    } catch (cause) {
      if (request.isStale()) return false;
      setFresh(false);
      setError(friendlyHubError(cause));
      return false;
    } finally {
      if (!request.isStale()) setLoading(false);
    }
  }, [client, configured, profile, sequencer]);

  useEffect(() => {
    void load();
    // Aborting on unmount and on a client/profile change drops in-flight work.
    return () => sequencer.abortAll();
  }, [load, sequencer]);

  const dayTasks = useMemo(() => tasksForSharedDate(data.tasks, date), [data.tasks, date]);
  const sections = useMemo(
    () => groupSharedTasks(dayTasks, data.categories),
    [dayTasks, data.categories],
  );
  const visibleSections = useMemo(
    () => (filter ? sections.filter((s) => s.category?.id === filter) : sections),
    [sections, filter],
  );
  const goals = useMemo(
    () =>
      data.goals
        .filter((goal) => {
          const categoryId = goal.categoryId ?? goal.scopeCategoryId;
          return !categoryId || isSharedCategory(data.categories.find((c) => c.id === categoryId));
        })
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id)),
    [data.goals, data.categories],
  );
  const notes = useMemo(() => sharedNotesFor(data.notes, profile), [data.notes, profile]);
  const openCount = dayTasks.filter((task) => !task.done).length;
  const doneCount = dayTasks.length - openCount;
  const isEmpty =
    !loading &&
    !error &&
    configured &&
    data.tasks.length === 0 &&
    data.goals.length === 0 &&
    data.categories.length === 0 &&
    data.notes.length === 0;

  // Keep the native widget in step with the shared snapshot and every note.
  // Never push stale or failed data over the bridge: an errored load leaves the
  // last good widget state alone.
  useEffect(() => {
    if (loading || !fresh || error || !configured || !client) return;
    pushWidgetSnapshot(sharedWidgetSnapshot(data, profile, date));
  }, [data, profile, date, loading, fresh, error, configured, client]);

  async function addNote(text: string) {
    if (!client || saving) return;
    setSaving(true);
    setNoteError(null);
    try {
      await client.addSharedNote(profile, text);
      // A draft edited while the request was in flight is the user's newer text.
      if (shouldClearDraft(draftRef.current, text)) setDraft("");
      if (await load()) {
        notify("Note added", "success");
      } else {
        const message = "Note added, but the view couldn't be refreshed. It will appear on the next refresh.";
        setNoteError(message);
        notify("Note added but couldn't refresh", "info");
      }
    } catch (cause) {
      const message = friendlyHubError(cause);
      setNoteError(message);
      notify(`Could not add note · ${message}`, "error");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-3 pt-[calc(8px+var(--safe-top))] md:px-6 lg:px-8">
        <div className="flex flex-col gap-2 lg:sticky lg:top-6">
          <header className="flex items-center justify-between gap-3 px-1 lg:contents">
            <div className="min-w-0 lg:hidden">
              <h1 className="truncate text-[20px] font-bold leading-tight tracking-tight">
                {formatDayTitle(date)}
              </h1>
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-faint">
                {date === today ? "Their day · Today" : "Their day"}
              </div>
            </div>
            <div className="relative flex shrink-0 items-center gap-2 lg:fixed lg:right-6 lg:top-5 lg:z-30">
              <ProfileSwitcher value={profile} onChange={onProfile} />
              <button
                onClick={() => void load()}
                aria-label="Refresh shared view"
                title="Refresh"
                className="day-press flex h-11 w-11 items-center justify-center text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
              >
                <RefreshCw size={18} />
              </button>
            </div>
          </header>

          {/* At lg the header cluster is fixed; keep it off the date nav. */}
          <div aria-hidden className="hidden lg:block lg:h-14" />

          <div className="flex items-center gap-1 px-1">
            <button
              onClick={() => moveDate(addDays(date, -1))}
              aria-label="Previous day"
              className="day-press flex h-11 w-11 items-center justify-center text-faint hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ChevronLeft size={18} />
            </button>
            <span className="min-w-0 flex-1 truncate text-center text-[13px] text-muted">
              {formatDayTitle(date)}
            </span>
            <button
              onClick={() => moveDate(addDays(date, 1))}
              aria-label="Next day"
              className="day-press flex h-11 w-11 items-center justify-center text-faint hover:text-ink focus-visible:ring-2 focus-visible:ring-accent"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>

      <div className="sheet mt-2 flex-1">
        <div
          aria-busy={loading}
          className="mx-auto w-full max-w-[560px] px-3 pb-[max(24px,var(--safe-bottom))] pt-3 md:px-6 lg:max-w-[1200px] lg:px-8"
        >
          {!configured && (
            <p role="status" className="page-block mb-4 text-[12px] text-muted">
              Connect a hub in Settings to see her planner and leave notes.
            </p>
          )}
          {error && (
            <div
              role="alert"
              className="page-block mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-1 pb-3"
            >
              <AlertCircle size={16} aria-hidden className="shrink-0 text-rose" />
              <span className="min-w-0 flex-1 text-[12px] leading-snug text-rose">
                Couldn't reach her planner. {error}
              </span>
              <button
                onClick={() => void load()}
                className="ui-press min-h-11 shrink-0 px-1 text-[12px] font-semibold text-accent focus-visible:ring-2 focus-visible:ring-accent"
              >
                Try again
              </button>
            </div>
          )}

          <div className="page-block mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
            <span role="status" aria-live="polite" className="text-[12px] text-muted">
              {loading
                ? "Loading her planner…"
                : error
                  ? "Unavailable"
                  : dayTasks.length === 0
                    ? "No tasks"
                    : `${openCount} open · ${doneCount} done`}
            </span>
            <span className="text-[11px] uppercase tracking-wider text-faint">Read only</span>
          </div>

          {loading ? (
            <SharedSkeleton pulse={pulse} />
          ) : error || !configured ? null : isEmpty ? (
            <div className="page-block rounded-xl border border-line px-4 py-6 text-center">
              <p className="text-[14px] font-semibold text-ink">Nothing shared yet</p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                When {profile === "her" ? "she" : "you"} share tasks, goals and notes, they'll appear here.
              </p>
            </div>
          ) : (
            <>
              {data.categories.length > 0 && (
                <div className="page-block mb-4 -mx-1 flex gap-1 overflow-x-auto px-1 pb-1 no-scrollbar sm:mx-0 sm:flex-wrap sm:gap-2 sm:overflow-visible sm:px-0 sm:pb-0">
                  <button
                    onClick={() => setFilter(null)}
                    aria-pressed={filter === null}
                    className={`ui-press min-h-11 shrink-0 whitespace-nowrap px-2 text-[12px] focus-visible:ring-2 focus-visible:ring-accent ${
                      filter === null ? "text-accent" : "text-faint"
                    }`}
                  >
                    All
                  </button>
                  {data.categories.map((category) => (
                    <button
                      key={category.id}
                      onClick={() => setFilter(filter === category.id ? null : category.id)}
                      aria-pressed={filter === category.id}
                      disabled={!isSharedCategory(category)}
                      className={`ui-press inline-flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap px-2 text-[12px] focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40 ${
                        filter === category.id ? "text-accent" : "text-muted"
                      }`}
                    >
                      <span
                        aria-hidden
                        className="h-[7px] w-[7px] shrink-0 rounded-full"
                        style={{ backgroundColor: catColor(category.color ?? "#888") }}
                      />
                      {category.name}
                    </button>
                  ))}
                </div>
              )}

              <section className="page-block mb-6">
                <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-faint">
                  Tasks
                </h2>
                {visibleSections.length === 0 ? (
                  <p className="px-1 py-4 text-[13px] text-muted">Nothing planned for this day.</p>
                ) : (
                  visibleSections.map((section) => (
                    <div key={section.category?.id ?? "inbox"} className="mb-3">
                      <div className="flex items-center gap-2 px-1 py-1.5">
                        {section.category && (
                          <span
                            aria-hidden
                            className="h-[7px] w-[7px] shrink-0 rounded-full"
                            style={{ backgroundColor: catColor(section.category.color ?? "#888") }}
                          />
                        )}
                        <span className="min-w-0 flex-1 truncate text-[13px] text-muted">
                          {section.category?.name ?? "Inbox"}
                        </span>
                        <span className="shrink-0 text-[11px] tabular-nums text-faint">
                          {section.tasks.filter((t) => !t.done).length}/{section.tasks.length}
                        </span>
                      </div>
                      {section.tasks.map((task) => (
                        <div
                          key={task.id}
                          className="flex min-h-11 items-center gap-2.5 border-b border-line px-1"
                        >
                          <span className="flex h-11 w-6 shrink-0 items-center justify-center">
                            <TaskMark done={Boolean(task.done)} size={18} />
                          </span>
                          <span
                            className={`min-w-0 flex-1 truncate text-[14.5px] leading-snug ${
                              task.done ? "text-faint line-through" : "text-ink"
                            }`}
                          >
                            {task.title}
                          </span>
                          {task.time && (
                            <span className="shrink-0 text-[12px] tabular-nums text-faint">{task.time}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  ))
                )}
              </section>

              <section className="page-block mb-6">
                <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-faint">
                  Goals
                </h2>
                {goals.length === 0 ? (
                  <p className="px-1 py-4 text-[13px] text-muted">No goals to show.</p>
                ) : (
                  goals.map((goal) => (
                    <div
                      key={goal.id}
                      className="flex min-h-11 items-center gap-2.5 border-b border-line px-1"
                    >
                      <span className="flex h-11 w-6 shrink-0 items-center justify-center">
                        <TaskMark done={Boolean(goal.achievedAt)} size={18} />
                      </span>
                      <span
                        className={`min-w-0 flex-1 truncate text-[14px] ${
                          goal.achievedAt ? "text-faint line-through" : "text-ink"
                        }`}
                      >
                        {sharedGoalLabel(goal)}
                      </span>
                    </div>
                  ))
                )}
              </section>

              <section className="page-block mb-8">
                <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-faint">
                  Notes
                </h2>
                {notes.length === 0 ? (
                  <p className="px-1 py-3 text-[13px] text-muted">No notes yet. Leave one below.</p>
                ) : (
                  notes.map((note) => (
                    <div key={note.id} className="border-b border-line px-1 py-2.5">
                      <div className="min-w-0 whitespace-pre-wrap break-words text-[14px] leading-snug text-ink">
                        {note.text}
                      </div>
                      <div className="mt-1 text-[11px] text-faint">From {note.author}</div>
                    </div>
                  ))
                )}
                {/* Only write in this read-only view: a note, through the shared composer. */}
                <NoteComposer
                  target={profile}
                  value={draft}
                  onChange={(value) => {
                    setDraft(value);
                    setNoteError(null);
                  }}
                  onSubmit={addNote}
                  saving={saving}
                  disabled={!client || !configured}
                  disabledReason={
                    !configured || !client ? "Connect a hub in Settings to leave a note." : null
                  }
                  error={noteError}
                />
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
