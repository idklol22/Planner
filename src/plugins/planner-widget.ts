import { registerPlugin } from "@capacitor/core";

export interface PlannerWidgetPlugin {
  update(options: { snapshot: string }): Promise<void>;
}

/** Web builds are a no-op; the Android bridge is registered natively. */
const noop: PlannerWidgetPlugin = {
  async update() {
    /* no native widget outside Capacitor Android */
  },
};

export const PlannerWidget = registerPlugin<PlannerWidgetPlugin>("PlannerWidget", {
  web: () => noop,
});
