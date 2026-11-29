import { describe, expect, it } from "vitest";
import { parseHex } from "./contrast";
import { DEFAULT_THEME, THEMES, WIDGET_THEME_TOKENS } from "./themes";
import widgetBuilder from "../lib/widget.ts?raw";
import widgetContract from "../../docs/WIDGET-CONTRACT.md?raw";
import themeTokensDoc from "../../docs/THEME-TOKENS.md?raw";

const FIELDS = Object.entries(WIDGET_THEME_TOKENS);

describe("widget theme tokens", () => {
  it("maps every widget field to an opaque role colour in every theme", () => {
    expect(FIELDS.map(([field]) => field)).toEqual([
      "bg",
      "surface",
      "text",
      "muted",
      "faint",
      "accent",
      "accentContrast",
    ]);
    for (const theme of Object.values(THEMES)) {
      for (const [, token] of FIELDS) {
        expect(parseHex(theme.tokens[token]), `${theme.id}.${token}`).not.toBeNull();
      }
    }
  });

  it("matches the app's widget builder field by field", () => {
    for (const [field, token] of FIELDS) {
      expect(widgetBuilder, `${field} -> ${token}`).toContain(`${field}: themeTokens.${token}`);
    }
    expect(widgetBuilder).toContain("dark,");
  });

  it("is documented in both the theme guide and the widget contract", () => {
    for (const [field, token] of FIELDS) {
      expect(themeTokensDoc, `${field} -> ${token}`).toContain(`| \`${field}\` | \`${token}\` |`);
    }
    expect(themeTokensDoc).toContain("ThemeDef.dark");
    expect(widgetContract).toContain("docs/THEME-TOKENS.md");
    expect(widgetContract).toContain("accentContrast: string, dark: boolean");
  });

  it("keeps the default theme usable as a native fallback", () => {
    expect(DEFAULT_THEME).toBe("wabi");
    expect(THEMES[DEFAULT_THEME].tokens.accent).toBe("#6df0a0");
  });
});
