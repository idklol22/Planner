import { registerPlugin } from "@capacitor/core";

export interface PlannerWidgetPlugin {
  /** Native bridges take the canonical JSON string; an object is also accepted
   *  so callers can pass an already-built snapshot. */
  update(options: { snapshot: string | Record<string, unknown> }): Promise<void>;
}

/** Web builds are a no-op; both native bridges register the plugin. */
const noop: PlannerWidgetPlugin = {
  async update() {
    /* no native widget host in a browser build */
  },
};

export const PlannerWidget = registerPlugin<PlannerWidgetPlugin>("PlannerWidget", {
  web: () => noop,
});
