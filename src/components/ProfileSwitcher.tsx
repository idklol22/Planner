import { type KeyboardEvent } from "react";
import { SHARED_PROFILES, type SharedProfile } from "../shared/model";
import { isPlainProfileKey } from "./shared/profileKeys";

/** Names follow the device, not the fixed "me"/"her" literals: whichever
 *  profile owns this device is "self", the paired one is "other". */
export function profileLabel(profile: SharedProfile, self: SharedProfile): string {
  return profile === self ? "self" : "other";
}

function profileLetter(profile: SharedProfile, self: SharedProfile): string {
  return profile === self ? "S" : "O";
}

/** Two small circles in the app header. Selecting "other" swaps the day view for
 *  a read-only snapshot of the paired planner; "self" returns to normal.
 *  The pair is one tab stop: arrows move between the circles and select them.
 *  Focus after a swap is restored by AppShell's post-commit effect, never here:
 *  focusing the outgoing circle would put focus on a node about to unmount. */
export function ProfileSwitcher({
  value,
  self,
  onChange,
  className = "",
}: {
  value: SharedProfile;
  /** Device owner; decides which circle reads "self" and which reads "other". */
  self: SharedProfile;
  onChange: (profile: SharedProfile) => void;
  className?: string;
}) {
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
    onChange(SHARED_PROFILES[next]);
  }

  return (
    <div
      role="group"
      aria-label="Profile"
      data-profile-switcher
      onKeyDown={onKeyDown}
      className={`flex shrink-0 items-center ${className}`}
    >
      {SHARED_PROFILES.map((profile) => {
        const active = profile === value;
        const label = profileLabel(profile, self);
        return (
          <button
            key={profile}
            type="button"
            onClick={() => onChange(profile)}
            tabIndex={active ? 0 : -1}
            data-profile-circle
            aria-label={`View ${label} profile`}
            aria-pressed={active}
            title={`View ${label} profile`}
            className="ui-press group flex h-11 min-h-11 w-11 min-w-11 items-center justify-center rounded-full transition-colors duration-[var(--motion-fast)] focus-visible:ring-2 focus-visible:ring-accent"
          >
            {/* The tap target stays 44px; the visible mark is a small, quiet dot. */}
            <span
              className={`profile-dot flex h-[30px] w-[30px] items-center justify-center rounded-full text-[11px] font-semibold ${
                active ? "is-active" : "text-faint group-hover:text-muted"
              }`}
            >
              {profileLetter(profile, self)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
