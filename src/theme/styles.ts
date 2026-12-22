import type { ThemeTokens } from "./themes";

/** The six structural styles from the Sky design. Kept separate from the 15 colour themes:
 *  `data-theme` still carries a colour theme, `data-style` carries these (or "legacy"). */
export const STYLE_IDS = ["morning", "noon", "dusk", "night", "paper", "glyph"] as const;
export type StyleId = (typeof STYLE_IDS)[number];
export type StyleKind = StyleId | "legacy";
export const DEFAULT_STYLE: StyleId = "morning";

/** Layout roles used only by the new planner surfaces. Colour roles stay in ThemeTokens. */
export interface UiTokens {
  frame: string;
  panel: string;
  panelBorder: string;
  ink: string;
  sub: string;
  line: string;
  on: string;
  reader: string;
  window: string;
  windowRadius: string;
  panelRadius: string;
  row: string;
  gap: string;
  sky: string;
}

export interface StyleDef {
  id: StyleId;
  name: string;
  dark: boolean;
  /** Sky image key, or null for the two patterned styles. */
  sky: Exclude<StyleId, "paper" | "glyph"> | null;
  /** Picker preview (matches the prototype's cards). */
  preview: string;
  tokens: ThemeTokens;
  ui: UiTokens;
}

const DARK_UI: Omit<UiTokens, "window" | "sky"> = {
  frame: "#000000",
  panel: "rgba(18,26,32,.68)",
  panelBorder: "rgba(255,255,255,.18)",
  ink: "#F6F4EE",
  sub: "#C3C8CB",
  line: "rgba(255,255,255,.18)",
  on: "#0B0B0C",
  reader: "rgba(10,13,18,.95)",
  windowRadius: "28px",
  panelRadius: "22px",
  row: "46px",
  gap: "12px",
};

/** The four sky styles share the prototype's dark panel palette. */
const DARK_TOKENS: ThemeTokens = {
  bg: "#050506",
  surface: "#121A20",
  surface2: "#161E24",
  surfaceRaised: "#1B242B",
  border: "rgba(255,255,255,0.16)",
  borderStrong: "#8A939A",
  text: "#F2F2F0",
  textMuted: "#A9ADB3",
  textFaint: "#7D8288",
  accent: "#F2F2F0",
  accentContrast: "#0B0B0C",
  focus: "#8FA8FF",
  danger: "#E0A08F",
  success: "#9FE0BC",
  warning: "#F2C879",
  selection: "rgba(242,242,240,0.24)",
  scrim: "rgba(0,0,0,0.92)",
  shadow: "0 18px 50px rgba(0,0,0,0.35)",
  sat: "#8FCBFF",
  sun: "#F5A6DD",
  flower: "#2A3138",
};

const PAPER_TOKENS: ThemeTokens = {
  bg: "#E4E4E2",
  surface: "#FFFFFF",
  surface2: "#F7F7F5",
  surfaceRaised: "#FFFFFF",
  border: "#B9B9BD",
  borderStrong: "#6B6B70",
  text: "#0B0B0C",
  textMuted: "#5B5B5E",
  textFaint: "#6F6F73",
  accent: "#0B0B0C",
  accentContrast: "#FFFFFF",
  focus: "#1D5FE0",
  danger: "#8A4B12",
  success: "#2F6B4F",
  warning: "#8A5A00",
  selection: "rgba(11,11,12,0.18)",
  scrim: "rgba(228,228,226,0.92)",
  shadow: "0 18px 50px rgba(0,0,0,0.12)",
  sat: "#1F56A8",
  sun: "#A02A58",
  flower: "#D8D8D5",
};

const GLYPH_TOKENS: ThemeTokens = {
  bg: "#050506",
  surface: "#111113",
  surface2: "#161618",
  surfaceRaised: "#1C1C1F",
  border: "#3A3A3F",
  borderStrong: "#8A8A90",
  text: "#F2F2F0",
  textMuted: "#A8A8AD",
  textFaint: "#7C7C82",
  accent: "#F2F2F0",
  accentContrast: "#0B0B0C",
  focus: "#8FA8FF",
  danger: "#E0A08F",
  success: "#9FE0BC",
  warning: "#F2C879",
  selection: "rgba(242,242,240,0.22)",
  scrim: "rgba(5,5,6,0.92)",
  shadow: "0 18px 50px rgba(0,0,0,0.4)",
  sat: "#8FCBFF",
  sun: "#F5A6DD",
  flower: "#2C2C31",
};

function darkStyle(id: StyleId, name: string, window: string, sky: UiTokens["sky"], preview: string): StyleDef {
  return {
    id,
    name,
    dark: true,
    sky: id === "paper" || id === "glyph" ? null : (id as "morning" | "noon" | "dusk" | "night"),
    preview,
    tokens: DARK_TOKENS,
    ui: { ...DARK_UI, window, sky },
  };
}

