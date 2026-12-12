import { useRef, useState } from "react";

export type GoalAddKind = "goal" | "task";

/**
 * The persistent one-tap add field (GG-01). Unlike InlineAdd it never opens
 * or closes: it is always on screen, one tap focuses it, typing + Enter (or
 * the Add button) saves and clears it while the keyboard stays open for the
 * next item. Blurring keeps any unsent draft visible instead of dropping it.
 * With `showKindToggle` (inside a goal group) a Goal/Task switch decides
 * what Enter adds; pressing it must not blur the field, so its mousedown is
 * held (the same trick DayView uses for its "+" buttons on iOS).
 */
export function GoalAddField({
  placeholder,
  ariaLabel,
  showKindToggle = false,
  initialKind = "goal",
  onAdd,
}: {
  placeholder: string;
  ariaLabel: string;
  showKindToggle?: boolean;
  initialKind?: GoalAddKind;
  onAdd: (text: string, kind: GoalAddKind) => void;
}) {
  const [text, setText] = useState("");
  const [kind, setKind] = useState<GoalAddKind>(initialKind);
  const inputRef = useRef<HTMLInputElement>(null);
  const textRef = useRef(text);
  textRef.current = text;
  const kindRef = useRef(kind);
  kindRef.current = kind;

  function submit() {
    const clean = textRef.current.trim();
    if (!clean) return;
    onAdd(clean, kindRef.current);
    setText("");
    textRef.current = "";
    // Enter must leave the keyboard up for the next one: stay focused.
    inputRef.current?.focus({ preventScroll: true });
  }

  const keepFocus = (event: { preventDefault(): void }) => event.preventDefault();

  return (
    <div className="flex min-h-11 items-center gap-1.5" data-goal-add-field>
      {showKindToggle && (
        <span className="flex shrink-0" role="group" aria-label="Add as goal or task">
          {(["goal", "task"] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={kind === option}
              aria-label={`Add as ${option}`}
              onMouseDown={keepFocus}
              onClick={() => {
                setKind(option);
                kindRef.current = option;
                inputRef.current?.focus({ preventScroll: true });
              }}
              className={`day-press flex min-h-11 items-center px-2 text-[12px] capitalize ${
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
        value={text}
        placeholder={placeholder}
        aria-label={ariaLabel}
        enterKeyHint="send"
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-faint"
      />
      <button
        type="button"
        aria-label={showKindToggle ? `Add ${kind}` : "Add goal"}
        onMouseDown={keepFocus}
        onClick={submit}
        className="day-press flex min-h-11 shrink-0 items-center px-2 text-[13px] text-muted hover:text-ink"
      >
        Add
      </button>
    </div>
  );
}
