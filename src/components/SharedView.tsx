import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AlertCircle, Check, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { addDays, formatDayTitle, todayISO, type ISODate } from "../domain/dates";
import { MOTION_MS, prefersReducedMotion, usePresence, usePresenceEntered, useSheetDrag } from "../lib/motion";
import {
  emptySharedView,
  groupSharedTasks,
  isSharedCategory,
  normalizeSharedView,
  noteAuthorLabel,
  otherProfile,
  profileLabel,
  sharedGoalChips,
  sharedGoalLabel,
  sharedNotesFor,
  tasksForSharedDate,
  type SharedProfile,
  type SharedViewData,
} from "../shared/model";
import { publishPartnerView } from "../notify/bus";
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
import { useDialogFocus } from "./shared/dialogFocus";
import { sheetTapIgnored } from "./sheetTap";

/** HubClient.sharedView currently takes only a profile; the optional signal is
 *  honoured by cancel-aware clients, while the sequencer drops stale responses
 *  for everyone. Keep the call site ready for the abortable client. */
type SharedViewClient = {
  sharedView(profile: SharedProfile, signal?: AbortSignal): Promise<SharedViewData>;
};

/** Flat, theme-coloured placeholders. No bespoke shimmer keyframes: the app's
 *  global reduced-motion rule already governs the one pulse we reuse. Only the
 *  very first load shows this — a refresh keeps the real tree mounted. */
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
            <div key={row} className="flex items-center gap-2.5 border-b border-line-2 py-3">
              <span className={`h-4 w-4 shrink-0 ${bar}`} />
              <span className={`h-3 flex-1 ${bar}`} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Read-only window onto the paired profile's planner. The only write it offers
 *  is a note addressed to them; tasks and goals are never editable here. */
