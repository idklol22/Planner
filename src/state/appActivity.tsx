import { useEffect, useRef, useSyncExternalStore } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useSync } from "./sync";
import { useToast } from "./toast";
import { profileLabel } from "../shared/model";

const CHANGED = "planner:activity-preference";
function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}

function useActivityPreference() {
  const { config, currentProfile, client } = useSync();
  const owner = currentProfile();
  const key = `planner.activity.v1.${owner}.${config.url}`;
  const enabled = useSyncExternalStore(subscribe, () => {
    try { return localStorage.getItem(key) === "yes"; } catch { return false; }
  });
  return { enabled, key, client, owner };
}

export function ActivitySetting() {
  const { enabled, key, client, owner } = useActivityPreference();
  const notify = useToast();
  return (
    <label className="mt-4 flex min-h-12 items-center gap-4">
      <span className="min-w-0 flex-1 text-sm font-semibold">
        Record app opens
        <span className="mt-1 block text-xs font-normal leading-relaxed text-muted">
          Save {profileLabel(owner)}’s profile, platform and time to the planner database when this device
          opens the app or returns after 30 seconds away. Visible to database administrators.
          Turning this off stops future records.
        </span>
      </span>
      <input aria-label="Record app opens" className="h-6 w-6 shrink-0" type="checkbox"
        checked={enabled} disabled={!client && !enabled}
        onChange={event => {
          try {
            if (event.target.checked) localStorage.setItem(key, "yes");
            else localStorage.removeItem(key);
            window.dispatchEvent(new Event(CHANGED));
          } catch { notify("Couldn’t save activity preference", "error"); }
        }} />
    </label>
  );
}

// Use one source of foreground changes per platform. Polling and widget refreshes
// must never count as launches. A failed write cannot block app startup.
export function ActivityRunner() {
  const { enabled, client, key, owner } = useActivityPreference();
  const seen = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || !client) {
      seen.current = null;
      return;
    }
    let live = true;
    let away: number | undefined;
    const record = async () => {
      try {
        const device = await client.me();
        if (!live || device.profile !== owner || device.role !== "user") return;
        await client.recordAppOpen(crypto.randomUUID(), Capacitor.getPlatform());
      } catch { /* Offline launches are skipped instead of giving them a later timestamp. */ }
    };
    const change = (active: boolean) => {
      if (!live) return;
      if (!active) {
        away ??= Date.now();
        return;
      }
      if (seen.current !== key || (away !== undefined && Date.now() - away >= 30_000)) {
        seen.current = key;
        void record();
      }
      away = undefined;
    };
    const visible = () => change(document.visibilityState === "visible");
    const native = Capacitor.isNativePlatform();
    const listener = native ? App.addListener("appStateChange", state => change(state.isActive)) : null;
    if (!native) document.addEventListener("visibilitychange", visible);
    // Defer until after a React development mount/unmount probe.
    if (native) void App.getState().then(state => change(state.isActive)).catch(visible);
    else queueMicrotask(visible);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", visible);
      void listener?.then(handle => handle.remove()).catch(() => {});
    };
  }, [enabled, key, client, owner]);
  return null;
}
