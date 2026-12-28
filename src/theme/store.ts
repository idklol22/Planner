import { Capacitor, registerPlugin } from "@capacitor/core";
import { useSyncExternalStore } from "react";
import { categoryColorFor } from "../domain/palette";
import { DEFAULT_STYLE, STYLE_IDS, STYLES, isStyleId, styleSky, type StyleId, type StyleKind } from "./styles";
import { DEFAULT_THEME, THEMES, isThemeId, type ThemeId } from "./themes";

/** Theme/style preferences, stored per device. Keys match the inline script in index.html. */
const THEME_KEY = "planner.theme";
const STYLE_KEY = "planner.style";
const glassKey = (id: ThemeId) => `planner.glass.${id}`;
const ANIM_KEY = "planner.anim";
/** Master switch: "1" lets legacy themes use glass tiles and animated scenes. Off by default. */
const FX_KEY = "planner.fx";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage blocked: the choice still applies for this session
  }
}

export function loadTheme(): ThemeId {
  const v = read(THEME_KEY);
  return isThemeId(v) ? v : DEFAULT_THEME;
}

export function loadStyle(): StyleKind {
  const v = read(STYLE_KEY);
  // "legacy" (the old colour themes) is no longer offered: a stored one falls back to the default.
  return isStyleId(v) ? v : DEFAULT_STYLE;
}

export function glassFor(id: ThemeId): boolean {
  if (id === "contrast") return false;
  const v = read(glassKey(id));
  return v === null ? THEMES[id].glass : v === "1";
}

/** Low-end devices and data-savers start with the background animation off. */
function lowEnd(): boolean {
  if (typeof navigator === "undefined") return false;
  const n = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  return (n.deviceMemory !== undefined && n.deviceMemory <= 2) || (n.hardwareConcurrency ?? 8) <= 2 || n.connection?.saveData === true;
}

export function animationOn(): boolean {
  const v = read(ANIM_KEY);
  return v === null ? !lowEnd() : v === "1";
}

export function fxOn(): boolean {
  return read(FX_KEY) === "1";
}

export interface ThemeState {
  theme: ThemeId;
  /** Structural style; legacy themes run through the "legacy" style. */
  style: StyleKind;
  /** Glass & animated backgrounds allowed (legacy style only; master switch, default off). */
  fx: boolean;
  glass: boolean;
  animation: boolean;
}

let state: ThemeState = { theme: DEFAULT_THEME, style: DEFAULT_STYLE, fx: false, glass: false, animation: false };
const listeners = new Set<() => void>();

function snapshot(): ThemeState {
  const theme = loadTheme();
  return { theme, style: loadStyle(), fx: fxOn(), glass: glassFor(theme), animation: animationOn() };
}

const nativeChrome = Capacitor.isNativePlatform() ? registerPlugin<{ apply(options: { color: string; dark: boolean }): Promise<void> }>("PlannerChrome") : null;

function applyToDom(s: ThemeState) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const def = THEMES[s.theme];
  const legacy = s.style === "legacy";
  root.dataset.theme = s.theme;
  root.dataset.style = s.style;
  root.dataset.fx = s.fx ? "1" : "0";
  root.dataset.scene = legacy && s.fx && def.scene && s.theme !== "contrast" ? "1" : "0";
  root.dataset.layout = legacy && s.fx && s.glass ? "tiles" : "flat";
  root.dataset.sky = styleSky(s.style);
  const color = s.style === "legacy" ? def.tokens.bg : STYLES[s.style].ui.frame;
  const dark = s.style === "legacy" ? def.dark : STYLES[s.style].dark;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color);
  if (nativeChrome) {
    void nativeChrome.apply({ color, dark }).catch(() => { /* Older native shells only support web colours. */ });
  }
}

function commit(next: ThemeState) {
  state = next;
  applyToDom(state);
  listeners.forEach((l) => l());
}

export function initTheme() {
  commit(snapshot());
}

/** Selecting one of the Sky styles. */
export function setStyle(id: StyleId) {
  write(STYLE_KEY, id);
  commit(snapshot());
}

/** Selecting one of the legacy colour themes (forces the legacy structural style). */
export function setTheme(id: ThemeId) {
  write(THEME_KEY, id);
  write(STYLE_KEY, "legacy");
  commit(snapshot());
}

/** The style button: tap cycles the Sky styles. */
export function cycleStyle() {
  const current = state.style;
  const order: readonly StyleId[] = Capacitor.getPlatform() === "android"
    ? ["rooftop", "sprout", ...STYLE_IDS.filter(id => id !== "rooftop" && id !== "sprout")]
    : STYLE_IDS;
  const index = isStyleId(current) ? order.indexOf(current) : -1;
  setStyle(order[(index + 1) % order.length]);
}

export function setFx(on: boolean) {
  write(FX_KEY, on ? "1" : "0");
  commit(snapshot());
}
export function setGlass(on: boolean) {
  write(glassKey(state.theme), on ? "1" : "0");
  commit(snapshot());
}
export function setAnimation(on: boolean) {
  write(ANIM_KEY, on ? "1" : "0");
  commit(snapshot());
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useThemeState(): ThemeState {
  return useSyncExternalStore(subscribe, () => state, () => state);
}

/** The colour a stored category colour is drawn in under the current style.
 *  Sky styles paint the design palette as-is; legacy themes re-light for contrast.
 *  Not reactive by itself: shell components subscribe with useThemeState(). */
export function catColor(color: string): string {
  return categoryColorFor(color, state.theme, state.style === "legacy");
}

/** Same, as a hook. */
export function useCategoryColor(): (color: string) => string {
  const { theme, style } = useThemeState();
  return (color: string) => categoryColorFor(color, theme, style === "legacy");
}

initTheme();