export const STYLES: Record<StyleId, StyleDef> = {
  morning: darkStyle(
    "morning",
    "Morning",
    "linear-gradient(160deg,#7E969E,#B0BEBC 55%,#F0DCB0)",
    "morning",
    "linear-gradient(160deg,#7E969E,#B0BEBC 55%,#F0DCB0)",
  ),
  noon: darkStyle(
    "noon",
    "Noon",
    "linear-gradient(160deg,#568AB8,#A0C4D6 55%,#F6F4EA)",
    "noon",
    "linear-gradient(160deg,#568AB8,#A0C4D6 55%,#F6F4EA)",
  ),
  dusk: darkStyle(
    "dusk",
    "Dusk",
    "linear-gradient(160deg,#484670,#D68E78 60%,#F8BC80)",
    "dusk",
    "linear-gradient(160deg,#484670,#D68E78 60%,#F8BC80)",
  ),
  night: darkStyle(
    "night",
    "Night",
    "linear-gradient(160deg,#0A0E1E,#222E48 60%,#687690)",
    "night",
    "linear-gradient(160deg,#0A0E1E,#222E48 60%,#687690)",
  ),
  paper: {
    id: "paper",
    name: "Paper",
    dark: false,
    sky: null,
    preview: "radial-gradient(circle,#8A8A8E 1px,transparent 1.5px) 0 0/8px 8px #E4E4E2",
    tokens: PAPER_TOKENS,
    ui: {
      frame: "#000000",
      panel: "#FFFFFF",
      panelBorder: "#B9B9BD",
      ink: "#0B0B0C",
      sub: "#5B5B5E",
      line: "#B9B9BD",
      on: "#FFFFFF",
      reader: "#FFFFFF",
      window: "radial-gradient(circle,#BDBDBA 1px,transparent 1.4px) 0 0/12px 12px #E4E4E2",
      windowRadius: "28px",
      panelRadius: "22px",
      row: "46px",
      gap: "12px",
      sky: "none",
    },
  },
  glyph: {
    id: "glyph",
    name: "Glyph",
    dark: true,
    sky: null,
    preview: "radial-gradient(circle,#66666C 1px,transparent 1.5px) 0 0/8px 8px #0B0B0C",
    tokens: GLYPH_TOKENS,
    ui: {
      frame: "#000000",
      panel: "#111113",
      panelBorder: "#3A3A3F",
      ink: "#F2F2F0",
      sub: "#A8A8AD",
      line: "#3A3A3F",
      on: "#0B0B0C",
      reader: "#0B0B0C",
      window: "radial-gradient(circle,#2C2C31 1px,transparent 1.4px) 0 0/12px 12px #050506",
      windowRadius: "28px",
      panelRadius: "22px",
      row: "46px",
      gap: "12px",
      sky: "none",
    },
  },
};

export const STYLE_LIST: StyleDef[] = STYLE_IDS.map((id) => STYLES[id]);

export function isStyleId(v: unknown): v is StyleId {
  return typeof v === "string" && (STYLE_IDS as readonly string[]).includes(v);
}

export function isStyleKind(v: unknown): v is StyleKind {
  return v === "legacy" || isStyleId(v);
}

export function styleSky(id: StyleKind): string {
  return id === "legacy" ? "none" : STYLES[id].ui.sky;
}

// ── CSS generation (scripts/gen-style-css.ts writes src/theme/styles.css) ─────────────────────────

const THEME_VAR_NAMES: Record<keyof ThemeTokens, string> = {
  bg: "--bg",
  surface: "--surface",
  surface2: "--surface-2",
  surfaceRaised: "--surface-raised",
  border: "--border",
  borderStrong: "--border-strong",
  text: "--text",
  textMuted: "--text-muted",
  textFaint: "--text-faint",
  accent: "--accent",
  accentContrast: "--accent-contrast",
  focus: "--focus",
  danger: "--danger",
  success: "--success",
  warning: "--warning",
  selection: "--selection",
  scrim: "--scrim",
  shadow: "--shadow",
  sat: "--sat",
  sun: "--sun",
  flower: "--flower",
};

const UI_VAR_NAMES: Record<keyof UiTokens, string> = {
  frame: "--ui-frame",
  panel: "--ui-panel",
  panelBorder: "--ui-panel-border",
  ink: "--ui-ink",
  sub: "--ui-sub",
  line: "--ui-line",
  on: "--ui-on",
  reader: "--ui-reader",
  window: "--ui-window",
  windowRadius: "--ui-window-radius",
  panelRadius: "--ui-panel-radius",
  row: "--ui-row",
  gap: "--ui-gap",
  sky: "--ui-sky",
};

export function styleCss(): string {
  const blocks = STYLE_LIST.map((style) => {
    const lines = [
      ...(Object.keys(THEME_VAR_NAMES) as (keyof ThemeTokens)[]).map((k) => `  ${THEME_VAR_NAMES[k]}: ${style.tokens[k]};`),
      ...(Object.keys(UI_VAR_NAMES) as (keyof UiTokens)[]).map((k) => `  ${UI_VAR_NAMES[k]}: ${style.ui[k]};`),
      "  --focus-width: 2px;",
      `  color-scheme: ${style.dark ? "dark" : "light"};`,
    ];
    return `html[data-style="${style.id}"] {\n${lines.join("\n")}\n}`;
  });
  return `/* GENERATED by scripts/gen-style-css.ts from src/theme/styles.ts. Do not edit by hand. */
${blocks.join("\n")}
html[data-style="legacy"] {
  --ui-frame: #000000;
  --ui-panel: color-mix(in srgb, var(--surface) 68%, transparent);
  --ui-panel-border: color-mix(in srgb, var(--text) 18%, transparent);
  --ui-ink: var(--text);
  --ui-sub: var(--text-muted);
  --ui-line: var(--border);
  --ui-on: var(--accent-contrast);
  --ui-reader: var(--surface);
  --ui-window: var(--bg);
  --ui-window-radius: 28px;
  --ui-panel-radius: 22px;
  --ui-row: 46px;
  --ui-gap: 12px;
  --ui-sky: none;
}
html[data-style]:not([data-style="legacy"])::before {
  background: #000000;
}
html[data-style]:not([data-style="legacy"]) body::before {
  display: none;
}
html[data-style]:not([data-style="legacy"]) #scene,
html[data-style]:not([data-style="legacy"]) #scene-dim {
  display: none;
}
`;
}
