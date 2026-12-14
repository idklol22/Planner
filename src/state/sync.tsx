import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertCircle } from "lucide-react";
import { MOTION_MS, usePresence, usePresenceEntered } from "../lib/motion";
import { todayISO } from "../domain/dates";
import type { AppData } from "../domain/model";
import type { HarnessNote } from "../lib/harness-types";
import type { SharedProfile } from "../shared/model";
import { isTauri } from "../storage";
import { HubClient, type HubOp } from "../storage/hub";
import {
  LETCODE_CURSOR_KEY,
  LETCODE_SEEN_KEY,
  MIRROR_KEY,
  SyncController,
  type SyncStatus,
} from "../sync/controller";
import {
  CONFLICTS_KEY,
  describeConflicts,
  type ConflictRecord,
  LocalConflictStore,
} from "../sync/conflicts";
import { localCursorStore, CURSOR_KEY, LAST_SYNC_KEY } from "../sync/engine";
import { applyRemoteHealthRow, getLocalHealthRow } from "../sync/health-apply";
import { emptyMirror, type Mirror } from "../sync/mapping";
import { LocalOutbox, OUTBOX_KEY } from "../sync/queue";
import { useStore } from "./store";

export const HUB_CONFIG_KEY = "planner.hub.v1";
export const PROFILE_KEY = "planner.profile";
const SYNC_INTERVAL_MS = 60_000;
const COMMAND_POLL_MS = 5_000;
const PUSH_DEBOUNCE_MS = 1_500;

export interface HubConfig {
  url: string;
  token: string;
}

export function loadHubConfig(storage: Pick<Storage, "getItem"> = localStorage): HubConfig {
  try {
    const raw = storage.getItem(HUB_CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<HubConfig>;
      // A half-filled saved config must not hide the build-time default below.
      if (parsed.url?.trim() && parsed.token?.trim()) return { url: parsed.url.trim(), token: parsed.token.trim() };
    }
  } catch {
    // Unreadable config: treat as not configured.
  }
  // Build-time default for this machine (planner/.env.local, git-ignored; never set in CI builds).
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  return { url: env.VITE_HUB_URL ?? "", token: env.VITE_HUB_TOKEN ?? "" };
}

export const isHubConfigured = (config: HubConfig): boolean =>
  Boolean(config.url.trim() && config.token.trim());

/** The device's owner profile. The hub decides it from the token, but the
 *  client needs the same answer to ignore rows sent by a foreign device.
 *  Only `her` opts in; anything else (including absent) means `me`. */
export function currentProfile(): SharedProfile {
  try {
    return localStorage.getItem(PROFILE_KEY) === "her" ? "her" : "me";
  } catch {
    return "me";
  }
}

/** Persist which profile owns this device. Ownership follows the device token,
 *  so this setting must match the token's profile or the client will discard
 *  its own rows as if they came from the other person. */
export function setCurrentProfile(profile: SharedProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, profile === "her" ? "her" : "me");
  } catch {
    // ignore
  }
}

/** A hub is identified by its URL, its token and the profile that owns the
 *  device: the same token re-declared as the other profile is a different sync
 *  set, so its queue/cursor/mirror must not be replayed. */
export const hubIdentity = (config: HubConfig): string =>
  `${config.url}\u0000${config.token}\u0000${currentProfile()}`;

/** Sync artefacts that belong to one identity (hub + owner profile). User data
 *  and the device setting itself are deliberately not in this list. */
const SYNC_IDENTITY_KEYS = [
  CURSOR_KEY,
  LAST_SYNC_KEY,
  OUTBOX_KEY,
  MIRROR_KEY,
  CONFLICTS_KEY,
  LETCODE_CURSOR_KEY,
  LETCODE_SEEN_KEY,
];

/** A URL/token change swaps the whole device, owner profile included. The
 *  profile is therefore cleared along with the sync artefacts, then reset to
 *  `me` so stale rows from the old token's owner are never applied or pushed.
 *  The profile setting lets the user declare the new token's owner again. */
