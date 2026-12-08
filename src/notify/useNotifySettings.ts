import { useCallback, useEffect, useState } from "react";
import { loadNotifySettings, saveNotifySettings, type NotifySettings } from "./settings";

const EVENT = "planner:notify-settings";

/** Settings state shared by every component in the page: a save anywhere
 *  re-renders every subscriber (the notification hook and the Settings card). */
export function useNotifySettings(): [NotifySettings, (patch: Partial<NotifySettings>) => void] {
  const [settings, setSettings] = useState<NotifySettings>(loadNotifySettings);
  useEffect(() => {
    const onChange = () => setSettings(loadNotifySettings());
    window.addEventListener(EVENT, onChange);
    return () => window.removeEventListener(EVENT, onChange);
  }, []);
  const update = useCallback((patch: Partial<NotifySettings>) => {
    saveNotifySettings({ ...loadNotifySettings(), ...patch });
    window.dispatchEvent(new Event(EVENT));
  }, []);
  return [settings, update];
}
