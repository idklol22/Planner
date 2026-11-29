import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const source = () => readFileSync(new URL("./sync.tsx", import.meta.url), "utf8").split("\r\n").join("\n");

describe("device profile identity", () => {
  it("exports a setter that persists PROFILE_KEY", () => {
    const s = source();
    expect(s).toContain('export const PROFILE_KEY = "planner.profile";');
    expect(s).toContain("export function setCurrentProfile(profile: SharedProfile): void");
    expect(s).toContain("localStorage.setItem(PROFILE_KEY, profile === \"her\" ? \"her\" : \"me\")");
    expect(s).toContain("setCurrentProfile(profile: SharedProfile): void;");
    expect(s).toContain("setCurrentProfile: setProfile");
  });

  it("includes the profile in sync identity and drops only sync artefacts on change", () => {
    const s = source();
    expect(s).toContain("${config.url}\\u0000${config.token}\\u0000${currentProfile()}");
    expect(s).toContain("const SYNC_IDENTITY_KEYS = [CURSOR_KEY, LAST_SYNC_KEY, OUTBOX_KEY, MIRROR_KEY, CONFLICTS_KEY];");
    expect(s).toContain("for (const key of SYNC_IDENTITY_KEYS) localStorage.removeItem(key);");
    // User data and the device setting itself survive a profile change.
    expect(s).not.toContain("localStorage.removeItem(PROFILE_KEY)");
    expect(s).not.toContain("localStorage.removeItem(DATA_KEY)");
  });

  it("stops the old controller and restarts it for the new owner", () => {
    const s = source();
    expect(s).toContain("controllerRef.current?.stop();");
    expect(s).toContain("setProfileState(next);");
    expect(s).toContain("}, [client, ready, profile, getData, applyData, onConflicts]);");
  });
});
