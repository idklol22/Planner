import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isComposingKey } from "./inlineSave";
import { createPortal } from "react-dom";
import type { ISODate } from "../domain/dates";
import type { Habit } from "../domain/model";
import { activeCategories } from "../domain/tasks";
import { useEditorViewport } from "../lib/keyboard";
import { usePresenceEntered, useSheetDrag } from "../lib/motion";
import { useStore } from "../state/store";
import { Collapse } from "./Collapse";
import { useDialogFocus } from "./shared/dialogFocus";

// Monday first, values are JS weekdays (0 = Sunday).
const DAYS: [string, number][] = [
  ["M", 1],
  ["T", 2],
  ["W", 3],
  ["T", 4],
  ["F", 5],
  ["S", 6],
  ["S", 0],
];
const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const LABEL = "mb-1 block text-[11px] font-semibold uppercase tracking-wider text-faint";
const FIELD = "habit-field h-11 w-full text-[16px] text-ink outline-none";

/** Bottom sheet on phone, plain sheet on desktop. Creates or edits a habit. */
export function HabitEditor({
  habit,
  categoryId,
  date,
  closing = false,
  onClose,
}: {
  habit?: Habit;
  categoryId?: string | null;
  date: ISODate;
  /** Set by the owner while the sheet is animating down (usePresence). */
  closing?: boolean;
  onClose: () => void;
}) {
  const { data, actions } = useStore();
  const viewport = useEditorViewport();
  const [title, setTitle] = useState(habit?.title ?? "");
  const [cat, setCat] = useState<string>(habit?.categoryId ?? categoryId ?? "");
  const [start, setStart] = useState(habit?.startDate ?? date);
  const [forever, setForever] = useState(habit ? habit.endDate === null : true);
  const [end, setEnd] = useState(habit?.endDate ?? date);
  const [days, setDays] = useState<number[]>(habit?.weekdays ?? []);
  const categories = activeCategories(data.categories);
  // The owner keeps us mounted for the slide-down; a second tap during that
  // window must not save or archive the habit twice.
  const closed = useRef(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLButtonElement>(null);
  // Transition-based enter (MO-01): `is-pre` parks the sheet/backdrop for the
  // first painted frames, then both transition in over the sheet token.
  const entered = usePresenceEntered(true);
  const drag = useSheetDrag(dialogRef, { onClose, disabled: closing, backdropRef });
  // Keep Tab inside the sheet and put focus back on its trigger as it closes.
  // The layout effect below opens the iOS keyboard in the original tap.
  useDialogFocus(!closing, dialogRef, titleRef);

  // The owner mounts us synchronously from the "+" tap; focus in a layout
  // effect so the iOS keyboard opens in that same gesture.
  useLayoutEffect(() => {
    if (!habit) titleRef.current?.focus({ preventScroll: true });
  }, [habit]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const valid = title.trim().length > 0 && (forever || end >= start);

  function save() {
    if (closed.current || !valid) return;
    closed.current = true;
    const input = {
      title: title.trim(),
      categoryId: cat || null,
      startDate: start,
      endDate: forever ? null : end,
      weekdays: days,
    };
    if (habit) actions.updateHabit(habit.id, input);
    else actions.addHabit(input);
    onClose();
  }

  // A fixed child of the blurred sheet would be anchored to the sheet on iOS.
  return createPortal(
    <div
      style={{ top: viewport.top, bottom: viewport.overlap }}
      className={`fixed inset-0 z-[70] flex items-end justify-center md:items-center ${
        closing ? "pointer-events-none" : ""
      }`}
    >
      <button
        ref={backdropRef}
        aria-label="Close"
        onPointerDown={(e) => e.preventDefault()}
        onClick={onClose}
        className={`panel-backdrop absolute inset-0 cursor-default bg-scrim ${closing ? "is-closing" : entered ? "" : "is-pre"}`}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={habit ? "Edit habit" : "New habit"}
        tabIndex={-1}
        className={`panel-sheet habit-sheet relative flex w-full max-w-[460px] flex-col overflow-hidden bg-canvas ${closing ? "is-closing" : entered ? "" : "is-pre"}`}
      >
        {/* Draggable grabber: stays pinned to the sheet's top edge while the form
            scrolls, so a scrolled sheet can still be dragged down to dismiss. */}
        <div aria-hidden className="sheet-drag-handle" {...drag}>
          <span className="sheet-drag-pill" />
        </div>
        <h2 className="shrink-0 px-5 pb-4 pt-[calc(12px+var(--safe-top))] text-[15px] font-semibold tracking-tight">
          {habit ? "Edit habit" : "New habit"}
        </h2>
        <div className="min-h-0 flex-auto overflow-y-auto overscroll-contain px-5 pb-2">
          <label className={LABEL} htmlFor="habit-title">Habit</label>
          <input
            id="habit-title"
            ref={titleRef}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            enterKeyHint="done"
            onKeyDown={(e) => !isComposingKey(e) && e.key === "Enter" && save()}
            placeholder="e.g. Stretch for 10 minutes"
            className={`${FIELD} mb-4`}
          />

          <label className={LABEL} htmlFor="habit-subject">Subject</label>
          <select id="habit-subject" value={cat} onChange={(e) => setCat(e.target.value)} className={`${FIELD} mb-4`}>
            <option value="">Inbox</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <label className={LABEL}>Repeats</label>
          <div className="mb-2 flex justify-between gap-1.5">
            {DAYS.map(([label, value], i) => {
              const on = days.includes(value);
              return (
                <button
                  key={i}
                  type="button"
                  aria-pressed={on}
                  aria-label={DAY_NAMES[i]}
                  onClick={() => setDays((d) => (on ? d.filter((x) => x !== value) : [...d, value]))}
                  className={`ui-press habit-day flex h-11 flex-1 items-center justify-center text-[13px] font-semibold ${
                    on ? "is-on text-accent" : "text-muted"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <p className="mb-4 text-[11.5px] text-faint">
            {days.length === 0 || days.length === 7 ? "Every day" : "Only on the days selected"}
          </p>

          <div className="mb-2 grid grid-cols-2 gap-3 max-[374px]:grid-cols-1">
            <div>
              <label className={LABEL} htmlFor="habit-start">Starts</label>
              <input id="habit-start" type="date" value={start} onChange={(e) => e.target.value && setStart(e.target.value)} className={FIELD} />
            </div>
            <div>
              <label className={LABEL}>Ends</label>
              <div className="flex h-11 items-center gap-3" role="group" aria-label="Ends">
                {([true, false] as const).map((f) => (
                  <button
                    key={String(f)}
                    type="button"
                    aria-pressed={forever === f}
                    onClick={() => setForever(f)}
                    className={`ui-press min-h-11 text-[12px] font-semibold ${
                      forever === f ? "text-accent underline underline-offset-4" : "text-muted"
                    }`}
                  >
                    {f ? "Never" : "On date"}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <Collapse open={!forever}>
            <input
              type="date"
              aria-label="End date"
              value={end}
              min={start}
              onChange={(e) => e.target.value && setEnd(e.target.value)}
              className={`${FIELD} mb-4`}
            />
          </Collapse>
        </div>
        <div className="shrink-0 border-t border-line px-4 pt-1 pb-[max(6px,var(--safe-bottom))]">
          {!forever && end < start && <p role="alert" className="text-[13px] text-rose">End date must be on or after the start date.</p>}
          <div className="flex items-center gap-2">
            {habit && (
              <button
                onClick={() => {
                  if (closed.current) return;
                  closed.current = true;
                  actions.archiveHabit(habit.id, true);
                  onClose();
                }}
                aria-label="Archive habit"
                className="ui-press min-h-11 text-[13px] text-rose"
              >
                Archive
              </button>
            )}
            <span className="flex-1" />
            <button onClick={onClose} className="ui-press min-h-11 px-2 text-[13px] text-muted">
              Cancel
            </button>
            <button
              onClick={save}
              disabled={!valid}
              className="ui-press min-h-11 px-2 text-[13px] font-semibold text-accent disabled:opacity-40"
            >
              {habit ? "Save" : "Add habit"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
