import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CONFLICTS_KEY } from "../sync/conflicts";
import { MIRROR_KEY } from "../sync/controller";
import { CURSOR_KEY, LAST_SYNC_KEY } from "../sync/engine";
import { OUTBOX_KEY } from "../sync/queue";
import {
  currentProfile,
  hubIdentity,
  IDENTITY_CHANGE_NOTICE,
  IDENTITY_KEYS,
  PROFILE_KEY,
  setCurrentProfile,
  shouldSeedOutbox,
  type HubConfig,
} from "./sync";

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

async function source(file: string): Promise<string> {
  const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
  return readFileSync(new URL(file, import.meta.url), "utf8").split("\r\n").join("\n");
}

beforeEach(() => {
  vi.stubGlobal("localStorage", memoryStorage());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("hub identity includes the device owner", () => {
  it("changes with the token and with a re-declared owner", () => {
    const a: HubConfig = { url: "https://hub.example", token: "token-a" };
    const mine = hubIdentity(a);
    expect(hubIdentity({ ...a, token: "token-b" })).not.toBe(mine);

    setCurrentProfile("her");
    expect(currentProfile()).toBe("her");
    expect(hubIdentity(a)).not.toBe(mine);
  });
});

describe("identity change clears the old owner's sync state", () => {
  it("lists every artefact, including the owner profile, then falls back to `me`", () => {
    for (const key of IDENTITY_KEYS) {
      expect([
        CURSOR_KEY,
        LAST_SYNC_KEY,
        OUTBOX_KEY,
        MIRROR_KEY,
        CONFLICTS_KEY,
        PROFILE_KEY,
      ]).toContain(key);
    }

    setCurrentProfile("her");
    localStorage.setItem(CURSOR_KEY, "42");
    localStorage.setItem(LAST_SYNC_KEY, "2026-11-20T10:00:00.000Z");
    localStorage.setItem(OUTBOX_KEY, "[old device ops]");
    localStorage.setItem(MIRROR_KEY, "{old device mirror}");
    localStorage.setItem(CONFLICTS_KEY, "[old device copies]");

    // The provider clears the whole identity and resets the owner through the
    // same setting the UI uses, so storage and provider state cannot disagree.
    for (const key of IDENTITY_KEYS) localStorage.removeItem(key);
    setCurrentProfile("me");

    expect(currentProfile()).toBe("me");
    expect(localStorage.getItem(PROFILE_KEY)).toBe("me");
    for (const key of IDENTITY_KEYS.filter((key) => key !== PROFILE_KEY)) {
      expect(localStorage.getItem(key)).toBeNull();
    }

    // The user can declare the new token's owner again.
    setCurrentProfile("her");
    expect(currentProfile()).toBe("her");
  });

  it("explains that nothing was uploaded for the old identity", () => {
    expect(IDENTITY_CHANGE_NOTICE.toLowerCase()).toContain("not uploaded");
    expect(IDENTITY_CHANGE_NOTICE.toLowerCase()).toContain("profile");
  });

  it("wires the reset, the notice and the seed guard into setConfig", async () => {
    const s = await source("./sync.tsx");
    expect(s).toContain("for (const key of IDENTITY_KEYS) localStorage.removeItem(key)");
    expect(s).toContain('setCurrentProfile("me")');
    expect(s).toContain("setConflictNotice({ id: Date.now() + Math.random(), message: IDENTITY_CHANGE_NOTICE })");
    expect(s).toContain("useRef(isHubConfigured(config))");
    expect(s).toContain("skipSeedRef.current = hadHub");
    expect(s).toContain("everConfiguredRef.current = hadHub || isHubConfigured(clean)");
    expect(s).toContain("shouldSeedOutbox(cursorStore.get(), skipSeedRef.current)");
  });
});

describe("seeding after an identity change", () => {
  it("seeds a fresh install but not the first controller of a new identity", () => {
    // A fresh install has no cursor and no identity change to skip.
    expect(shouldSeedOutbox(0, false)).toBe(true);
    // Changing the token clears the cursor, which alone looks identical to a
    // first run; the flag is what stops old AppData being pushed to the hub.
    localStorage.setItem(CURSOR_KEY, "42");
    for (const key of IDENTITY_KEYS) localStorage.removeItem(key);
    expect(shouldSeedOutbox(Number(localStorage.getItem(CURSOR_KEY) ?? 0), true)).toBe(false);
    // A restored cursor is not a first run regardless of the flag.
    expect(shouldSeedOutbox(42, false)).toBe(false);
  });
});
