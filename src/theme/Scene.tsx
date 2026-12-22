import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { useReducedMotion } from "../lib/motion";
import { startScene, trackTouchGate, type SceneHandle } from "./scenes";
import { useThemeState } from "./store";
import { THEMES } from "./themes";

/** The fixed canvas behind the app for scene themes. Renders nothing for the others (and for high contrast). */
export function Scene() {
  const { theme, style, animation, fx } = useThemeState();
  const reduced = useReducedMotion();
  const kind = style !== "legacy" || !fx || theme === "contrast" ? undefined : THEMES[theme].scene;
  const ref = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<SceneHandle | null>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !kind) return;
    // `animation` is the user's setting; the OS setting is applied through
    // setReduced so a change while the app is open stops/restarts the rAF loop
    // without tearing down the canvas.
    const handle = startScene(kind, cv, { animate: animation });
    handleRef.current = handle;
    handle.setReduced(reduced);
    let timer = 0;
    const onResize = () => {
      clearTimeout(timer);
      timer = window.setTimeout(() => handle.resize(), 150);
    };
    window.addEventListener("resize", onResize);
    // Frames go to the finger first: no scene drawing while touching, nor for a moment after.
    const untrack = trackTouchGate();
    return () => {
      untrack();
      clearTimeout(timer);
      window.removeEventListener("resize", onResize);
      handle.stop();
      if (handleRef.current === handle) handleRef.current = null;
    };
    // `reduced` is handled by the effect below, not by rebuilding the scene.
  }, [kind, animation]);
  useEffect(() => {
    handleRef.current?.setReduced(reduced);
  }, [reduced]);
  if (!kind) return null;
  // Portalled to <body> so it sits behind #root (z-index 1) rather than inside its stacking context.
  return createPortal(
    <>
      <canvas key={kind} ref={ref} id="scene" aria-hidden="true" data-scene={kind} />
      <div id="scene-dim" aria-hidden="true" />
    </>,
    document.body,
  );
}