export function SharedView({
  self,
  draft,
  onDraft,
  onProfile,
}: {
  /** Device owner, from useSync().currentProfile(). */
  self: SharedProfile;
  /** Draft lives in the shell so switching views never clears a half-written note. */
  draft: string;
  onDraft: (value: string) => void;
  onProfile: (profile: SharedProfile) => void;
}) {
  const { client, configured } = useSync();
  const notify = useToast();
  const today = useTodayTick();
  const other = otherProfile(self);
  const [date, setDate] = useState<ISODate>(() => todayISO());
  const [data, setData] = useState<SharedViewData>(emptySharedView);
  /** `loading` is only for the first snapshot; `refreshing` never unmounts the tree. */
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const loadedOnce = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  /** Subject whose goal chip sheet is open (GR-01); "" is the loose bucket. */
  const [openGoalChip, setOpenGoalChip] = useState<string | null>(null);
  const goalSheetRef = useRef<HTMLDivElement>(null);
  // The chip is not focused on a touch tap (iOS), so the opener is recorded
  // explicitly for focus return; the fresh-open stamp guards a double tap.
  const goalSheetReturnRef = useRef<HTMLElement | null>(null);
  const goalSheetOpenedAt = useRef(0);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Only a successfully loaded snapshot is safe to push to the widget. */
  const [fresh, setFresh] = useState(false);
  const sequencer = useRef(createRequestSequencer()).current;
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const followToday = useRef(true);
  const busy = loading || refreshing;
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

  /** `ok` means a fresh snapshot landed. `stale` means a newer load (or a
   *  teardown) took over, so a note must not claim the refresh failed. */
  const load = useCallback(async (): Promise<{ ok: boolean; stale: boolean }> => {
    const request = sequencer.start();
    const superseded = () => request.outcome() !== "current";
    if (superseded()) return { ok: false, stale: true };
    if (!client || !configured) {
      // Removing the hub forgets the first-load flag: reconfiguring starts
      // from the skeleton again instead of showing an old snapshot.
      loadedOnce.current = false;
      setData(emptySharedView);
      setFilter(null);
      setOpenGoalChip(null);
      setLoading(false);
      setRefreshing(false);
      setError(null);
      setNoteError(null);
      setFresh(false);
      return { ok: false, stale: false };
    }
    if (loadedOnce.current) setRefreshing(true);
    else setLoading(true);
    try {
      const view = normalizeSharedView(await (client as SharedViewClient).sharedView(other, request.signal));
      if (superseded()) return { ok: false, stale: true };
      setData(view);
      publishPartnerView(view);
      setFilter((current) => validSharedFilter(current, view.categories));
      setError(null);
      setFresh(true);
      loadedOnce.current = true;
      return { ok: true, stale: false };
    } catch (cause) {
      if (superseded()) return { ok: false, stale: true };
      setFresh(false);
      setError(friendlyHubError(cause));
      return { ok: false, stale: false };
    } finally {
      if (!superseded()) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [client, configured, other, sequencer]);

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
  // GR-01: the shared goals also collapse to one chip per subject; the chip
  // sheet below is read-only, exactly like the list it replaces.
  const goalChips = useMemo(() => sharedGoalChips(goals, data.categories), [goals, data.categories]);
  const selectedGoalChip = goalChips.find((chip) => chip.categoryId === openGoalChip) ?? null;
  // Exit presence (MO-01): this sheet previously unmounted with no exit at
  // all. The snapshot keeps the closing sheet's content while it slides down.
  const goalSheetPresence = usePresence(!!openGoalChip, MOTION_MS.sheet);
  const goalSheetEntered = usePresenceEntered(goalSheetPresence.mounted);
  const goalBackdropRef = useRef<HTMLButtonElement>(null);
  const closeGoalSheet = useCallback(() => setOpenGoalChip(null), []);
  const goalSheetDrag = useSheetDrag(goalSheetRef, {
    onClose: closeGoalSheet,
    disabled: goalSheetPresence.closing,
    backdropRef: goalBackdropRef,
  });
  const [shownGoalChipId, setShownGoalChipId] = useState<string | null>(null);
  if (openGoalChip !== null && openGoalChip !== shownGoalChipId) setShownGoalChipId(openGoalChip);
  const shownGoalChip = goalChips.find((chip) => chip.categoryId === shownGoalChipId) ?? selectedGoalChip;
  // Keyed on the live target, not the exit snapshot: selectedGoalChip is
  // null as soon as closing starts, so the trap releases (and focus returns
  // to the chip) instead of staying armed on the shown content after unmount.
  useDialogFocus(!!selectedGoalChip, goalSheetRef, goalSheetRef, goalSheetReturnRef);

  useEffect(() => {
    if (!selectedGoalChip) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenGoalChip(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedGoalChip]);

  // A task page opened while the goal sheet is up paints under the portalled
  // sheet (the sheet lives above #root): close the sheet on task navigation.
  useEffect(() => {
    const onHash = () => {
      if (window.location.hash.startsWith("#/task/")) setOpenGoalChip(null);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const notes = useMemo(() => sharedNotesFor(data.notes, other), [data.notes, other]);
  const openCount = dayTasks.filter((task) => !task.done).length;
  const doneCount = dayTasks.length - openCount;
  const isEmpty =
    !busy &&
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
    if (busy || !fresh || error || !configured || !client) return;
    pushWidgetSnapshot(sharedWidgetSnapshot(data, other, date));
  }, [data, other, date, busy, fresh, error, configured, client]);

  async function addNote(text: string) {
    if (!client || saving) return;
    setSaving(true);
    setNoteError(null);
    try {
      await client.addSharedNote(other, text);
      // A draft edited while the request was in flight is the user's newer text.
      if (shouldClearDraft(draftRef.current, text)) onDraft("");
      const result = await load();
      if (result.ok) {
        notify("Note added", "success");
      } else if (!result.stale) {
        // A superseded request is not a failure: a newer load owns the view.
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

  // The note is the only write this read-only view offers, so it stays reachable
  // even when the paired planner has nothing to show yet.
  const composer = (
    <NoteComposer
      target={other}
      self={self}
      value={draft}
      onChange={(value) => {
        onDraft(value);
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
  );

  return (
    <div className="flex flex-1 flex-col">
      <div className="px-3 pt-[calc(8px+var(--safe-top))] md:px-6 lg:px-8">
        <div className="flex flex-col gap-2 lg:sticky lg:top-6">
          <header className="flex items-center justify-between gap-3 px-1 lg:contents">
            <div className="min-w-0 lg:hidden">
              <h1 className="truncate text-[20px] font-bold leading-tight tracking-tight">
                {formatDayTitle(date)}
              </h1>
              <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                {date === today ? `${profileLabel(other)}'s day · Today` : `${profileLabel(other)}'s day`}
              </div>
            </div>
            <div className="relative flex shrink-0 items-center gap-2 lg:fixed lg:right-6 lg:top-5 lg:z-30">
              <ProfileSwitcher value={other} onChange={onProfile} />
              <button
                onClick={() => void load()}
                disabled={busy || saving}
                aria-label="Refresh shared view"
                title="Refresh"
                className="day-press flex h-11 w-11 items-center justify-center text-muted hover:text-ink focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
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
          aria-busy={busy}
          className="mx-auto w-full max-w-[560px] px-3 pb-[max(24px,var(--safe-bottom))] pt-3 md:px-6 lg:max-w-[1200px] lg:px-8"
        >
          {!configured && (
            <p role="status" className="page-block mb-4 text-[12px] text-muted">
              Connect a hub in Settings to see {profileLabel(other)}'s planner and leave notes.
            </p>
          )}
          {/* The composer is hidden by an error or a missing hub, so its inline
              note error needs a home outside that branch too. */}
          {noteError && (error || !configured) && (
            <p role="status" className="page-block mb-4 px-1 text-[12px] leading-snug text-rose">
              {noteError}
            </p>
          )}
          {error && (
            <div
              role="alert"
              className="page-block mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-2 px-1 pb-3"
            >
              <AlertCircle size={16} aria-hidden className="shrink-0 text-rose" />
              <span className="min-w-0 flex-1 text-[12px] leading-snug text-rose">
                Couldn't reach {profileLabel(other)}'s planner. {error}
              </span>
              <button
                onClick={() => void load()}
                disabled={busy || saving}
                className="ui-press min-h-11 shrink-0 px-1 text-[12px] font-semibold text-accent focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40"
              >
                Try again
              </button>
            </div>
          )}

          <div className="page-block mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
            <span role="status" aria-live="polite" className="text-[12px] text-muted">
              {loading
                ? `Loading ${profileLabel(other)}'s planner…`
                : error
                  ? "Unavailable"
                  : dayTasks.length === 0
                    ? "No tasks"
                    : `${openCount} open · ${doneCount} done`}
            </span>
            {/* A refresh only adds this quiet inline hint: the existing tasks,
                notes and composer stay mounted, so focus and caret survive. */}
            {refreshing && (
              <span className={`inline-flex items-center gap-1 text-[11px] text-muted ${pulse}`}>
                <RefreshCw size={11} aria-hidden /> Refreshing…
              </span>
            )}
            <span className="text-[11px] uppercase tracking-wider text-muted">Read only</span>
          </div>

          {loading ? (
            <SharedSkeleton pulse={pulse} />
          ) : error || !configured ? null : isEmpty ? (
            <div className="page-block sheet-card px-4 py-5 text-center">
              <p className="text-[14px] font-semibold text-ink">Nothing shared yet</p>
              <p className="mt-1 text-[12px] leading-relaxed text-muted">
                When they share tasks, goals and notes, they'll appear here.
              </p>
              {composer}
            </div>
          ) : (
            <>
              {data.categories.length > 0 && (
                <div className="page-block mb-4 -mx-1 flex gap-1 overflow-x-auto px-1 pb-1 no-scrollbar sm:mx-0 sm:flex-wrap sm:gap-2 sm:overflow-visible sm:px-0 sm:pb-0">
                  <button
                    onClick={() => setFilter(null)}
                    aria-pressed={filter === null}
                    className={`ui-press min-h-11 shrink-0 whitespace-nowrap px-2 text-[12px] focus-visible:ring-2 focus-visible:ring-accent ${
                      filter === null ? "text-accent" : "text-muted"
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

              {/* Keyed by the day and the filter: a date step or a tab switch
                  fades the list in on the fast token instead of swapping it
                  abruptly (MO-01). */}
              <section key={`${date}:${filter ?? "all"}`} className="animate-fade mb-6">
                <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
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
                        <span className="shrink-0 text-[11px] tabular-nums text-muted">
                          {section.tasks.filter((t) => !t.done).length}/{section.tasks.length}
                        </span>
                      </div>
                      {section.tasks.map((task) => (
                        <div
                          key={task.id}
                          className="flex min-h-11 items-center gap-2.5 border-b border-line-2 px-1"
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
                            <span className="shrink-0 text-[12px] tabular-nums text-muted">{task.time}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  ))
                )}
              </section>

              <section className="page-block mb-6">
                <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Goals
                </h2>
                {goalChips.length === 0 ? (
                  <p className="px-1 py-4 text-[13px] text-muted">No goals to show.</p>
                ) : (
                  <div className="flex flex-wrap items-center gap-1 px-1" data-goal-chips>
                    {goalChips.map((chip) => {
                      const chipCategory = data.categories.find((c) => c.id === chip.categoryId);
                      return (
                        <button
                          key={chip.categoryId || "goals"}
                          type="button"
                          aria-haspopup="dialog"
                          aria-label={`Open goals: ${chip.name}, ${chip.done} of ${chip.total} done`}
                          onClick={(e) => {
                            goalSheetReturnRef.current = e.currentTarget;
                            goalSheetOpenedAt.current = Date.now();
                            setOpenGoalChip(chip.categoryId);
                          }}
                          className="day-press animate-fade flex min-h-11 min-w-11 shrink-0 items-center justify-center px-1 focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <span className="goal-chip-pill flex items-center gap-1.5 px-2.5 text-[12px]">
                            {chipCategory && (
                              <span
                                aria-hidden
                                className="h-[7px] w-[7px] shrink-0 rounded-full"
                                style={{ backgroundColor: catColor(chipCategory.color ?? "#888") }}
                              />
                            )}
                            <span className="max-w-[9rem] truncate font-medium text-ink">{chip.name}</span>
                            {chip.total > 0 && chip.done === chip.total && (
                              <Check size={13} strokeWidth={2.5} aria-hidden className="shrink-0 text-accent" />
                            )}
                            <span className="shrink-0 tabular-nums text-faint">
                              {chip.done}/{chip.total}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="page-block mb-8">
                <h2 className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  Notes
                </h2>
                {notes.length === 0 ? (
                  <p className="px-1 py-3 text-[13px] text-muted">No notes yet. Leave one below.</p>
                ) : (
                  notes.map((note) => (
                    <div key={note.id} className="border-b border-line-2 px-1 py-2.5">
                      <div className="min-w-0 whitespace-pre-wrap break-words text-[14px] leading-snug text-ink">
                        {note.text}
                      </div>
                      <div className="mt-1 text-[11px] text-muted">From {noteAuthorLabel(note.author)}</div>
                    </div>
                  ))
                )}
                {/* Only write in this read-only view: a note, through the shared composer. */}
                {composer}
              </section>
            </>
          )}
        </div>
      </div>

      {/* Read-only goal sheet (GR-01): a subject's shared goals behind its chip. */}
      {goalSheetPresence.mounted &&
        shownGoalChip &&
        createPortal(
          <div
            className={`fixed inset-0 z-[70] flex items-end justify-center md:items-center ${
              goalSheetPresence.closing ? "pointer-events-none" : ""
            }`}
          >
            <button
              ref={goalBackdropRef}
              aria-label="Close goals"
              data-inline-add-keep-tap
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                // A double-tap on the chip: the second tap lands here while
                // the sheet is still animating in. Close stays immediate.
                if (sheetTapIgnored(goalSheetOpenedAt.current, Date.now())) return;
                setOpenGoalChip(null);
              }}
              className={`panel-backdrop absolute inset-0 cursor-default bg-scrim ${goalSheetPresence.closing ? "is-closing" : goalSheetEntered ? "" : "is-pre"}`}
            />
            <div
              ref={goalSheetRef}
              role="dialog"
              aria-modal="true"
              aria-label={`Goals: ${shownGoalChip.name}`}
              tabIndex={-1}
              data-goal-sheet
              onPointerDownCapture={(e) => {
                if (!sheetTapIgnored(goalSheetOpenedAt.current, Date.now())) return;
                e.preventDefault();
                e.stopPropagation();
              }}
              onClickCapture={(e) => {
                if (!sheetTapIgnored(goalSheetOpenedAt.current, Date.now())) return;
                e.preventDefault();
                e.stopPropagation();
              }}
              className={`panel-sheet goal-sheet relative flex max-h-[92dvh] w-full max-w-[460px] flex-col overflow-hidden bg-canvas ${goalSheetPresence.closing ? "is-closing" : goalSheetEntered ? "" : "is-pre"}`}
            >
              {/* The grabber and header stay pinned; only the goal list scrolls,
                  so a scrolled sheet can still be dragged down to dismiss. */}
              <div aria-hidden className="sheet-drag-handle" {...goalSheetDrag}>
                <span className="sheet-drag-pill" />
              </div>
              <div className="mb-2 flex shrink-0 items-center gap-2 px-5 pb-1 pt-[calc(14px+var(--safe-top))] md:pt-5">
                <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight">
                  {shownGoalChip.name}
                </h2>
                <span className="shrink-0 text-[12px] tabular-nums text-faint">
                  {shownGoalChip.done}/{shownGoalChip.total}
                </span>
                <button
                  type="button"
                  aria-label="Close goals"
                  onClick={() => setOpenGoalChip(null)}
                  className="day-press flex min-h-11 shrink-0 items-center px-2 text-[13px] text-muted hover:text-ink"
                >
                  Close
                </button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[calc(20px+var(--safe-bottom))] md:pb-5">
                {shownGoalChip.goals.map((goal) => (
                  <div
                    key={goal.id}
                    className="flex min-h-11 items-center gap-2.5 border-b border-line-2 px-1"
                  >
                    <span className="flex h-11 w-6 shrink-0 items-center justify-center">
                      <TaskMark done={Boolean(goal.achievedAt)} size={18} />
                    </span>
                    <span
                      className={`min-w-0 flex-1 break-words text-[14px] ${
                        goal.achievedAt ? "text-faint line-through" : "text-ink"
                      }`}
                    >
                      {sharedGoalLabel(goal)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
