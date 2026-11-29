import { PlannerWidget } from "../../plugins/planner-widget";
import { widgetSnapshotJSON, type WidgetSnapshot } from "../../shared/widget";

/** The single place that serialises and pushes a bridge snapshot. JSON is
 *  capped under the native bridge's 32 KB limit; a rejection is a quiet
 *  warning, never a claimed success. */
export function pushWidgetSnapshot(snapshot: WidgetSnapshot): void {
  const json = widgetSnapshotJSON(snapshot);
  void Promise.resolve(PlannerWidget.update({ snapshot: json })).catch((cause) => {
    console.warn("Planner widget was not updated (the bridge rejected the snapshot).", cause);
  });
}
