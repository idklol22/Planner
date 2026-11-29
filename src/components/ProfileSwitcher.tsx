import { useRef, type KeyboardEvent } from "react";
import { SHARED_PROFILES, type SharedProfile } from "../shared/model";
import { isPlainProfileKey } from "./shared/profileKeys";

const LETTERS: Record<SharedProfile, string> = { me: "M", her: "H" };
const LABELS: Record<SharedProfile, string> = { me: "me", her: "her" };

/** Two small circles in the app header. Selecting "her" swaps the day view for
 *  a read-only snapshot of the other person's planner; "me" returns to normal.
 *  The pair is one tab stop: arrows move between the circles and select them. */
export function ProfileSwitcher({
  value,
  onChange,
  className = "",
}: {
  value: SharedProfile;
  onChange: (profile: SharedProfile) => void;
  className?: string;
}) {
  const circles = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // Alt/Meta/Ctrl/Shift + arrow is a browser/OS shortcut, not a profile move.
    if (!isPlainProfileKey(event)) return;
    const index = SHARED_PROFILES.indexOf(value);
    let next: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = (index + 1) % SHARED_PROFILES.length;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        next = (index - 1 + SHARED_PROFILES.length) % SHARED_PROFILES.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = SHARED_PROFILES.length - 1;
        break;
      default:
        return;
    }
    // Selecting with an arrow must not also move the day underneath the header.
    event.preventDefault();
    event.stopPropagation();
    const profile = SHARED_PROFILES[next];
    onChange(profile);
    circles.current[next]?.focus();
  }

  return (
    <div
      role="group"
      aria-label="Profile"
      data-profile-switcher
      onKeyDown={onKeyDown}
      className={`flex shrink-0 items-center gap-1 ${className}`}
    >
      {SHARED_PROFILES.map((profile, index) => {
        const active = profile === value;
        return (
          <button
            key={profile}
            ref={(node) => {
              circles.current[index] = node;
            }}
            type="button"
            onClick={() => onChange(profile)}
            tabIndex={active ? 0 : -1}
            data-profile-circle
            aria-label={`View ${LABELS[profile]} profile`}
            aria-pressed={active}
            title={`View ${LABELS[profile]} profile`}
            className={`ui-press flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors duration-[var(--motion-fast)] focus-visible:ring-2 focus-visible:ring-accent ${
              active ? "border-accent text-accent" : "border-line text-faint hover:text-muted"
            }`}
          >
            {LETTERS[profile]}
          </button>
        );
      })}
    </div>
  );
}
