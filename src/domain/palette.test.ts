import { describe, expect, it } from "vitest";
import { CATEGORY_COLORS, categoryColorFor, nearestCategoryColor, adjustForTheme, paletteFor } from "./palette";
import { THEME_LIST, THEMES } from "../theme/themes";
import { contrastRatio, inkOn, parseHex, rgbToHsl } from "../theme/contrast";

describe("the Sky subject palette", () => {
  it("has the eight design colours", () => {
    expect([...CATEGORY_COLORS]).toEqual([
      "#F2C879",
      "#8FCBFF",
      "#9FE0BC",
      "#C3B2FF",
      "#E8E58A",
      "#FFB86B",
      "#7BE0D6",
      "#F5A6DD",
    ]);
  });
  it("keeps palette colours unchanged", () => {
    for (const c of CATEGORY_COLORS) expect(nearestCategoryColor(c)).toBe(c);
  });
  it("maps old bright colours into the palette", () => {
    const old = ["#FF6B6B", "#FFD166", "#34D399", "#38BDF8", "#8B7CFF", "#F472B6", "#ffffff", "#000"];
    for (const c of old) expect(CATEGORY_COLORS).toContain(nearestCategoryColor(c) as never);
    expect(nearestCategoryColor("#FF6B6B")).toBe(nearestCategoryColor("#ff6b6b"));
  });
  it("falls back for invalid input", () => {
    expect(nearestCategoryColor("nope")).toBe(CATEGORY_COLORS[0]);
  });
});

describe("category colour rendering", () => {
  it("Sky styles paint the palette as-is", () => {
    expect(paletteFor("midnight", false)).toEqual([...CATEGORY_COLORS]);
    expect(categoryColorFor("#FF6B6B", "midnight", false)).toBe(nearestCategoryColor("#FF6B6B"));
    expect(new Set(paletteFor("midnight", false)).size).toBe(8);
  });

  it("legacy themes still re-light every colour for contrast", () => {
    for (const t of THEME_LIST) {
      for (const base of CATEGORY_COLORS) {
        const c = adjustForTheme(base, t.id);
        for (const bg of [t.tokens.surface, t.tokens.surface2, t.tokens.bg]) {
          expect(contrastRatio(c, bg), `${t.id} ${base}->${c} on ${bg}`).toBeGreaterThanOrEqual(t.id === "contrast" ? 7 : 4.5);
        }
        expect(contrastRatio(c, inkOn(c))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("legacy re-lighting preserves hue and keeps the eight colours distinct", () => {
    for (const t of THEME_LIST) {
      const out = paletteFor(t.id, true);
      expect(new Set(out).size).toBe(8);
      out.forEach((c, i) => {
        const [h0, s0] = rgbToHsl(parseHex(CATEGORY_COLORS[i])!);
        const [h1, s1] = rgbToHsl(parseHex(c)!);
        if (s0 > 0.05 && s1 > 0.05) {
          const d = Math.abs(h0 - h1);
          expect(Math.min(d, 360 - d)).toBeLessThan(8);
        }
      });
    }
  });

  it("light themes get darker colours, dark themes stay light", () => {
    const lum = (c: string) => rgbToHsl(parseHex(c)!)[2];
    expect(lum(adjustForTheme("#F2C879", "blue"))).toBeLessThan(lum("#F2C879"));
    expect(THEMES.blue.dark).toBe(false);
  });

  it("maps stored colours through the nearest palette entry first", () => {
    expect(categoryColorFor("#FF6B6B", "midnight", false)).toBe(nearestCategoryColor("#FF6B6B"));
    expect(categoryColorFor("#FF6B6B", "blue", true)).toBe(adjustForTheme(nearestCategoryColor("#FF6B6B"), "blue"));
  });
});
