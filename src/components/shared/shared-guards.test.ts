import { afterEach, describe, expect, it, vi } from "vitest";
import type { SharedCategory } from "../../shared/model";
import { isPlainProfileKey } from "./profileKeys";
import { privacyViewLabel } from "./PrivacyToggle";
import {
  createRequestSequencer,
  friendlyHubError,
  rollSelectedOnMidnight,
  rolledDate,
  shouldClearDraft,
  validSharedFilter,
} from "./sharedGuards";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("shared load sequencing", () => {
  it("marks older responses stale and aborts in-flight work on teardown", () => {
    const sequence = createRequestSequencer();
    const first = sequence.start();
    expect(first.isStale()).toBe(false);

    const second = sequence.start();
    expect(first.isStale()).toBe(true);
    expect(second.isStale()).toBe(false);

    sequence.abortAll();
    expect(first.signal.aborted).toBe(true);
    expect(second.signal.aborted).toBe(true);

    const third = sequence.start();
    expect(third.isStale()).toBe(false);
    expect(third.signal.aborted).toBe(false);
  });

  it("distinguishes a superseded request from a failed or aborted one", () => {
    const sequence = createRequestSequencer();
    const first = sequence.start();
    expect(first.outcome()).toBe("current");
    const second = sequence.start();
    expect(first.outcome()).toBe("superseded");
    expect(second.outcome()).toBe("current");
    sequence.abortAll();
    expect(second.outcome()).toBe("aborted");
    expect(second.isStale()).toBe(true);
  });
});

describe("category filter guard", () => {
  const categories: SharedCategory[] = [
    { id: "study", name: "Study", shared: 1 },
    { id: "private", name: "Private", shared: 0 },
  ];

  it("keeps a filter whose shared category is still present", () => {
    expect(validSharedFilter("study", categories)).toBe("study");
    expect(validSharedFilter(null, categories)).toBeNull();
  });

  it("clears a filter when its category disappears or turns private", () => {
    expect(validSharedFilter("deleted", categories)).toBeNull();
    expect(validSharedFilter("private", categories)).toBeNull();
    expect(validSharedFilter("study", [])).toBeNull();
  });
});

describe("hub error copy", () => {
  it("maps raw failures to friendly text and keeps the detail in the console", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const cause = new Error("Fetch failed: TypeError: network error");
    expect(friendlyHubError(cause)).toMatch(/unreachable/i);
    expect(friendlyHubError(new Error("401 unauthorized"))).toMatch(/access was denied/i);
    expect(friendlyHubError(new Error("503 service unavailable"))).toMatch(/having trouble/i);
    expect(friendlyHubError("something odd")).toMatch(/couldn't reach the hub/i);
    expect(warn).toHaveBeenCalledWith("Hub request failed:", cause);
  });
});

describe("note submit guard", () => {
  it("only clears an unchanged draft", () => {
    expect(shouldClearDraft("  Remember the books  ", "Remember the books")).toBe(true);
    expect(shouldClearDraft("edited after submit", "Remember the books")).toBe(false);
    expect(shouldClearDraft("Remember the books!", "Remember the books")).toBe(false);
  });
});

describe("midnight rollover", () => {
  it("rolls only a view that is still following today", () => {
    expect(rolledDate(true, "2026-11-29", "2026-11-30")).toBe("2026-11-30");
    expect(rolledDate(false, "2026-12-05", "2026-11-30")).toBe("2026-12-05");
  });

  it("rolls the selected day only when it still points at the old today", () => {
    const oldToday = "2026-11-29";
    const today = "2026-11-30";
    expect(rollSelectedOnMidnight(oldToday, today, oldToday)).toBe(today);
    expect(rollSelectedOnMidnight(oldToday, today, "2026-12-05")).toBe("2026-12-05");
    expect(rollSelectedOnMidnight(oldToday, today, today)).toBe(today);
  });
});

describe("profile arrow keys", () => {
  it("ignores arrows carrying a modifier", () => {
    expect(isPlainProfileKey({ key: "ArrowRight" })).toBe(true);
    for (const modifier of ["altKey", "metaKey", "ctrlKey", "shiftKey"] as const) {
      expect(isPlainProfileKey({ key: "ArrowRight", [modifier]: true })).toBe(false);
      expect(isPlainProfileKey({ key: "ArrowLeft", [modifier]: true })).toBe(false);
    }
    expect(isPlainProfileKey({ key: "n" })).toBe(false);
  });
});

describe("privacy target copy", () => {
  it("names the view relative to the device owner instead of hardcoding her", () => {
    expect(privacyViewLabel("me", "me")).toBe("my view");
    expect(privacyViewLabel("her", "me")).toBe("their view");
    // On a "her" device the labels flip with the owner.
    expect(privacyViewLabel("her", "her")).toBe("my view");
    expect(privacyViewLabel("me", "her")).toBe("their view");
  });
});
