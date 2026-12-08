/** App side of the background partner check (public/runners/background.js).
 *
 *  The runner is a separate JS engine with its own key-value store, so the app
 *  copies in what it needs (hub url, device token, settings) and trades queue
 *  and snapshot state with it, so the two never announce the same task twice.
 *  Web and desktop builds have no runner: every call is a quiet no-op.
 *  The token goes only to the runner's private store, never to a log. */

import { BackgroundRunner } from "@capacitor/background-runner";
import { Capacitor } from "@capacitor/core";
import { loadSnapshot, saveSnapshot, type Snapshot } from "./controller";
import { PartnerQueue, type PartnerQueueState } from "./partner";
import type { NotifySettings } from "./settings";
import type { SharedProfile } from "../shared/model";

export const RUNNER_LABEL = "dev.planner.app.check";

/** The plugin documents that a dispatch from the foreground may never
 *  resolve, so nothing awaits it for long. */
const DISPATCH_TIMEOUT_MS = 5_000;

async function dispatch<T = unknown>(event: string, details: Record<string, unknown>): Promise<T | null> {
  if (!Capacitor.isNativePlatform()) return null;
  try {
    return await Promise.race([
      BackgroundRunner.dispatchEvent({ label: RUNNER_LABEL, event, details }) as Promise<T>,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), DISPATCH_TIMEOUT_MS)),
    ]);
  } catch {
    return null; // runner unavailable or the OS refused: foreground logic still works
  }
}

/** Hub url, token, owner and settings -> runner. Call on every change. */
export function configureRunner(
  hub: { url: string; token: string },
  self: SharedProfile,
  settings: NotifySettings,
): Promise<unknown> {
  return dispatch("configure", { hub: hub.url.trim(), token: hub.token.trim(), self, settings });
}

/** Pull what the runner did while the app was away into the app's state. */
export async function absorbRunnerState(queue: PartnerQueue): Promise<void> {
  const remote = await dispatch<{ queue?: PartnerQueueState | null; snapshot?: Snapshot | null }>("export", {});
  if (!remote) return;
  if (remote.queue) queue.absorb(remote.queue);
  const local = loadSnapshot();
  const theirs = remote.snapshot;
  if (theirs && (!local || (theirs.savedAt ?? "") > (local.savedAt ?? ""))) saveSnapshot(theirs);
}

/** Push the app's current queue and snapshot down to the runner. */
export function pushRunnerState(queue: PartnerQueue): Promise<unknown> {
  return dispatch("import", { queue: queue.exportState(), snapshot: loadSnapshot() });
}
