import { registerPlugin } from "@capacitor/core";

export interface PendingToggle {
  taskId: string;
  done: boolean;
  timestamp: number;
}

export interface PlannerWidgetPlugin {
  /** Native bridges take the canonical JSON string; an object is also accepted
   *  so callers can pass an already-built snapshot. */
  /** Toggles made on the Android home screen, not yet applied by the app. */
  pendingToggles(): Promise<{ toggles: PendingToggle[] }>;
  /** Remove exactly these drained toggles (matched by taskId + timestamp). */
  clearToggles(options: { toggles: PendingToggle[] }): Promise<void>;
  update(options: { snapshot: string | Record<string, unknown> }): Promise<void>;
}

/** Web builds are a no-op; both native bridges register the plugin. */
const noop: PlannerWidgetPlugin = {
  async pendingToggles() {
    return { toggles: [] };
  },
  async clearToggles() {
    /* nothing queued in a browser build */
  },
  async update() {
    /* no native widget host in a browser build */
  },
};

export const PlannerWidget = registerPlugin<PlannerWidgetPlugin>("PlannerWidget", {
  web: () => noop,
});
