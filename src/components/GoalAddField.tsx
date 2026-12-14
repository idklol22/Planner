import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { ISODate } from "../domain/dates";
import { keyboardDismissed, keyboardInset, useKeyboardInset } from "../lib/keyboard";
import {
  emptyDraft,
  isComposingKey,
  reduceDraft,
  type DraftEvent,
  type DraftState,
} from "./inlineSave";

export type GoalAddKind = "goal" | "task";

/**
 * The persistent one-tap add field (GG-01, review 1-2). Unlike InlineAdd it
 * never opens or closes itself: one tap focuses it, typing + Enter (or the
 * Add button) saves and clears it while the keyboard stays up.
 *
 * It reuses the InlineAdd draft lifecycle (`reduceDraft`) instead of mimicking
 * it: the keyboard-inset scroll keeps the row visible after successive
 * Enters, and blur / unmount / collapse / navigation / backgrounding all save
 * an unsent draft exactly once. The task date is frozen when typing starts
 * (see `frozenDateRef`), so text typed on one day and entered after a day
 * switch still lands on the day it was typed for.
 *
 * `onAdd` receives the frozen date: with the kind toggle, a task must use the
 * day the typing started on, not whatever day is on screen at submit time.
 *
 * Every control carries `data-inline-add-keep-tap` (and the row/input carry
 * the field markers) so DayView's outside-tap guard never treats a tap on
 * Add or on the goal/task toggle as an outside tap that swallows the click
 * while a task InlineAdd happens to be open.
 */
