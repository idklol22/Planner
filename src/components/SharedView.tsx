import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fromISODate, todayISO, type ISODate } from "../domain/dates";
import type { Category, Task } from "../domain/model";
import { prefersReducedMotion } from "../lib/motion";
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
import { useCategoryColor } from "../theme/store";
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
import { SkyCalendar, useCalendarGesture } from "./sky/SkyCalendar";
import { CheckIcon, SkyLayer, SkyRound, SkySheet, SkySubjectIcon, SyncIcon, subjectIcon } from "./sky/SkyPrimitives";

/** HubClient.sharedView currently takes only a profile; the optional signal is
 *  honoured by cancel-aware clients, while the sequencer drops stale responses
 *  for everyone. Keep the call site ready for the abortable client. */
type SharedViewClient = {
  sharedView(profile: SharedProfile, signal?: AbortSignal): Promise<SharedViewData>;
};

/** Quiet placeholders in the Sky panel language. Only the very first load shows
 *  this; a refresh keeps the real tree mounted. */
function SharedSkeleton({ pulse }: { pulse: string }) {
  const bar = `sky-skel-bar ${pulse}`.trim();
  return (
    <div aria-hidden="true">
      {[0, 1].map((group) => (
        <section key={group} className="sky-panel">
          <div className="sky-panel-head">
            <span className={`${bar} w-24`} />
          </div>
          {[0, 1].map((row) => (
            <div key={row} className="sky-row">
              <span className={`${bar} w-5`} />
              <span className={`${bar} flex-1`} />
            </div>
          ))}
        </section>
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
  const [folded, setFolded] = useState(true);
  const colorOf = useCategoryColor();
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
  const closeGoalSheet = useCallback(() => setOpenGoalChip(null), []);
  // Keep the closing sheet's content while it slides down.
  const [shownGoalChipId, setShownGoalChipId] = useState<string | null>(null);
  if (openGoalChip !== null && openGoalChip !== shownGoalChipId) setShownGoalChipId(openGoalChip);
  const shownGoalChip = goalChips.find((chip) => chip.categoryId === shownGoalChipId) ?? selectedGoalChip;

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

  // The week strip reads the paired planner's tasks through the same tile helper as home.
  const calTasks = useMemo(
    () =>
      data.tasks.map((t) => ({
        ...t,
        done: Boolean(t.done),
        order: t.order ?? 0,
        createdAt: typeof t.createdAt === "string" ? t.createdAt : "",
        categoryId: t.categoryId ?? null,
      })) as unknown as Task[],
    [data.tasks],
  );
  const calCategories = useMemo(
    () => data.categories.filter(isSharedCategory).map((c) => ({ ...c, order: c.order ?? 0 })) as unknown as Category[],
    [data.categories],
  );
  const gesture = useCalendarGesture({ selected: date, folded, onSelect: moveDate, onFolded: setFolded });
  const day = fromISODate(date);
  const weekday = day.toLocaleDateString(undefined, { weekday: "long" });
  const month = day.toLocaleDateString(undefined, { month: "long" }).toUpperCase();
  const toneOf = (color?: string | null) => colorOf(color ?? "#888888");

  return (
    <div className="sky-frame sky-shared">
      <div className="sky-swipe-zone" {...gesture.handlers}>
        <header className="sky-planner-header">
          <div className="sky-date-block">
            <div className="sky-date-row">
              <span className="sky-dots sky-day-number">{day.getDate()}</span>
              <span className="sky-date-labels">
                <span className="sky-weekday">{weekday}</span>
                <span className="sky-type sky-muted">
                  {month} · {profileLabel(other)}
                </span>
              </span>
            </div>
          </div>
          <div className="sky-header-actions">
            <ProfileSwitcher value={other} onChange={onProfile} className="sky-profile-switch" />
            <SkyRound label="Refresh shared view" onClick={() => void load()}>
              <span className={busy ? "sky-spin" : undefined} style={{ display: "flex", opacity: busy || saving ? 0.5 : 1 }}>
                <SyncIcon />
              </span>
            </SkyRound>
          </div>
        </header>
        <SkyCalendar
          selected={date}
          today={today}
          tasks={calTasks}
          categories={calCategories}
          folded={folded}
          onFolded={setFolded}
          onSelect={moveDate}
          gesture={gesture}
        />
      </div>

      <div className="sky-window">
        <SkyLayer />
        <div className="sky-scroll" aria-busy={busy}>
          {!configured && (
            <p role="status" className="sky-type sky-muted sky-shared-note">
              Connect a hub in Settings to see {profileLabel(other)}'s planner and leave notes.
            </p>
          )}
          {noteError && (error || !configured) && (
            <p role="status" className="sky-type sky-shared-note">
              {noteError}
            </p>
          )}
          {error && (
            <section role="alert" className="sky-panel sky-shared-error">
              <div className="sky-panel-head">
                <span className="sky-shared-error-text">
                  Couldn't reach {profileLabel(other)}'s planner. {error}
                </span>
                <button type="button" className="sky-chip" onClick={() => void load()} disabled={busy || saving}>
                  Try again
                </button>
              </div>
            </section>
          )}

          <div className="sky-shared-status">
            <span role="status" aria-live="polite" className="sky-type sky-muted">
              {loading
                ? `Loading ${profileLabel(other)}'s planner…`
                : error
                  ? "Unavailable"
                  : dayTasks.length === 0
                    ? "No tasks"
                    : `${openCount} open · ${doneCount} done`}
              {refreshing ? " · Refreshing…" : ""}
            </span>
            <span className="sky-type sky-muted">Read only</span>
          </div>

          {loading ? (
            <SharedSkeleton pulse={pulse} />
          ) : error || !configured ? null : isEmpty ? (
            <section className="sky-panel sky-shared-empty">
              <p style={{ fontSize: 17, fontWeight: 500 }}>Nothing shared yet</p>
              <p className="sky-type sky-muted" style={{ marginTop: 4, lineHeight: 1.5 }}>
                When they share tasks, goals and notes, they'll appear here.
              </p>
              {composer}
            </section>
          ) : (
            <>
              {data.categories.length > 0 && (
                <div className="sky-chip-row">
                  <button type="button" className="sky-chip" data-on={filter === null} aria-pressed={filter === null} onClick={() => setFilter(null)}>
                    All
                  </button>
                  {data.categories.map((category) => (
                    <button
                      key={category.id}
                      type="button"
                      className="sky-chip"
                      data-on={filter === category.id}
                      aria-pressed={filter === category.id}
                      disabled={!isSharedCategory(category)}
                      onClick={() => setFilter(filter === category.id ? null : category.id)}
                    >
                      <span style={{ width: 7, height: 7, borderRadius: "50%", background: toneOf(category.color) }} />
                      {category.name}
                    </button>
                  ))}
                </div>
              )}

              {visibleSections.length === 0 ? (
                <section className="sky-panel">
                  <div className="sky-panel-head">
                    <span className="sky-type sky-muted">Nothing planned for this day.</span>
                  </div>
                </section>
              ) : (
                visibleSections.map((section, index) => {
                  const left = section.tasks.filter((t) => !t.done).length;
                  const tone = section.category ? toneOf(section.category.color) : "var(--ui-sub)";
                  return (
                    <section key={`${date}:${section.category?.id ?? "inbox"}`} className="sky-panel sky-subject-panel" aria-label={section.category?.name ?? "Inbox"}>
                      <div className="sky-panel-head">
                        <span className="sky-subject-open" style={{ cursor: "default" }}>
                          <SkySubjectIcon
                            path={subjectIcon(section.category ? { id: section.category.id, icon: typeof section.category.icon === "string" ? section.category.icon : undefined } : null, index)}
                            color={tone}
                          />
                          <span className="sky-subject-name">{section.category?.name ?? "Inbox"}</span>
                        </span>
                        <span className="sky-pips" aria-hidden="true">
                          {section.tasks.map((t) => (
                            <span key={t.id} style={{ background: t.done ? tone : "var(--ui-line)" }} />
                          ))}
                        </span>
                        <span className="sky-type sky-muted sky-left">{left ? `${left} left` : ""}</span>
                      </div>
                      {section.tasks.map((task) => (
                        <div key={task.id} className="sky-row">
                          <span className="sky-check" data-on={Boolean(task.done)} aria-hidden="true">
                            {task.done ? <CheckIcon /> : null}
                          </span>
                          <span className="sky-title sky-task-title" data-done={Boolean(task.done)}>
                            {task.title}
                          </span>
                          {task.time ? <span className="sky-type sky-muted sky-task-meta">{task.time}</span> : null}
                        </div>
                      ))}
                    </section>
                  );
                })
              )}

              <section className="sky-panel" aria-label="Goals">
                <div className="sky-panel-head">
                  <span className="sky-type" style={{ flex: 1 }}>Goals</span>
                </div>
                {goalChips.length === 0 ? (
                  <div className="sky-row">
                    <span className="sky-type sky-muted">No goals to show.</span>
                  </div>
                ) : (
                  <div className="sky-chip-wrap" data-goal-chips>
                    {goalChips.map((chip) => {
                      const chipCategory = data.categories.find((c) => c.id === chip.categoryId);
                      return (
                        <button
                          key={chip.categoryId || "goals"}
                          type="button"
                          className="sky-chip"
                          aria-haspopup="dialog"
                          aria-label={`Open goals: ${chip.name}, ${chip.done} of ${chip.total} done`}
                          onClick={() => setOpenGoalChip(chip.categoryId)}
                        >
                          {chipCategory && <span style={{ width: 7, height: 7, borderRadius: "50%", background: toneOf(chipCategory.color) }} />}
                          <span style={{ maxWidth: "9rem", overflow: "hidden", textOverflow: "ellipsis" }}>{chip.name}</span>
                          <span className="sky-type sky-muted">
                            {chip.done}/{chip.total}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="sky-panel" aria-label="Notes">
                <div className="sky-panel-head">
                  <span className="sky-type" style={{ flex: 1 }}>Notes</span>
                </div>
                {notes.length === 0 ? (
                  <div className="sky-row">
                    <span className="sky-type sky-muted">No notes yet. Leave one below.</span>
                  </div>
                ) : (
                  notes.map((note) => (
                    <div key={note.id} className="sky-note-line">
                      <div className="sky-note-text">{note.text}</div>
                      <div className="sky-type sky-muted">From {noteAuthorLabel(note.author)}</div>
                    </div>
                  ))
                )}
                {composer}
              </section>
            </>
          )}
        </div>
      </div>

      {/* Read-only goal sheet: a subject's shared goals behind its chip. */}
      <SkySheet open={!!selectedGoalChip} onClose={closeGoalSheet} label={shownGoalChip ? `Goals: ${shownGoalChip.name}` : "Goals"} title={shownGoalChip?.name ?? ""}>
        {shownGoalChip && (
          <div data-goal-sheet>
            <div className="sky-type sky-muted" style={{ padding: "0 4px 8px" }}>
              {shownGoalChip.done}/{shownGoalChip.total} done
            </div>
            {shownGoalChip.goals.map((goal) => (
              <div key={goal.id} className="sky-row" style={{ padding: "0 4px" }}>
                <span className="sky-check" data-on={Boolean(goal.achievedAt)} aria-hidden="true">
                  {goal.achievedAt ? <CheckIcon /> : null}
                </span>
                <span className="sky-title" data-done={Boolean(goal.achievedAt)} style={{ minHeight: 0, padding: "12px 0" }}>
                  {sharedGoalLabel(goal)}
                </span>
              </div>
            ))}
          </div>
        )}
      </SkySheet>
    </div>
  );
}
