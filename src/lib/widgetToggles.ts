/** Home-screen checkbox taps queued by the Android widget, applied by the app. */

import type { PendingToggle } from "../plugins/planner-widget";

/** Reduce a raw queue to the task ids that must flip. Oldest first; the newest
 *  write per task wins; unknown ids and no-op writes are dropped. */
export function planToggles(
  pending: PendingToggle[],
  tasks: ReadonlyArray<{ id: string; done: boolean }>,
): string[] {
  const state = new Map(tasks.map((task) => [task.id, task.done]));
  const latest = new Map<string, PendingToggle>();
  for (const entry of [...pending].sort((a, b) => a.timestamp - b.timestamp)) {
    latest.set(entry.taskId, entry);
  }
  const flips: string[] = [];
  for (const entry of [...latest.values()].sort((a, b) => a.timestamp - b.timestamp)) {
    const current = state.get(entry.taskId);
    if (current === undefined || current === entry.done) continue;
    flips.push(entry.taskId);
  }
  return flips;
}

export interface ToggleBridge {
  pendingToggles(): Promise<{ toggles: PendingToggle[] }>;
  clearToggles(options: { toggles: PendingToggle[] }): Promise<void>;
}

/** Apply the queue through `toggleTask`, then clear exactly what was read.
 *  Nothing is cleared if applying throws. Returns how many tasks flipped. */
export async function drainToggles(
  bridge: ToggleBridge,
  tasks: ReadonlyArray<{ id: string; done: boolean }>,
  toggleTask: (id: string) => void,
): Promise<number> {
  const { toggles } = await bridge.pendingToggles();
  if (!toggles.length) return 0;
  const flips = planToggles(toggles, tasks);
  for (const id of flips) toggleTask(id);
  await bridge.clearToggles({ toggles });
  return flips.length;
}

/** Coalesce bursts: `run` fires once, `delayMs` after the last call. */
export function createCoalescer(run: () => void, delayMs: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    schedule() {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        run();
      }, delayMs);
    },
    cancel() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
  };
}
