import { useEffect, useRef } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { useSync } from "./sync";

// Older iOS WebViews support random values but have no randomUUID method.
function eventId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
}

// Use one source of foreground changes per platform. Polling and widget refreshes
// must never count as launches. A failed write cannot block app startup.
export function ActivityRunner() {
  const { client } = useSync();
  const seen = useRef<typeof client>(null);
  useEffect(() => {
    if (!client) {
      seen.current = null;
      return;
    }
    let live = true;
    let away: number | undefined;
    const record = async () => {
      try {
        // Only the hub resolves the owner, even while the local profile is loading.
        await client.recordAppOpen(eventId(), Capacitor.getPlatform());
      } catch { /* Offline launches are skipped instead of giving them a later timestamp. */ }
    };
    const change = (active: boolean) => {
      if (!live) return;
      if (!active) {
        away ??= Date.now();
        return;
      }
      if (seen.current !== client || (away !== undefined && Date.now() - away >= 30_000)) {
        seen.current = client;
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
  }, [client]);
  return null;
}
