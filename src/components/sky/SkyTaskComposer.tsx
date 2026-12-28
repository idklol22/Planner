import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isComposingKey } from "../inlineSave";

export function SkyTaskComposer({
  className,
  placeholder = "New task",
  onAdd,
  onDismiss,
}: {
  className: string;
  placeholder?: string;
  onAdd: (text: string) => void;
  /** Home's inline composer saves on blur and closes. Subject entry uses explicit submission. */
  onDismiss?: () => void;
}) {
  const [text, setText] = useState("");
  const draft = useRef("");
  const add = useRef(onAdd);
  useLayoutEffect(() => { add.current = onAdd; }, [onAdd]);
  const commit = useCallback(() => {
    const value = draft.current.trim();
    draft.current = "";
    if (value) add.current(value);
  }, []);
  const saveOnLeave = Boolean(onDismiss);
  useEffect(() => () => {
    if (saveOnLeave) commit();
  }, [commit, saveOnLeave]);

  const clear = () => {
    draft.current = "";
    setText("");
  };
  const focusWhenOpened = useCallback((input: HTMLInputElement | null) => {
    if (saveOnLeave) input?.focus({ preventScroll: true });
  }, [saveOnLeave]);

  return (
    <form
      className={className}
      data-sky-task-composer=""
      onSubmit={(event) => {
        event.preventDefault();
        commit();
        clear();
      }}
      onBlur={(event) => {
        if (!onDismiss || event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        commit();
        onDismiss();
      }}
      onKeyDown={(event) => {
        if (isComposingKey(event) || event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        clear();
        onDismiss?.();
      }}
    >
      <input
        ref={focusWhenOpened}
        className="sky-field"
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint="done"
        value={text}
        onChange={(event) => {
          draft.current = event.target.value;
          setText(event.target.value);
        }}
      />
      {onDismiss && (
        <button type="button" className="sky-task-composer-action" onMouseDown={(event) => event.preventDefault()}
          onClick={() => { clear(); onDismiss(); }}>
          Cancel
        </button>
      )}
      <button type="submit" className="sky-task-composer-action" data-primary="" aria-label="Add task"
        disabled={!text.trim()} onMouseDown={(event) => event.preventDefault()}>
        Add
      </button>
    </form>
  );
}
