import { startTransition, useOptimistic, useState } from "react";
import { success } from "../lib/haptics";

/** Planner's completion mark: a plain circle. Open = faint outline, done = muted
 *  disk with a small tick cut out of it. The calendar uses the same mark, so
 *  "a filled circle" always means "done". The category colour is deliberately
 *  ignored: only a tiny dot beside the category name carries colour. */
export interface TaskMarkProps {
  /** Accepted for compatibility with existing callers; no longer used. */
  color?: string;
  done?: boolean;
  size?: number;
  className?: string;
  onAnimationEnd?: () => void;
  /** Dashed outline: a habit suggestion that is not a task yet. */
  ghost?: boolean;
}

const RING = { cx: 12, cy: 12, r: 11.25 };
const TICK = "M7.5 12.2 L10.5 15.2 L16.5 9.2";

export function TaskMark({ done = false, size = 18, className, onAnimationEnd, ghost = false }: TaskMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={`task-mark day-mark ${done ? "on" : ""} ${ghost ? "ghost" : ""} ${className ?? ""}`}
      aria-hidden="true"
      focusable="false"
      onAnimationEnd={onAnimationEnd}
    >
      {!ghost && <circle className="task-mark-disk day-disk" {...RING} fill="var(--color-muted)" />}
      <circle
        className="task-mark-ring"
        {...RING}
        fill="none"
        stroke="var(--color-faint)"
        strokeWidth={1.5}
        strokeDasharray={ghost ? "3 3" : undefined}
      />
      {/* pathLength normalises the dash to one unit, so the tick always draws
          itself from the same corner no matter how long the path is. */}
      <path
        className="task-mark-tick day-tick"
        d={TICK}
        stroke="var(--color-canvas)"
        strokeWidth={2}
        pathLength={1}
      />
    </svg>
  );
}

/** The task checkbox: a TaskMark inside a comfortable touch target. */
export function TaskCheck({
  checked,
  color,
  onToggle,
  size = 18,
  label,
}: {
  checked: boolean;
  color: string;
  onToggle: () => void;
  size?: number;
  label?: string;
}) {
  // A one-shot pop on the tick that just completed; never on first render.
  const [pop, setPop] = useState(false);
  // The mark answers the tap in the same frame; the store update (which re-renders the whole day) runs as a
  // transition behind it, so the tick animation never waits for the list to render. The store's own data is
  // updated synchronously, so a second tap before that render still builds on the first.
  const [shown, setShown] = useOptimistic(checked);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={shown}
      aria-label={label ?? "Toggle done"}
      className="mark-btn day-press"
      data-no-drag
      onClick={(event) => {
        event.stopPropagation();
        if (!checked) {
          success();
          setPop(true);
        }
        startTransition(() => {
          setShown(!checked);
          onToggle();
        });
      }}
    >
      <TaskMark
        color={color}
        done={shown}
        size={size}
        className={pop ? "day-mark-pop" : ""}
        onAnimationEnd={() => setPop(false)}
      />
    </button>
  );
}
