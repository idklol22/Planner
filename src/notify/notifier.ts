/** Where notices go: the native Local Notifications plugin on iOS/Android, the
 *  browser Notification API on web/desktop, nothing when neither is allowed.
 *
 *  Fixed ids make a new notice REPLACE the old one: reminders use 1001-1003
 *  (the next three fire times) and the partner notice uses 2001. Scheduling an
 *  id cancels whatever was pending or shown under it first. Every method
 *  swallows failures: a denied permission or a missing plugin must never break
 *  the app. */

import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

export const REMINDER_IDS = [1001, 1002, 1003] as const;
export const PARTNER_ID = 2001;
export const ANDROID_CHANNEL_ID = "tasks";

export interface NotifierRequest {
  id: number;
  title: string;
  body: string;
  /** When to show it; omitted = right now. */
  at?: Date;
}

export interface Notifier {
  /** True when notices may be shown (asks the user the first time). */
  requestPermission(): Promise<boolean>;
  schedule(n: NotifierRequest): Promise<void>;
  cancel(ids: readonly number[]): Promise<void>;
}

export class CapacitorNotifier implements Notifier {
  private channelReady = false;

  private async ensureChannel(): Promise<void> {
    if (this.channelReady || Capacitor.getPlatform() !== "android") return;
    this.channelReady = true;
    try {
      await LocalNotifications.createChannel({
        id: ANDROID_CHANNEL_ID,
        name: "Tasks",
        description: "Pending task reminders and partner activity",
        importance: 3, // default: shows in the shade, no heads-up interruption
      });
    } catch {
      this.channelReady = false;
    }
  }

  async requestPermission(): Promise<boolean> {
    try {
      const current = await LocalNotifications.checkPermissions();
      if (current.display === "granted") return true;
      if (current.display === "denied") return false; // the OS will not ask again
      const asked = await LocalNotifications.requestPermissions();
      return asked.display === "granted";
    } catch {
      return false;
    }
  }

  async schedule(n: NotifierRequest): Promise<void> {
    try {
      const status = await LocalNotifications.checkPermissions();
      if (status.display !== "granted") return; // denied: stay quiet, no error
      await this.ensureChannel();
      await LocalNotifications.cancel({ notifications: [{ id: n.id }] });
      await LocalNotifications.schedule({
        notifications: [
          {
            id: n.id,
            title: n.title,
            body: n.body,
            channelId: ANDROID_CHANNEL_ID,
            ...(n.at ? { schedule: { at: n.at, allowWhileIdle: true } } : {}),
          },
        ],
      });
    } catch {
      // plugin missing or rejected: notices are best effort
    }
  }

  async cancel(ids: readonly number[]): Promise<void> {
    try {
      await LocalNotifications.cancel({ notifications: ids.map((id) => ({ id })) });
    } catch {
      // nothing pending, or no plugin
    }
  }
}

/** Browser fallback. Timed notices live in page timers, so they only fire
 *  while the page is open: honest web behaviour, not a promise. */
export class WebNotifier implements Notifier {
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly shown = new Map<number, Notification>();

  private supported(): boolean {
    return typeof Notification !== "undefined";
  }

  async requestPermission(): Promise<boolean> {
    if (!this.supported()) return false;
    try {
      if (Notification.permission === "granted") return true;
      if (Notification.permission === "denied") return false;
      return (await Notification.requestPermission()) === "granted";
    } catch {
      return false;
    }
  }

  async schedule(n: NotifierRequest): Promise<void> {
    await this.cancel([n.id]);
    if (!this.supported() || Notification.permission !== "granted") return;
    const show = () => {
      this.timers.delete(n.id);
      try {
        // `tag` makes a new notice replace the old one in the browser too.
        this.shown.set(n.id, new Notification(n.title, { body: n.body, tag: String(n.id) }));
      } catch {
        // some browsers only allow notifications from a service worker
      }
    };
    const delay = n.at ? n.at.getTime() - Date.now() : 0;
    if (delay <= 0) show();
    else this.timers.set(n.id, setTimeout(show, Math.min(delay, 2_147_000_000)));
  }

  async cancel(ids: readonly number[]): Promise<void> {
    for (const id of ids) {
      const timer = this.timers.get(id);
      if (timer) clearTimeout(timer);
      this.timers.delete(id);
      try {
        this.shown.get(id)?.close();
      } catch {
        // already gone
      }
      this.shown.delete(id);
    }
  }
}

let override: Notifier | null = null;
let platform: Notifier | null = null;

/** The notifier for this build: a test fake when set, else native or web. */
export function getNotifier(): Notifier {
  if (override) return override;
  platform ??= Capacitor.isNativePlatform() ? new CapacitorNotifier() : new WebNotifier();
  return platform;
}

/** Tests (and the `?e2e=1` browser harness) swap in a fake; null restores. */
export function setNotifierForTests(notifier: Notifier | null): void {
  override = notifier;
}
