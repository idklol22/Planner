import { CATEGORY_COLORS, paletteFor } from "../domain/palette";
import { setStyle, setTheme, useThemeState } from "../theme/store";
import { STYLE_LIST, type StyleDef } from "../theme/styles";
import { THEME_LIST, type ThemeDef } from "../theme/themes";

/** Small scene thumbnails (the same artwork LetCode uses for its theme dots). */
const SCENE_THUMB: Record<string, string> = {
  particles:
    "radial-gradient(circle,#000 25%,#cfd6e2 26%,#cfd6e2 40%,#0b1018 41%,#0b1018 55%,#8a96ab 56%)",
  smoke: "radial-gradient(circle at 30% 30%,#5a5a5c,#0a0a0a 70%)",
  clouds: "radial-gradient(circle at 70% 70%,#f1eddb 35%,#05060f 36%)",
  uzumaki: "repeating-radial-gradient(circle at 50% 50%,#ebe6da 0 1.5px,#23221e 1.5px 3px)",
};

function StylePreview({ s }: { s: StyleDef }) {
  return (
    <div className="theme-preview" style={{ background: s.preview }} aria-hidden="true">
      <div
        className="absolute inset-x-2 bottom-2 top-2 rounded-lg p-1.5"
        style={{ background: s.ui.panel, boxShadow: `inset 0 0 0 1px ${s.ui.panelBorder}` }}
      >
        <div className="h-1.5 w-10 rounded-full" style={{ background: s.ui.ink }} />
        <div className="mt-1 h-1 w-14 rounded-full" style={{ background: s.ui.sub }} />
        <div className="mt-1.5 flex items-center gap-1">
          {CATEGORY_COLORS.slice(0, 4).map((c) => (
            <span key={c} className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />
          ))}
          <span className="ml-auto h-3 w-6 rounded-full" style={{ background: s.ui.ink }} />
        </div>
      </div>
    </div>
  );
}

function LegacyPreview({ t }: { t: ThemeDef }) {
  const k = t.tokens;
  const dots = paletteFor(t.id).slice(0, 4);
  return (
    <div className="theme-preview" style={{ background: k.bg }} aria-hidden="true">
      <div
        className="absolute inset-x-2 bottom-2 top-2 rounded-lg p-1.5"
        style={{ background: k.surface, boxShadow: `inset 0 0 0 1px ${k.border}` }}
      >
        <div className="h-1.5 w-10 rounded-full" style={{ background: k.text }} />
        <div className="mt-1 h-1 w-14 rounded-full" style={{ background: k.textMuted }} />
        <div className="mt-1.5 flex items-center gap-1">
          {dots.map((c) => (
            <span key={c} className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />
          ))}
          <span className="ml-auto h-3 w-6 rounded-full" style={{ background: k.accent }} />
        </div>
      </div>
      {t.scene && (
        <span
          className="absolute right-2 top-2 h-4 w-4 rounded-full"
          style={{ background: SCENE_THUMB[t.scene], boxShadow: `0 0 0 1px ${k.borderStrong}` }}
        />
      )}
    </div>
  );
}

/** Settings: the six Sky styles first, then the legacy colour themes. */
export function ThemePicker() {
  const { theme, style } = useThemeState();
  return (
    <div>
      <div role="group" aria-label="Style" className="grid grid-cols-3 gap-2.5">
        {STYLE_LIST.map((s) => (
          <button
            key={s.id}
            type="button"
            className="ui-press theme-card"
            aria-pressed={style === s.id}
            onClick={() => setStyle(s.id)}
          >
            <StylePreview s={s} />
            <span className="px-0.5 text-[12px] font-semibold text-ink">{s.name}</span>
          </button>
        ))}
      </div>
      <div className="mt-5">
        <div className="sky-type text-muted">Legacy themes</div>
        <div
          role="group"
          aria-label="Legacy themes"
          className="mt-2 grid grid-cols-3 gap-2.5 sm:grid-cols-4"
        >
          {THEME_LIST.map((t) => (
            <button
              key={t.id}
              type="button"
              className="ui-press theme-card"
              aria-pressed={style === "legacy" && theme === t.id}
              onClick={() => setTheme(t.id)}
            >
              <LegacyPreview t={t} />
              <span className="px-0.5 text-[12px] font-semibold text-ink">{t.name}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
