/** The glue between the pure rules (reminders.ts, partner.ts) and a Notifier.
 *  Everything takes its clock and notifier as parameters so tests drive it. */

import type { Category, Task } from "../domain/model";
import { toISODate, type ISODate } from "../domain/dates";
import { otherProfile, profileLabel, type SharedProfile, type SharedViewData } from "../shared/model";
import { PARTNER_ID, REMINDER_IDS, type Notifier } from "./notifier";
import { PartnerQueue, newlyDone } from "./partner";
import { nextReminderTimes, pendingForReminder, reminderText } from "./reminders";
import type { NotifySettings } from "./settings";

/** Replaces the next three reminders. Each one lists the pending tasks of the
 *  day it fires on (so tomorrow's 08:00 names tomorrow's tasks); a slot whose
 *  day has nothing pending is cancelled. Reminders off cancels all three. */
export async function syncReminders(
  notifier: Notifier,
  tasks: Task[],
  categories: Category[],
  settings: NotifySettings,
  now: Date,
): Promise<void> {
  if (!settings.reminders) {
    await notifier.cancel(REMINDER_IDS);
    return;
  }
  const times = nextReminderTimes(now, settings, REMINDER_IDS.length);
  for (let i = 0; i < REMINDER_IDS.length; i++) {
    const at = times[i];
    const text = at
      ? reminderText(pendingForReminder(tasks, categories, toISODate(at), settings))
      : null;
    if (at && text) await notifier.schedule({ id: REMINDER_IDS[i], ...text, at });
    else await notifier.cancel([REMINDER_IDS[i]]);
  }
}

/** Minimal copy of the partner's day kept between runs, so completions made
 *  while the app was closed can still be diffed. */
export const PARTNER_SNAPSHOT_KEY = "planner.notify.snapshot.v1";

export interface Snapshot {
  date: ISODate;
  /** ISO time saved; the newer of the app's and the runner's copy wins. */
  savedAt?: string;
  tasks: { id: string; title: string; date: string; done: boolean; parentId?: string | null }[];
}

function reduce(view: SharedViewData, today: ISODate, now: Date): Snapshot {
  return {
    date: today,
    savedAt: now.toISOString(),
    tasks: view.tasks
      .filter((t) => t.date === today && !t.deletedAt && !t.archivedAt)
      .map((t) => ({ id: t.id, title: t.title, date: t.date, done: t.done === true, parentId: t.parentId })),
  };
}

export function loadSnapshot(): Snapshot | null {
  try {
    const raw = localStorage.getItem(PARTNER_SNAPSHOT_KEY);
    const parsed = raw ? (JSON.parse(raw) as Snapshot) : null;
    return parsed && Array.isArray(parsed.tasks) && typeof parsed.date === "string" ? parsed : null;
  } catch {
    return null;
  }
}

export function saveSnapshot(snapshot: Snapshot): void {
  try {
    localStorage.setItem(PARTNER_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    // storage blocked: the next pull simply becomes the baseline again
  }
}

/** Feed one fresh view of the OTHER person. The first view ever seen (and the
 *  first of a new day) is only a baseline: it announces nothing. Later views
 *  announce completions, at most one notice per 2 hours; whatever the throttle
 *  holds back is scheduled as one batched notice at the 2 hour mark, using the
 *  same id (2001) so it replaces any earlier one. */
export async function handlePartnerView(
  notifier: Notifier,
  self: SharedProfile,
  view: SharedViewData,
  settings: NotifySettings,
  now: Date,
  queue: PartnerQueue = new PartnerQueue(self),
): Promise<void> {
  const today = toISODate(now);
  const previous = loadSnapshot();
  const next = reduce(view, today, now);
  saveSnapshot(next);
  if (!settings.partner) {
    await notifier.cancel([PARTNER_ID]);
    return;
  }
  if (previous && previous.date === today) {
    const prevView = { tasks: previous.tasks, goals: [], categories: [], notes: [] } as unknown as SharedViewData;
    queue.add(newlyDone(prevView, view, today), now);
  }
  const message = queue.due(now);
  if (message) {
    await notifier.schedule({ id: PARTNER_ID, ...message });
    return;
  }
  const deferred = queue.peek();
  const at = queue.nextDueAt(now);
  if (deferred && at) await notifier.schedule({ id: PARTNER_ID, ...deferred, at });
}

export async function sendTestNotification(notifier: Notifier, self: SharedProfile): Promise<boolean> {
  const granted = await notifier.requestPermission();
  if (!granted) return false;
  const label = profileLabel(otherProfile(self));
  await notifier.schedule({
    id: 9001,
    title: "Test notification",
    body: `Notifications work. Partner notices will say "${label} did: ..."`,
  });
  return true;
}
