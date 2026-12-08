/** Mounted once: keeps my reminders scheduled and turns partner refreshes into
 *  notices. No polling of its own; partner data arrives through bus.ts from
 *  the existing 60 s shared-view feed. */

import { useEffect, useRef } from "react";
import { useTodayTick } from "../components/shared/todayTick";
import { useStore } from "../state/store";
import { useSync } from "../state/sync";
import { subscribePartnerView } from "./bus";
import { advanceNotifyClock, notifyNow } from "./clock";
import { handlePartnerView, syncReminders } from "./controller";
import { PartnerQueue } from "./partner";
import { absorbRunnerState, configureRunner, pushRunnerState } from "./runnerBridge";
import { getNotifier, setNotifierForTests, type Notifier, type NotifierRequest } from "./notifier";
import { useNotifySettings } from "./useNotifySettings";

export const REMINDER_DEBOUNCE_MS = 2_000;
const ASKED_KEY = "planner.notify.asked.v1";

/** `?e2e=1` only: capture every notifier call on `window.__notifyE2E` and let
 *  the test move the clock. Never active in normal use. */
function installE2eHarness(): void {
  if (typeof window === "undefined" || !/[?&]e2e=1\b/.test(window.location.search)) return;
  const w = window as unknown as { __notifyE2E?: unknown };
  if (w.__notifyE2E) return;
  const calls: { op: "schedule" | "cancel"; id?: number; ids?: readonly number[]; title?: string; body?: string; at?: string | null; immediate?: boolean }[] = [];
  const fake: Notifier = {
    requestPermission: async () => true,
    schedule: async (n: NotifierRequest) => {
      calls.push({ op: "schedule", id: n.id, title: n.title, body: n.body, at: n.at ? n.at.toISOString() : null, immediate: !n.at });
    },
    cancel: async (ids) => {
      calls.push({ op: "cancel", ids: [...ids] });
    },
  };
  setNotifierForTests(fake);
  // `now=HH:MM` pins the notification clock to that local time today.
  const pinned = /[?&]now=(\d{1,2}):(\d{2})/.exec(window.location.search);
  if (pinned) {
    const target = new Date();
    target.setHours(Number(pinned[1]), Number(pinned[2]), 0, 0);
    advanceNotifyClock(target.getTime() - Date.now());
  }
  w.__notifyE2E = { calls, advance: advanceNotifyClock, now: () => notifyNow().toISOString() };
}

export function useNotifications(): void {
  const { data, ready } = useStore();
  const sync = useSync();
  const self = sync.currentProfile();
  const today = useTodayTick();
  const [settings] = useNotifySettings();
  installE2eHarness();

  // Reminders and partner notices are on by default, so a user who never opens
  // Settings would never be asked. Ask once, the first time the app runs with
  // either switch on; the OS remembers a refusal and the toggles ask again.
  useEffect(() => {
    if (!ready || !(settings.reminders || settings.partner)) return;
    try {
      if (localStorage.getItem(ASKED_KEY)) return;
      localStorage.setItem(ASKED_KEY, "1");
    } catch {
      return;
    }
    void getNotifier().requestPermission();
  }, [ready, settings.reminders, settings.partner]);

  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => {
      void syncReminders(getNotifier(), data.tasks, data.categories, settings, notifyNow());
    }, REMINDER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // `today` re-plans after midnight; `todayISO` keeps a stale tab honest.
  }, [ready, data.tasks, data.categories, settings, today]);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  useEffect(() => {
    return subscribePartnerView((view, at) => {
      void (async () => {
        const queue = new PartnerQueue(self);
        await absorbRunnerState(queue); // what the runner announced while we were away
        await handlePartnerView(getNotifier(), self, view, settingsRef.current, at, queue);
        await pushRunnerState(queue); // and tell it what we just announced
      })();
    });
  }, [self]);

  // The runner needs the hub url, token and settings; refresh them on change.
  const { config } = sync;
  useEffect(() => {
    if (!sync.configured) return;
    void configureRunner(config, self, settings);
  }, [config, sync.configured, self, settings]);
}
