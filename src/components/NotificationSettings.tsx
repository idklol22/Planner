import { useState } from "react";
import { Bell } from "lucide-react";
import { activeCategories } from "../domain/tasks";
import { sendTestNotification } from "../notify/controller";
import { getNotifier } from "../notify/notifier";
import { ALLOWED_INTERVAL_HOURS } from "../notify/settings";
import { useNotifySettings } from "../notify/useNotifySettings";
import { otherProfile, profileLabel } from "../shared/model";
import { useStore } from "../state/store";
import { useSync } from "../state/sync";
import { Collapse } from "./Collapse";
import { Button, Panel } from "./ui";

function Switch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <span className="text-sm text-ink">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-7 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${checked ? "bg-accent" : "bg-ink/10"}`}
      >
        <span
          className={`ui-switch-knob inline-block h-[22px] w-[22px] rounded-full bg-surface-3 shadow-sm ${checked ? "translate-x-4" : "translate-x-0"}`}
        />
      </button>
    </div>
  );
}

const fieldClass =
  "inset-field min-h-11 bg-transparent px-3 py-2 text-[16px] text-ink focus:outline-none";

/** Settings card: pending-task reminders and notices about the other person. */
export function NotificationSettings() {
  const { data } = useStore();
  const sync = useSync();
  const [settings, update] = useNotifySettings();
  const [hint, setHint] = useState<string | null>(null);
  const self = sync.currentProfile();
  const otherLabel = profileLabel(otherProfile(self));
  const lists = activeCategories(data.categories);
  const picked = settings.categoryIds === "all" ? null : new Set(settings.categoryIds);

  /** Turning a switch on asks the OS for permission the first time. A refusal
   *  keeps the switch on (the setting is honest) and says what to do. */
  async function turnOn(patch: { reminders?: boolean; partner?: boolean }) {
    update(patch);
    const granted = await getNotifier().requestPermission();
    setHint(granted ? null : "Notifications are blocked for this app. Allow them in the system settings.");
  }

  function toggleList(id: string, on: boolean) {
    const current = new Set(settings.categoryIds === "all" ? lists.map((c) => c.id) : settings.categoryIds);
    if (on) current.add(id);
    else current.delete(id);
    update({ categoryIds: lists.every((c) => current.has(c.id)) ? "all" : [...current] });
  }

  return (
    <Panel className="page-block pg-card" >
      <div className="mb-4 flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent">
          <Bell size={18} />
        </div>
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-ink">Notifications</h3>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            A reminder of what is still pending, and a notice when {otherLabel} completes tasks.
          </p>
        </div>
      </div>

      <Switch
        label="Pending-task reminders"
        checked={settings.reminders}
        onChange={(next) => (next ? void turnOn({ reminders: true }) : update({ reminders: false }))}
      />
      <Collapse open={settings.reminders}>
        <div className="mb-2 space-y-3 pl-1">
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm text-ink">
            Every
            <select
              aria-label="Reminder interval in hours"
              value={settings.intervalHours}
              onChange={(e) => update({ intervalHours: Number(e.target.value) })}
              className={fieldClass}
            >
              {ALLOWED_INTERVAL_HOURS.map((h) => (
                <option key={h} value={h}>
                  {h} hours
                </option>
              ))}
            </select>
          </label>
          <div className="flex min-h-11 items-center justify-between gap-3 text-sm text-ink">
            <span>Quiet hours</span>
            <span className="flex items-center gap-2">
              <input
                type="time"
                aria-label="Quiet hours start"
                value={settings.quietStart}
                onChange={(e) => e.target.value && update({ quietStart: e.target.value })}
                className={fieldClass}
              />
              <span className="text-faint">to</span>
              <input
                type="time"
                aria-label="Quiet hours end"
                value={settings.quietEnd}
                onChange={(e) => e.target.value && update({ quietEnd: e.target.value })}
                className={fieldClass}
              />
            </span>
          </div>
          <fieldset>
            <legend className="mb-1 text-[11px] font-medium text-muted">Lists in reminders</legend>
            <label className="flex min-h-11 items-center gap-3 text-sm text-ink">
              <input
                type="checkbox"
                className="h-5 w-5 accent-[var(--accent)]"
                checked={settings.categoryIds === "all"}
                onChange={(e) => update({ categoryIds: e.target.checked ? "all" : [] })}
              />
              All lists
            </label>
            {lists.map((c) => (
              <label key={c.id} className="flex min-h-11 items-center gap-3 pl-6 text-sm text-ink">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[var(--accent)]"
                  checked={picked === null || picked.has(c.id)}
                  onChange={(e) => toggleList(c.id, e.target.checked)}
                />
                {c.name}
              </label>
            ))}
          </fieldset>
        </div>
      </Collapse>

      <Switch
        label={`Notify me when ${otherLabel} completes tasks`}
        checked={settings.partner}
        onChange={(next) => (next ? void turnOn({ partner: true }) : update({ partner: false }))}
      />
      <p className="mt-1 text-[11px] leading-relaxed text-faint">
        At most one notice every 2 hours; later completions are combined. Covers all of {otherLabel}&apos;s shared lists.
      </p>

      <div className="mt-3">
        <Button
          className="min-h-11"
          onClick={() =>
            void sendTestNotification(getNotifier(), self).then((ok) =>
              setHint(ok ? "Test notification sent." : "Notifications are blocked for this app. Allow them in the system settings."),
            )
          }
        >
          Send test notification
        </Button>
        {hint && (
          <p role="status" className="mt-2 text-xs text-muted">
            {hint}
          </p>
        )}
      </div>
    </Panel>
  );
}
