import { useId, type FormEvent } from "react";
import type { SharedProfile } from "../../shared/model";

/** The hub caps a note at 20,000 characters (docs/SHARING.md). Keep the client
 *  in step so a draft never fails on submit for a reason the user could see. */
export const SHARED_NOTE_MAX = 20_000;

export function sharedNoteLength(text: string): number {
  return text.length;
}

/** One gate for the composer's disabled, loading and over-limit states. */
export function canSubmitSharedNote(
  text: string,
  { saving, disabled = false, limit = SHARED_NOTE_MAX }: { saving: boolean; disabled?: boolean; limit?: number },
): boolean {
  const length = sharedNoteLength(text.trim());
  return length > 0 && length <= limit && !saving && !disabled;
}

/** The only write the read-only shared view offers: a note for the other
 *  person. Pure and controlled — the caller owns the draft and the request —
 *  so it can be dropped into any profile view without owning sync state. */
export function NoteComposer({
  target,
  value,
  onChange,
  onSubmit,
  saving = false,
  disabled = false,
  disabledReason = null,
  error = null,
  limit = SHARED_NOTE_MAX,
}: {
  target: SharedProfile;
  value: string;
  onChange: (value: string) => void;
  onSubmit: (text: string) => void | Promise<void>;
  saving?: boolean;
  disabled?: boolean;
  /** Why the input is unavailable (e.g. no hub configured). */
  disabledReason?: string | null;
  error?: string | null;
  limit?: number;
}) {
  const inputId = useId();
  const countId = useId();
  const errorId = useId();
  const reasonId = useId();
  const describedBy = [countId, disabledReason && reasonId, error && errorId]
    .filter(Boolean)
    .join(" ");
  const count = sharedNoteLength(value);
  const over = count > limit;
  const ready = canSubmitSharedNote(value, { saving, disabled, limit });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!ready) return;
    void onSubmit(value.trim());
  }

  return (
    <form onSubmit={submit} className="mt-3 px-1">
      <label htmlFor={inputId} className="mb-1 block text-[11px] font-semibold uppercase tracking-wider text-faint">
        Note for {target === "her" ? "her" : "me"}
      </label>
      <input
        id={inputId}
        value={value}
        maxLength={limit}
        onChange={(event) => onChange(event.target.value)}
        placeholder={`Leave a note for ${target === "her" ? "her" : "me"}…`}
        aria-label="Add a shared note"
        disabled={disabled || saving}
        aria-describedby={describedBy}
        aria-invalid={over || Boolean(error)}
        className="h-11 min-w-0 w-full border-b border-line bg-transparent text-[16px] text-ink outline-none placeholder:text-faint"
      />
      <div className="mt-1 flex items-center justify-between gap-2">
        {/* No aria-live here: a counter would announce on every keystroke. */}
        <span
          id={countId}
          className={`text-[11px] tabular-nums ${over ? "text-rose" : "text-faint"}`}
        >
          {count}/{limit}
        </span>
        <button
          type="submit"
          disabled={!ready}
          className="ui-press min-h-11 shrink-0 px-1 text-[13px] font-semibold text-accent disabled:opacity-40"
        >
          {saving ? "Adding…" : "Add"}
        </button>
      </div>
      {disabledReason && (
        <p id={reasonId} className="mt-1 text-[11px] leading-snug text-muted">
          {disabledReason}
        </p>
      )}
      {error && (
        <p id={errorId} role="alert" className="mt-1 text-[11.5px] leading-snug text-rose">
          {error}
        </p>
      )}
    </form>
  );
}
