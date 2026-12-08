/** A tiny pub/sub so the one existing partner poll (WidgetRunner's 60 s feed
 *  and SharedView's own load) can feed the notification logic without a second
 *  polling loop. */

import type { SharedViewData } from "../shared/model";
import { notifyNow } from "./clock";

type Listener = (view: SharedViewData, at: Date) => void;
const listeners = new Set<Listener>();

/** Called by whoever just fetched the other profile's shared view. */
export function publishPartnerView(view: SharedViewData, at: Date = notifyNow()): void {
  for (const listener of [...listeners]) {
    try {
      listener(view, at);
    } catch {
      // one bad subscriber must not stop the widget push that called us
    }
  }
}

export function subscribePartnerView(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