export const IDENTITY_KEYS: readonly string[] = [...SYNC_IDENTITY_KEYS, PROFILE_KEY];

export const IDENTITY_CHANGE_NOTICE =
  "Hub identity or device profile changed. Local-only edits stay on this device and were not uploaded to the new hub — re-enter them there.";

/** Clearing the cursor makes an identity change look like a first run. This
 *  flag keeps the old owner's AppData from being seeded into the new hub while
 *  a genuine fresh install still seeds normally. */
export function shouldSeedOutbox(cursor: number, skipSeed: boolean): boolean {
  return cursor === 0 && !skipSeed;
}

export interface SyncContextValue {
  config: HubConfig;
  /** True when a hub URL and token are set. */
  configured: boolean;
  setConfig(config: HubConfig): void;
  /** Profile this device owns, used to skip the other person's rows. */
  currentProfile(): SharedProfile;
  /** Change the device owner and drop the old owner's sync artefacts. */
  setCurrentProfile(profile: SharedProfile): void;
  status: SyncStatus;
  mirror: Mirror;
  syncNow(): Promise<void>;
  /** Best-effort save + push on tab hide / app close. */
  flush(): void;
  testConnection(config?: HubConfig): Promise<{ ok: boolean; message: string }>;
  /** Hub mode: queue a `harness.note` command. Rejects when no hub is set. */
  sendNote(note: HarnessNote): Promise<string>;
  /** Queue rows owned outside AppData (health days) for the normal outbox/retry path. */
  enqueue(ops: HubOp[]): void;
  /** Authenticated hub client, or null when not configured. */
  client: HubClient | null;
}

const IDLE: SyncStatus = { syncing: false, lastSyncedAt: null, error: null, pending: 0 };

interface ConflictNotice {
  id: number;
  message: string;
}

/** SyncProvider sits above ToastProvider in App, so its conflict notice uses
 *  the same toast styling directly (like the store's recovery notice). */
function SyncConflictNotice({
  notice,
  onDismiss,
}: {
  notice: ConflictNotice | null;
  onDismiss(): void;
}) {
  const [open, setOpen] = useState(false);
  const presence = usePresence(!!notice && open, MOTION_MS.base);
  const entered = usePresenceEntered(presence.mounted);
  const lastNotice = useRef<ConflictNotice | null>(null);
  if (notice) lastNotice.current = notice;
  useEffect(() => {
    if (!notice) return;
    setOpen(true);
    const timer = window.setTimeout(() => setOpen(false), 8_000);
    return () => window.clearTimeout(timer);
  }, [notice?.id]);
  if (!presence.mounted || !lastNotice.current) return null;
  return (
    <div
      role="alert"
      aria-live="assertive"
      className={`app-notice pointer-events-none fixed left-1/2 top-[calc(12px+var(--safe-top))] z-[110] w-max max-w-[calc(100vw-32px)] -translate-x-1/2 ${
        presence.closing ? "is-closing" : entered ? "" : "is-pre"
      }`}
    >
      <div className="pointer-events-auto flex items-start gap-2.5 rounded-xl border border-line-2 bg-surface-2/95 px-4 py-2.5 text-sm text-ink shadow-2xl shadow-black/50">
        <AlertCircle size={16} className="mt-0.5 shrink-0 text-rose" />
        <span>{lastNotice.current.message}</span>
        <button
          onClick={() => {
            setOpen(false);
            onDismiss();
          }}
          className="ui-press ml-2 shrink-0 text-faint hover:text-ink"
          aria-label="Dismiss"
        >
          Dismiss
        </button>
      </div>
    </div>
  );
}

const SyncContext = createContext<SyncContextValue | null>(null);

