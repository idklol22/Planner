import { describe, expect, it } from "vitest";
import indexHtml from "../../index.html?raw";
import { contrastRatio, inkOn, parseHex } from "./contrast";
import { DEFAULT_STYLE, STYLE_IDS, STYLE_LIST, STYLES, styleCss, type StyleDef } from "./styles";

describe("Sky styles", () => {
  it("has the original and illustrated styles", () => {
    expect([...STYLE_IDS]).toEqual(["morning", "noon", "dusk", "night", "paper", "glyph", "sprout", "rooftop"]);
    expect(DEFAULT_STYLE).toBe("rooftop");
    expect(indexHtml).toContain(`st = "${DEFAULT_STYLE}"`);
    expect(indexHtml).toContain(`name="theme-color" content="${STYLES[DEFAULT_STYLE].ui.frame}"`);
  });

  it("styles.css is in sync with styles.ts (run: node scripts/gen-style-css.ts)", async () => {
    const { readFileSync } = await import(/* @vite-ignore */ "node:" + "fs");
    const css = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
    expect(css.split("\r\n").join("\n")).toBe(styleCss());
  });

  it("index.html's pre-paint script knows every style", () => {
    const list = (name: string): string[] => {
      const start = indexHtml.indexOf(`var ${name} = [`) + `var ${name} = `.length;
      return JSON.parse(indexHtml.slice(start, indexHtml.indexOf("]", start) + 1));
    };
    expect(list("STYLES")).toEqual([...STYLE_IDS, "legacy"]);
    expect(list("SKY")).toEqual(STYLE_LIST.filter((s) => s.sky).map((s) => s.id));
  });

  it("keeps the structural roles complete", () => {
    for (const s of STYLE_LIST) {
      expect(indexHtml).toContain(`${s.id}: "${s.ui.frame}"`);
      expect(contrastRatio(s.ui.frame, s.ui.ink), s.id).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(s.ui.frame, s.ui.sub), s.id).toBeGreaterThanOrEqual(4.5);
      expect(s.ui.windowRadius, s.id).toBe("28px");
      expect(s.ui.panelRadius, s.id).toBe("22px");
      expect(s.ui.row, s.id).toBe("46px");
      expect(s.ui.gap, s.id).toBe("12px");
      expect(s.ui.panel, s.id).toBeTruthy();
      expect(s.ui.ink, s.id).toBeTruthy();
      expect(s.ui.sub, s.id).toBeTruthy();
      expect(s.ui.reader, s.id).toBeTruthy();
    }
    expect(STYLE_LIST.filter((s) => s.dark)).toHaveLength(5);
    expect(STYLES.paper.dark).toBe(false);
  });
});

function check(s: StyleDef, a: keyof StyleDef["tokens"], b: keyof StyleDef["tokens"], min: number) {
  const r = contrastRatio(s.tokens[a], s.tokens[b]);
  expect(r, `${s.id}: ${a} on ${b} = ${r.toFixed(2)} (need ${min})`).toBeGreaterThanOrEqual(min);
}

describe.each(STYLE_LIST.map((s) => [s.id, s] as const))("%s readability", (_id, s) => {
  it("uses opaque hex for every tested token", () => {
    for (const k of ["bg", "surface", "surface2", "surfaceRaised", "borderStrong", "text", "textMuted", "textFaint", "accent", "accentContrast", "focus", "danger", "success", "warning", "sat", "sun", "flower"] as const) {
      expect(parseHex(s.tokens[k]), `${s.id}.${k}`).not.toBeNull();
    }
  });
  it("text >= 7:1 on bg and surfaces", () => {
    check(s, "text", "bg", 7);
    check(s, "text", "surface", 7);
    check(s, "text", "surface2", 7);
    check(s, "text", "surfaceRaised", 7);
  });
  it("muted text >= 4.5:1 on bg and surfaces", () => {
    check(s, "textMuted", "bg", 4.5);
    check(s, "textMuted", "surface", 4.5);
    check(s, "textMuted", "surface2", 4.5);
    check(s, "textMuted", "surfaceRaised", 4.5);
  });
  it("faint text >= 3:1 on bg and surfaces", () => {
    check(s, "textFaint", "bg", 3);
    check(s, "textFaint", "surface", 3);
    check(s, "textFaint", "surface2", 3);
  });
  it("accent-contrast on accent >= 4.5:1, accent itself >= 3:1 on surface", () => {
    check(s, "accentContrast", "accent", 4.5);
    check(s, "accent", "surface", 3);
  });
  it("strong border, focus, danger, success and warning are readable", () => {
    check(s, "borderStrong", "surface", 3);
    check(s, "borderStrong", "surface2", 3);
    check(s, "focus", "bg", 3);
    check(s, "focus", "surface", 3);
    check(s, "danger", "surface", 4.5);
    check(s, "success", "surface", 4.5);
    check(s, "warning", "surface", 4.5);
  });
  it("weekend colours are readable and the flower blob stays quiet", () => {
    check(s, "sat", "surface", 4.5);
    check(s, "sun", "surface", 4.5);
    const r = contrastRatio(s.tokens.flower, s.tokens.surface);
    expect(r).toBeGreaterThanOrEqual(1.2);
    expect(r).toBeLessThanOrEqual(4);
    check(s, "text", "flower", 4.5);
  });
  it("danger is not confused with the accent", () => {
    expect(s.tokens.danger.toLowerCase()).not.toBe(s.tokens.accent.toLowerCase());
  });
});

describe("inkOn", () => {
  it("always gives >= 4.5:1", () => {
    for (let r = 0; r < 256; r += 51) for (let g = 0; g < 256; g += 51) for (let b = 0; b < 256; b += 51) {
      const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
      expect(contrastRatio(hex, inkOn(hex))).toBeGreaterThanOrEqual(4.5);
    }
  });
});
