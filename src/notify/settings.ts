/** Notification settings, persisted per device in localStorage.
 *
 *  The settings choose which of MY lists feed my reminders (all of them, or a
 *  picked subset); partner notices are all-or-nothing for the other person's
 *  shared lists, so they carry only a switch. Every field is read tolerantly:
 *  missing storage, bad JSON or a damaged value costs at most that one field,
 *  and the defaults apply again. */

export const NOTIFY_SETTINGS_KEY = "planner.notify.v1";

/** The gaps two reminders may have, in hours. 8 is the default. */
export const ALLOWED_INTERVAL_HOURS = [2, 4, 6, 8, 12] as const;

export interface NotifySettings {
  /** Whether my pending-task reminders fire at all. */
  reminders: boolean;
  /** Hours between reminders; one of 2, 4, 6, 8 or 12. Default 8. */
  intervalHours: number;
  /** Local clock time ("HH:MM") the quiet window starts. */
  quietStart: string;
  /** Local clock time ("HH:MM") the quiet window ends. */
  quietEnd: string;
  /** Ids of MY lists that feed my reminders, or "all" of them. Default "all". */
  categoryIds: string[] | "all";
  /** Notices about the other person's completions. Default true. */
  partner: boolean;
}

/** What a reminder or a partner notice says. */
export interface NotifyMessage {
  title: string;
  body: string;
}

export const DEFAULT_NOTIFY_SETTINGS: NotifySettings = {
  reminders: true,
  intervalHours: 8,
  quietStart: "22:00",
  quietEnd: "08:00",
  categoryIds: "all",
  partner: true,
};

/** Minutes after local midnight for "HH:MM" (seconds are allowed and
 *  ignored), or null when the string is not a clock time. */
export function parseClock(value: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  if (match[3] !== undefined && Number(match[3]) > 59) return null;
  return hours * 60 + minutes;
}

/** Canonical zero-padded "HH:MM" for minutes after local midnight. */
export function formatClock(minutes: number): string {
  const wrapped = ((Math.trunc(minutes) % 1440) + 1440) % 1440;
  const hours = Math.floor(wrapped / 60);
  const mins = wrapped % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function isAllowedInterval(value: unknown): value is number {
  return typeof value === "number" && (ALLOWED_INTERVAL_HOURS as readonly number[]).includes(value);
}

/** Canonical "HH:MM" when the value parses as a clock time, else null. */
function clockValue(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const minutes = parseClock(value);
  return minutes === null ? null : formatClock(minutes);
}

/** Keeps whatever parses and repairs the rest, so one bad field never costs
 *  the whole settings object. An unknown shape yields the defaults. */
export function normalizeNotifySettings(value: unknown): NotifySettings {
  const out: NotifySettings = { ...DEFAULT_NOTIFY_SETTINGS };
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  const source = value as Record<string, unknown>;
  if (typeof source.reminders === "boolean") out.reminders = source.reminders;
  if (isAllowedInterval(source.intervalHours)) out.intervalHours = source.intervalHours;
  const start = clockValue(source.quietStart);
  if (start !== null) out.quietStart = start;
  const end = clockValue(source.quietEnd);
  if (end !== null) out.quietEnd = end;
  if (source.categoryIds === "all") {
    out.categoryIds = "all";
  } else if (Array.isArray(source.categoryIds)) {
    const ids: string[] = [];
    for (const id of source.categoryIds) {
      if (typeof id === "string" && !ids.includes(id)) ids.push(id);
    }
    out.categoryIds = ids;
  }
  if (typeof source.partner === "boolean") out.partner = source.partner;
  return out;
}

function readRaw(): string | null {
  try {
    return localStorage.getItem(NOTIFY_SETTINGS_KEY);
  } catch {
    return null; // no storage at all (node, blocked): the defaults apply
  }
}

function writeRaw(value: string): void {
  try {
    localStorage.setItem(NOTIFY_SETTINGS_KEY, value);
  } catch {
    // storage blocked: the settings still apply for this session
  }
}

/** Settings from localStorage, tolerant of missing, corrupt or partial data. */
export function loadNotifySettings(): NotifySettings {
  const raw = readRaw();
  if (raw === null) return normalizeNotifySettings(null);
  try {
    return normalizeNotifySettings(JSON.parse(raw));
  } catch {
    return normalizeNotifySettings(null); // bad JSON: the defaults apply
  }
}

/** Persists normalised settings under `planner.notify.v1`. */
export function saveNotifySettings(settings: NotifySettings): void {
  writeRaw(JSON.stringify(normalizeNotifySettings(settings)));
}
