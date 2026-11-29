import { SHARED_PROFILES, type SharedProfile } from "../shared/model";

const LETTERS: Record<SharedProfile, string> = { me: "M", her: "H" };
const LABELS: Record<SharedProfile, string> = { me: "me", her: "her" };

/** Two small circles in the app header. Selecting "her" swaps the day view for
 *  a read-only snapshot of the other person's planner; "me" returns to normal. */
export function ProfileSwitcher({
  value,
  onChange,
  className = "",
}: {
  value: SharedProfile;
  onChange: (profile: SharedProfile) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label="Profile" className={`flex shrink-0 items-center gap-1 ${className}`}>
      {SHARED_PROFILES.map((profile) => {
        const active = profile === value;
        return (
          <button
            key={profile}
            type="button"
            onClick={() => onChange(profile)}
            aria-label={`View ${LABELS[profile]} profile`}
            aria-pressed={active}
            title={`View ${LABELS[profile]} profile`}
            className={`ui-press flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:underline ${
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
