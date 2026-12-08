import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  ALLOWED_INTERVAL_HOURS,
  DEFAULT_NOTIFY_SETTINGS,
  NOTIFY_SETTINGS_KEY,
  formatClock,
  loadNotifySettings,
  normalizeNotifySettings,
  parseClock,
  saveNotifySettings,
  type NotifySettings,
} from "./settings";

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
});

describe("loadNotifySettings", () => {
  it("matches the specified defaults when nothing is stored", () => {
    const defaults = loadNotifySettings();
    expect(defaults).toEqual(DEFAULT_NOTIFY_SETTINGS);
    expect(defaults.intervalHours).toBe(8);
    expect(defaults.quietStart).toBe("22:00");
    expect(defaults.quietEnd).toBe("08:00");
    expect(defaults.categoryIds).toBe("all");
    expect(defaults.partner).toBe(true);
  });

  it("round-trips every field through saveNotifySettings", () => {
    const settings: NotifySettings = {
      reminders: false,
      intervalHours: 4,
      quietStart: "21:30",
      quietEnd: "07:15",
      categoryIds: ["work", "home"],
      partner: false,
    };
    saveNotifySettings(settings);
    expect(loadNotifySettings()).toEqual(settings);
  });

  it("tolerates corrupt JSON", () => {
    localStorage.setItem(NOTIFY_SETTINGS_KEY, "{not json at all");
    expect(loadNotifySettings()).toEqual(DEFAULT_NOTIFY_SETTINGS);
  });

  it("tolerates JSON that is not a settings object", () => {
    for (const raw of ["[]", '"nope"', "null", "5"]) {
      localStorage.setItem(NOTIFY_SETTINGS_KEY, raw);
      expect(loadNotifySettings()).toEqual(DEFAULT_NOTIFY_SETTINGS);
    }
  });

  it("repairs individual fields without losing the good ones", () => {
    localStorage.setItem(
      NOTIFY_SETTINGS_KEY,
      JSON.stringify({
        reminders: false,
        intervalHours: 3,
        quietStart: "9:05",
        quietEnd: "25:00",
        categoryIds: ["work", 7, "work"],
        partner: false,
      }),
    );
    expect(loadNotifySettings()).toEqual({
      ...DEFAULT_NOTIFY_SETTINGS,
      reminders: false,
      intervalHours: 8,
      quietStart: "09:05",
      quietEnd: "08:00",
      categoryIds: ["work"],
      partner: false,
    });
  });

  it('falls back to "all" when the list choice is not a list', () => {
    localStorage.setItem(NOTIFY_SETTINGS_KEY, JSON.stringify({ categoryIds: "work" }));
    expect(loadNotifySettings().categoryIds).toBe("all");
  });

  it("falls back to the defaults when storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(loadNotifySettings()).toEqual(DEFAULT_NOTIFY_SETTINGS);
    expect(() => saveNotifySettings(DEFAULT_NOTIFY_SETTINGS)).not.toThrow();
  });
});

describe("normalizeNotifySettings", () => {
  it("keeps an empty list of lists: no list feeds the reminders", () => {
    expect(normalizeNotifySettings({ categoryIds: [] }).categoryIds).toEqual([]);
  });

  it("writes normalised settings back", () => {
    saveNotifySettings({ ...DEFAULT_NOTIFY_SETTINGS, intervalHours: 3 });
    const stored = JSON.parse(localStorage.getItem(NOTIFY_SETTINGS_KEY) ?? "{}");
    expect(stored.intervalHours).toBe(8);
    expect(loadNotifySettings().intervalHours).toBe(8);
  });
});

describe("clock helpers", () => {
  it("parses HH:MM and tolerates seconds", () => {
    expect(parseClock("22:00")).toBe(1320);
    expect(parseClock("08:00")).toBe(480);
    expect(parseClock("9:05")).toBe(545);
    expect(parseClock("12:05:30")).toBe(725);
  });

  it("rejects impossible times", () => {
    expect(parseClock("25:00")).toBeNull();
    expect(parseClock("22:60")).toBeNull();
    expect(parseClock("2200")).toBeNull();
    expect(parseClock("")).toBeNull();
  });

  it("formats canonical zero-padded times", () => {
    expect(formatClock(1320)).toBe("22:00");
    expect(formatClock(480)).toBe("08:00");
    expect(formatClock(545)).toBe("09:05");
  });

  it("offers the allowed reminder intervals", () => {
    expect(ALLOWED_INTERVAL_HOURS).toEqual([2, 4, 6, 8, 12]);
  });
});
