import { useId } from "react";
import type { SharedProfile } from "../../shared/model";

/** Plain-language name of the view the copy is talking about. Nothing is
 *  hardcoded to "her": the device owner is the person reading this switch, so
 *  their own profile is "my view" and the paired one is "their view". */
export function privacyViewLabel(target: SharedProfile, self: SharedProfile): string {
  return target === self ? "my view" : "their view";
}

/** The category privacy switch.
 *
 *  Shared is the safe default: a category without a `shared` flag is shared
 *  (see `isSharedCategory` in src/shared/model.ts). There is deliberately no
 *  confirmation dialog — the change is instant and reversible — so the switch
 *  carries a clear label and a plain-language sentence about what the target
 *  profile can see instead. */
export function PrivacyToggle({
  name,
  shared,
  onChange,
  target,
  self,
}: {
  name: string;
  shared: boolean;
  onChange: (shared: boolean) => void;
  /** Profile whose view is described in the hint. */
  target: SharedProfile;
  /** Device owner, so the hint can say "my" / "their" instead of a fixed name. */
  self: SharedProfile;
}) {
  const hintId = useId();
  const state = shared ? "Shared" : "Private";
  const view = privacyViewLabel(target, self);

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="min-w-0 flex-1 basis-44">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-faint">Sharing</div>
        <p id={hintId} className="mt-0.5 text-[12px] leading-snug text-ink">
          {shared
            ? `${name} and its tasks and goals are visible in ${view}.`
            : `${name} and its tasks and goals are hidden from ${view}.`}
        </p>
        <p className="mt-0.5 text-[11px] leading-snug text-faint">No confirmation needed — switch back any time.</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span aria-hidden className={`text-[12px] font-medium ${shared ? "text-accent" : "text-muted"}`}>
          {state}
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={shared}
          aria-label={`Share ${name}`}
          aria-describedby={hintId}
          onClick={() => onChange(!shared)}
          className="relative inline-flex min-h-11 min-w-[52px] shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          {/* The track and knob use theme colours; only the knob moves, with the
              app's existing short spring motion (ui-switch-knob). */}
          <span
            aria-hidden
            className={`absolute inset-x-0 inset-y-2.5 rounded-full transition-colors ${shared ? "bg-accent" : "bg-ink/15"}`}
          />
          <span
            aria-hidden
            className={`ui-switch-knob relative h-[22px] w-[22px] rounded-full bg-surface-3 shadow-sm ${
              shared ? "translate-x-[11px]" : "-translate-x-[11px]"
            }`}
          />
        </button>
      </div>
    </div>
  );
}
