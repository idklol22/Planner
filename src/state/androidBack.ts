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
      const action = backAction(latest.current.read());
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