export function SyncProvider({ children }: { children: ReactNode }) {
  const { data, ready, getData, flush: storeFlush, applyData, actions } = useStore();
  const [config, setConfigState] = useState<HubConfig>(() => loadHubConfig());
  const [profile, setProfileState] = useState<SharedProfile>(currentProfile);
  const [status, setStatus] = useState<SyncStatus>(IDLE);
  const [mirror, setMirror] = useState<Mirror>(emptyMirror);
  const [conflictNotice, setConflictNotice] = useState<ConflictNotice | null>(null);
  const controllerRef = useRef<SyncController | null>(null);
  /** Debounced push for the current identity. A timer scheduled before a token
   *  or profile change must not survive the change: it would push the *new*
   *  outbox through the old client. */
  const pushTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearPushTimer = useCallback(() => {
    if (pushTimer.current !== null) {
      clearTimeout(pushTimer.current);
      pushTimer.current = null;
    }
  }, []);
  /** Consumed by the controller effect after an identity change, so the first
   *  controller for the new hub does not replay the old owner's local rows. */
  const skipSeedRef = useRef(false);
  /** A device that has never had a hub is a genuine first run and still seeds
   *  when one is configured for the first time; every later identity change
   *  must not replay local AppData. */
  const everConfiguredRef = useRef(isHubConfigured(config));
  const prevDataRef = useRef<AppData | null>(null);
  const hubIdentityRef = useRef(hubIdentity(config));
  const configRef = useRef(config);
  configRef.current = config;
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  useEffect(() => {
    hubIdentityRef.current = hubIdentity(config);
  }, [config, profile]);

  const onConflicts = useCallback((records: ConflictRecord[], copyKept: boolean) => {
    if (records.length === 0) return;
    setConflictNotice({
      id: Date.now() + Math.random(),
      message: describeConflicts(records, copyKept),
    });
  }, []);

  const configured = isHubConfigured(config);
  const client = useMemo(
    () => (configured ? new HubClient(config.url.trim(), config.token.trim()) : null),
    [configured, config.url, config.token],
  );

  const setConfig = useCallback((next: HubConfig) => {
    const clean = { url: next.url.trim(), token: next.token.trim() };
    const identity = hubIdentity(clean);
    const hadHub = everConfiguredRef.current;
    if (hubIdentityRef.current !== identity) {
      // Stop the old controller first: its in-flight pulls and status writes
      // could otherwise repopulate the keys we are about to clear. React's
      // effect cleanup stops it again after the re-render (stop is idempotent).
      // Cancel the pending debounced push before the old engine is stopped;
      // otherwise its timer could ack the new identity's outbox with the old
      // client once the effect for the new controller has run.
      clearPushTimer();
      controllerRef.current?.stop();
      controllerRef.current = null;
      try {
        // The old device's queue, mirror, cursor and conflicts must not be
        // replayed into a different hub or token (they would overwrite
        // matching rows with stale data). A token change is a new identity,
        // including a new owner profile, so that setting is reset too.
        for (const key of IDENTITY_KEYS) localStorage.removeItem(key);
      } catch {
        // ignore
      }
      // Reset to the default owner via the same setter the UI uses, so the
      // provider's profile state and localStorage cannot disagree. Writing
      // first also makes hubIdentity() below derive the right new identity.
      setCurrentProfile("me");
      profileRef.current = "me";
      setProfileState("me");
      hubIdentityRef.current = hubIdentity(clean);
      // The cleared cursor looks like a first run: suppress the old profile's
      // AppData seeding whenever a previous hub existed. Configuring the very
      // first hub on a fresh install still seeds normally.
      skipSeedRef.current = hadHub;
      setConflictNotice({ id: Date.now() + Math.random(), message: IDENTITY_CHANGE_NOTICE });
    }
    // A settings save that keeps the identity still counts as having had a
    // hub, so a later token change is never mistaken for a first run.
    everConfiguredRef.current = hadHub || isHubConfigured(clean);
    try {
      localStorage.setItem(HUB_CONFIG_KEY, JSON.stringify(clean));
    } catch {
      // ignore
    }
    // No side effects in the state updater: it may run twice in StrictMode.
    setConfigState(clean);
  }, [clearPushTimer]);

  const setProfile = useCallback((next: SharedProfile, keepOutbox = false) => {
    if (profileRef.current === next) return;
    // Same stale-timer guard as a token change: the queued push belongs to the
    // old owner and must never be sent to the new profile's hub.
    clearPushTimer();
    // Stop the old owner's controller before clearing its queue/cursor. The
    // effect below restarts sync for the new profile on the next commit.
    controllerRef.current?.stop();
    controllerRef.current = null;
    try {
      const queued = keepOutbox ? localStorage.getItem(OUTBOX_KEY) : null;
      for (const key of SYNC_IDENTITY_KEYS) localStorage.removeItem(key);
      if (queued !== null) localStorage.setItem(OUTBOX_KEY, queued);
    } catch {
      // ignore
    }
    // Here too the cleared cursor must not trigger a seed of the previous
    // owner's AppData into the newly selected profile's sync set.
    skipSeedRef.current = true;
    // Write before reading the identity: hubIdentity() uses currentProfile().
    setCurrentProfile(next);
    profileRef.current = next;
    hubIdentityRef.current = hubIdentity(configRef.current);
    setProfileState(next);
  }, [clearPushTimer]);

  const setProfileByHand = useCallback((next: SharedProfile) => setProfile(next), [setProfile]);

  // The token decides ownership, so ask the hub instead of trusting the manual
  // setting: a "her" token left on "me" would discard every row it pulls. The
  // queue is kept because it was written for this same token.
  const verifiedClient = useRef<HubClient | null>(null);
  useEffect(() => {
    if (!client || verifiedClient.current === client) return;
    let active = true;
    void client.me().then(
      (answer) => {
        if (!active) return;
        verifiedClient.current = client;
        const owner = answer?.profile;
        if (owner === "me" || owner === "her") setProfile(owner, true);
      },
      () => {}, // offline or an older hub: retried after the next sync
    );
    return () => {
      active = false;
    };
  }, [client, status.lastSyncedAt, setProfile]);

  // One controller per hub; torn down when the hub changes or is cleared.
  useEffect(() => {
    if (!client || !ready) {
      controllerRef.current = null;
      setStatus(IDLE);
      return;
    }
    const cursorStore = localCursorStore();
    const controller = new SyncController({
      client,
      getData,
      apply: applyData,
      storage: localStorage,
      outbox: new LocalOutbox(),
      conflicts: new LocalConflictStore(),
      onConflicts,
      cursorStore,
      // Rows stamped with the other person's profile are ignored even if a
      // hub returns them (defence in depth alongside the hub's own filter).
      currentProfile,
      // Undated solved events belong to the device's day, not UTC's.
      today: () => todayISO(),
      keepalive: (ops) => client.pushKeepalive(ops),
      letcode: {
        addDoneTask: (categoryId, title, date) => actionsRef.current.addDoneTask(categoryId, title, date),
        toggleTask: (id) => actionsRef.current.toggleTask(id),
      },
      recordHandoff: (taskId, patch) => actionsRef.current.recordHandoff(taskId, patch),
      onNoteItems: (categoryId, items) => actionsRef.current.addNoteItems(categoryId, items),
      onMirror: setMirror,
      // Pulled health days are written in the same format HealthProvider reads.
      getLocalHealth: (id) => getLocalHealthRow(localStorage, id),
      applyRemoteHealth: (row) => {
        applyRemoteHealthRow(localStorage, row);
      },
    });
    controllerRef.current = controller;
    prevDataRef.current = getData();
    setMirror(controller.mirror);
    let lastSyncedAt: string | null = null;
    try {
      lastSyncedAt = localStorage.getItem(LAST_SYNC_KEY);
    } catch {
      // ignore
    }
    setStatus({ ...controller.status, lastSyncedAt });
    const unsubscribe = controller.subscribe(() => {
      setStatus(controller.status);
      if (controller.status.lastSyncedAt) {
        try {
          localStorage.setItem(LAST_SYNC_KEY, controller.status.lastSyncedAt);
        } catch {
          // ignore
        }
      }
    });
    if (shouldSeedOutbox(cursorStore.get(), skipSeedRef.current)) controller.seedOutbox();
    skipSeedRef.current = false; // consumed by the first controller of this identity
    controller.start(SYNC_INTERVAL_MS);
    const commandTimer = setInterval(() => {
      if (controller.hasOpenCommands()) void controller.trackCommands().catch(() => {});
    }, COMMAND_POLL_MS);
    return () => {
      unsubscribe();
      clearInterval(commandTimer);
      controller.stop();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [client, ready, profile, getData, applyData, onConflicts]);

  // Local edits -> outbox -> debounced push.
  useEffect(() => {
    const controller = controllerRef.current;
    const prev = prevDataRef.current;
    prevDataRef.current = data;
    if (!controller || !prev || prev === data) return;
    controller.handleChange(prev, data);
    clearPushTimer();
    pushTimer.current = setTimeout(() => {
      pushTimer.current = null;
      // The controller may have been replaced by an identity change between
      // scheduling and firing. Its engine is stopped too, but double-guard so
      // no callback from an old hub can ever touch the new outbox.
      if (controllerRef.current !== controller) return;
      void controller.engine.push().catch(() => {});
    }, PUSH_DEBOUNCE_MS);
  }, [data, clearPushTimer]);
  useEffect(() => clearPushTimer, [clearPushTimer]);

  const syncNow = useCallback(async () => {
    await controllerRef.current?.syncNow();
  }, []);

  const enqueue = useCallback((ops: HubOp[]) => {
    const controller = controllerRef.current;
    if (!controller) {
      // Not connected yet (app start, or no hub): the saved outbox is sent later.
      new LocalOutbox().enqueueAll(ops);
      return;
    }
    controller.enqueue(ops);
    void controller.engine.push().catch(() => {});
  }, []);

  // Stable for the provider's lifetime: the unload listeners hold this function
  // directly, so it must not be replaced on re-renders.
  const flush = useRef<() => void>(() => {
    void storeFlush()
      .catch(() => {})
      .then(() => controllerRef.current?.flush());
  }).current;

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;

    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibility);
    }
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", flush);
      window.addEventListener("beforeunload", flush);
    }

    if (isTauri) {
      void (async () => {
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const stop = await getCurrentWindow().onCloseRequested(async (event) => {
          event.preventDefault();
          flush();
          await new Promise((r) => setTimeout(r, 300));
          await getCurrentWindow().destroy();
        });
        if (disposed) stop();
        else unlisten = stop;
      })().catch(() => {
        // Listener registration is best effort too.
      });
    }

    return () => {
      disposed = true;
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("pagehide", flush);
        window.removeEventListener("beforeunload", flush);
      }
      unlisten?.();
    };
  }, [flush]);

  const testConnection = useCallback(
    async (candidate?: HubConfig) => {
      const target = candidate ?? config;
      if (!isHubConfigured(target)) return { ok: false, message: "Enter the hub URL and device token" };
      try {
        await new HubClient(target.url.trim(), target.token.trim()).ping();
        return { ok: true, message: "Connected to the hub" };
      } catch (error) {
        return {
          ok: false,
          message: `Hub not reachable · ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    },
    [config],
  );

  const sendNote = useCallback(
    async (note: HarnessNote) => {
      const controller = controllerRef.current;
      if (!controller) throw new Error("Hub is not configured");
      return controller.sendNote(note);
    },
    [],
  );

  const value = useMemo<SyncContextValue>(
    () => ({ config, configured, setConfig, currentProfile, setCurrentProfile: setProfileByHand, status, mirror, syncNow, flush, testConnection, sendNote, enqueue, client }),
    [config, configured, setConfig, profile, setProfile, status, mirror, syncNow, flush, testConnection, sendNote, enqueue, client],
  );

  return (
    <SyncContext.Provider value={value}>
      {children}
      <SyncConflictNotice
        notice={conflictNotice}
        onDismiss={() => setConflictNotice(null)}
      />
    </SyncContext.Provider>
  );
}

export function useSync(): SyncContextValue {
  const value = useContext(SyncContext);
  if (!value) throw new Error("useSync must be used inside SyncProvider");
  return value;
}
