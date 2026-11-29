import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { addDays, formatDayTitle, todayISO, type ISODate } from "../domain/dates";
import { PlannerWidget } from "../plugins/planner-widget";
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
import { TaskMark } from "./TaskMark";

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
  const [date, setDate] = useState<ISODate>(() => todayISO());
  const [data, setData] = useState<SharedViewData>(emptySharedView);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (!client) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      setData(normalizeSharedView(await client.sharedView(profile)));
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoading(false);
    }
  }, [client, profile]);

  useEffect(() => {
    void load();
  }, [load]);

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

  // Keep the native widget in step with the shared snapshot and every note
  // added to it. Web builds resolve to the no-op plugin.
  useEffect(() => {
    if (loading) return;
    const snapshot = sharedWidgetSnapshot(data, profile, date);
    void PlannerWidget.update({ snapshot: JSON.stringify(snapshot) }).catch(() => {
      /* no widget host outside the native apps */
    });
  }, [data, profile, date, loading]);

  async function addNote(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || !client || saving) return;
    setSaving(true);
    try {
      await client.addSharedNote(profile, text);
      setDraft("");
      await load();
      notify("Note added", "success");
    } catch (cause) {
      notify(`Could not add note · ${cause instanceof Error ? cause.message : String(cause)}`, "error");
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
                {date === todayISO() ? "Their day · Today" : "Their day"}
              </div>
            </div>
            <div className="relative flex shrink-0 items-center gap-2 lg:fixed lg:right-6 lg:top-5 lg:z-30">
              <ProfileSwitcher value={profile} onChange={onProfile} />
              <button
                onClick={() => void load()}
                aria-label="Refresh shared view"
                title="Refresh"
                className="day-press flex h-11 w-11 items-center justify-center text-muted hover:text-ink"
              >
                <RefreshCw size={18} />
              </button>
            </div>
          </header>

          <div className="flex items-center gap-1 px-1">
            <button
              onClick={() => setDate((d) => addDays(d, -1))}
              aria-label="Previous day"
              className="day-press flex h-11 w-11 items-center justify-center text-faint hover:text-ink"
            >
              <ChevronLeft size={18} />
            </button>
            <span className="min-w-0 flex-1 text-center text-[13px] text-muted">{formatDayTitle(date)}</span>
            <button
              onClick={() => setDate((d) => addDays(d, 1))}
              aria-label="Next day"
              className="day-press flex h-11 w-11 items-center justify-center text-faint hover:text-ink"
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </div>

      <div className="sheet mt-2 flex-1">
        <div className="mx-auto w-full max-w-[560px] px-3 pb-[max(24px,var(--safe-bottom))] pt-3 md:px-6 lg:max-w-[1200px] lg:px-8">
          {!configured && (
            <p className="page-block mb-4 text-[12px] text-muted">
              Connect a hub in Settings to see her planner.
            </p>
          )}
          {error && (
            <p role="alert" className="page-block mb-4 text-[12px] text-rose">
              {error}
            </p>
          )}

          <div className="page-block mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
            <span className="text-[12px] text-muted">
              {dayTasks.length === 0 ? "No tasks" : `${openCount} open · ${doneCount} done`}
            </span>
            <span className="text-[11px] uppercase tracking-wider text-faint">Read only</span>
          </div>

          {data.categories.length > 0 && (
            <div className="page-block mb-4 flex flex-wrap gap-2 px-1">
              <button
                onClick={() => setFilter(null)}
                aria-pressed={filter === null}
                className={`ui-press min-h-11 px-2 text-[12px] underline-offset-4 focus-visible:outline-none focus-visible:underline ${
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
                  className={`ui-press inline-flex min-h-11 items-center gap-1.5 px-2 text-[12px] underline-offset-4 focus-visible:outline-none focus-visible:underline disabled:opacity-40 ${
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

          {loading ? (
            <p className="page-block py-6 text-[13px] text-muted">Loading her planner…</p>
          ) : (
            <>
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
                        <span className="shrink-0 text-[11px] text-faint">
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
                          {task.time && <span className="shrink-0 text-[12px] text-faint">{task.time}</span>}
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
                      <div className="whitespace-pre-wrap break-words text-[14px] leading-snug text-ink">
                        {note.text}
                      </div>
                      <div className="mt-1 text-[11px] text-faint">From {note.author}</div>
                    </div>
                  ))
                )}
                <form onSubmit={addNote} className="mt-3 flex items-end gap-2 px-1">
                  <input
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder={`Leave a note for ${profile === "her" ? "her" : "me"}…`}
                    aria-label="Add a shared note"
                    className="h-11 min-w-0 flex-1 border-b border-line bg-transparent text-[16px] text-ink outline-none placeholder:text-faint"
                  />
                  <button
                    type="submit"
                    disabled={!draft.trim() || saving || !client}
                    className="ui-press min-h-11 shrink-0 px-1 text-[13px] font-semibold text-accent disabled:opacity-40"
                  >
                    {saving ? "Adding…" : "Add"}
                  </button>
                </form>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