export function GoalAddField({
  placeholder,
  ariaLabel,
  showKindToggle = false,
  initialKind = "goal",
  date,
  onAdd,
}: {
  placeholder: string;
  ariaLabel: string;
  showKindToggle?: boolean;
  initialKind?: GoalAddKind;
  /** Day task adds belong to. Frozen per draft (see above); defaults to today
   *  in the caller, but kept live here only as the freeze source. */
  date?: ISODate;
  onAdd: (text: string, kind: GoalAddKind, frozenDate: ISODate) => void;
}) {
  const keyboard = useKeyboardInset();
  const [draft, setDraft] = useState<DraftState>(emptyDraft);
  const draftRef = useRef(draft);
  const [kind, setKind] = useState<GoalAddKind>(initialKind);
  const kindRef = useRef(kind);
  kindRef.current = kind;
  const inputRef = useRef<HTMLInputElement>(null);

  const dateRef = useRef(date);
  dateRef.current = date;
  /** The day the current draft was started on. Reset to the on-screen day
   *  whenever a draft settles, so the next draft freezes afresh. */
  const frozenDateRef = useRef<ISODate | undefined>(date);

  const onAddRef = useRef(onAdd);
  onAddRef.current = onAdd;

  const freezeDate = useCallback(() => {
    if (!frozenDateRef.current) frozenDateRef.current = dateRef.current;
  }, []);

  const dispatch = useCallback((event: DraftEvent) => {
    const result = reduceDraft(draftRef.current, event);
    draftRef.current = result.state;
    setDraft(result.state);
    if (result.save) {
      onAddRef.current(result.save, kindRef.current, (frozenDateRef.current ?? dateRef.current) as ISODate);
    }
    if (result.save || result.close) {
      // A settled draft ends the frozen day: the next draft freezes anew.
      // For `enter` reduceDraft already cleared the value; commit/cancel keep
      // the typed value settled in state, so clear the visible field here —
      // its text has been saved (or, on cancel, deliberately dropped).
      if (event.type === "commit" || event.type === "cancel") {
        const cleared: DraftState = { value: "", settled: false };
        draftRef.current = cleared;
        setDraft(cleared);
      }
      frozenDateRef.current = dateRef.current;
    }
    return result;
  }, []);
  const dispatchRef = useRef(dispatch);
  dispatchRef.current = dispatch;

  const scrollToField = useCallback(() => {
    inputRef.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, []);

  // The keyboard may appear after focus: keep the row in view above it.
  // This is what makes successive Enters work — each submit re-scrolls.
  // Only the focused field may scroll: with one add field per heading, every
  // mounted field sees the same keyboard inset, and the last one would
  // otherwise yank the sheet to the bottom while the user types at the top.
  useEffect(() => {
    if (keyboard > 0 && document.activeElement === inputRef.current) {
      inputRef.current?.scrollIntoView({ block: "center", inline: "nearest" });
    }
  }, [keyboard]);

  // A day change commits the draft to the day it was typed for, then the
  // frozen date follows the day now on screen (InlineAdd's day-change rule).
  const lastDate = useRef(date);
  useEffect(() => {
    const previous = lastDate.current;
    lastDate.current = date;
    if (previous === date) return;
    const current = draftRef.current;
    if (current.value.trim() && !current.settled) {
      dispatchRef.current({ type: "commit", reason: "day-change" });
    } else {
      frozenDateRef.current = date;
    }
  }, [date]);

  // Backgrounding saves the draft, like InlineAdd.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        dispatchRef.current({ type: "commit", reason: "background" });
      }
    };
    const onPageHide = () => dispatchRef.current({ type: "commit", reason: "background" });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);

  // An unmounting field (group collapsed, task opened, navigation) still
  // saves its draft once, with the frozen date. StrictMode's simulated
  // unmount is harmless: an empty/settled draft saves nothing.
  useEffect(
    () => () => {
      const current = draftRef.current;
      if (current.settled || !current.value.trim()) return;
      const result = reduceDraft(current, { type: "commit", reason: "unmount" });
      draftRef.current = result.state;
      if (result.save) {
        onAddRef.current(result.save, kindRef.current, (frozenDateRef.current ?? dateRef.current) as ISODate);
      }
    },
    [],
  );

  // iOS can dismiss the keyboard without firing a blur.
  const lastInset = useRef(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const measure = () => {
      const heightInset = keyboardInset(window.innerHeight, viewport.height);
      const was = lastInset.current;
      lastInset.current = heightInset;
      if (
        keyboardDismissed(
          window.innerHeight,
          viewport.height,
          viewport.offsetTop,
          was > 0,
          document.activeElement === inputRef.current,
        )
      ) {
        dispatchRef.current({ type: "commit", reason: "keyboard-hide" });
      }
    };
    measure();
    viewport.addEventListener("resize", measure);
    viewport.addEventListener("scroll", measure);
    return () => {
      viewport.removeEventListener("resize", measure);
      viewport.removeEventListener("scroll", measure);
    };
  }, []);

  function submit() {
    freezeDate();
    dispatch({ type: "enter" });
    // Enter/Add must leave the keyboard up for the next one: stay focused,
    // then scroll back into view above the keyboard (never preventScroll alone).
    inputRef.current?.focus({ preventScroll: true });
    scrollToField();
  }

  const keepFocus = (event: { preventDefault(): void }) => event.preventDefault();

  function onKeyDown(e: ReactKeyboardEvent<HTMLInputElement>) {
    // An IME owns Enter (confirm candidate) and Escape (cancel composition):
    // submitting or cancelling under it would save half a word or drop it.
    if (isComposingKey(e)) {
      e.stopPropagation();
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      submit();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      dispatch({ type: "cancel" });
      // Blur after cancelling: the sheet's Escape handler defers to a focused
      // input, so a field that kept focus would swallow every later Escape —
      // including Android Back, which reaches the sheet as Escape — forever.
      e.currentTarget.blur();
    }
  }

  return (
    <div className="flex min-h-11 items-center gap-1.5" data-goal-add-field data-inline-add-field>
      {showKindToggle && (
        <span className="flex shrink-0" role="group" aria-label="Add as goal or task">
          {(["goal", "task"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={kind === option}
              aria-label={`Add as ${option}`}
              data-inline-add-keep-tap
              onPointerDown={keepFocus}
              onMouseDown={keepFocus}
              onClick={() => {
                setKind(option);
                kindRef.current = option;
                inputRef.current?.focus({ preventScroll: true });
                scrollToField();
              }}
              className={`day-press flex min-h-11 min-w-11 items-center justify-center px-3 text-[12px] capitalize ${
                kind === option ? "font-semibold text-ink" : "text-faint hover:text-ink"
              }`}
            >
              {option}
            </button>
          ))}
        </span>
      )}
      <input
        ref={inputRef}
        value={draft.value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        enterKeyHint="send"
        data-inline-add-keep-tap
        data-inline-add-field
        onChange={(e) => {
          if (!draftRef.current.value.trim() && e.target.value.trim()) freezeDate();
          dispatch({ type: "change", value: e.target.value });
        }}
        onFocus={(e) => {
          freezeDate();
          e.currentTarget.scrollIntoView({ block: "center", inline: "nearest" });
        }}
        onBlur={(e) => {
          // Focus moving between this field's own controls (kind toggle, Add)
          // must not settle the draft: the kind is chosen before submitting.
          // iOS reports no relatedTarget, so an ordinary blur still commits.
          const next = e.relatedTarget;
          if (next instanceof Node && e.currentTarget.closest("[data-goal-add-field]")?.contains(next)) {
            return;
          }
          dispatch({ type: "commit", reason: "blur" });
        }}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-faint"
      />
      <button
        type="button"
        aria-label={showKindToggle ? `Add ${kind}` : "Add goal"}
        data-inline-add-keep-tap
        onPointerDown={keepFocus}
        onMouseDown={keepFocus}
        onClick={submit}
        className="day-press flex min-h-11 min-w-11 shrink-0 items-center justify-center px-3 text-[13px] text-muted hover:text-ink"
      >
        Add
      </button>
    </div>
  );
}
