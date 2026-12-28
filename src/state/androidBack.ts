import { useEffect, useRef } from "react";
import { App } from "@capacitor/app";
import { Capacitor } from "@capacitor/core";
import { backAction } from "../lib/androidBack";

/** Without a listener Back does nothing on any screen that has no web history.
 *  Overlays already close on Escape, so Back reuses that path. */
export function useAndroidBack(
  read: () => { overlay: boolean; viewingOther: boolean },
  showSelf: () => void,
): void {
  const latest = useRef({ read, showSelf });
  latest.current = { read, showSelf };
  useEffect(() => {
    if (Capacitor.getPlatform() !== "android") return;
    const handle = App.addListener("backButton", () => {
      const state = latest.current.read();
      if (!state.overlay) {
        const composer = document.activeElement?.closest("[data-sky-task-composer], [data-sky-entry]");
        if (composer && document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
          return;
        }
        const expanded = document.querySelector<HTMLButtonElement>('[data-calendar-toggle][aria-expanded="true"]');
        if (expanded) {
          expanded.click();
          return;
        }
      }
      const action = backAction(state);
      if (action === "self") latest.current.showSelf();
      else if (action === "minimize") void App.minimizeApp();
      else {
        const target = document.activeElement ?? document.body;
        target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      }
    });
    return () => {
      void handle.then((h) => h.remove()).catch(() => {});
    };
  }, []);
}
