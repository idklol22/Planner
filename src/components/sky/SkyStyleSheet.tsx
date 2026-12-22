import { setStyle, setTheme, useThemeState } from "../../theme/store";
import { STYLE_LIST } from "../../theme/styles";
import { THEME_LIST } from "../../theme/themes";
import { SkySheet } from "./SkyPrimitives";

/** The style sheet: six Sky styles, then the 15 legacy colour themes. */
export function SkyStyleSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { style, theme } = useThemeState();
  return (
    <SkySheet open={open} onClose={onClose} label="Style" title="STYLE" className="sky-style-sheet">
      <div className="sky-style-grid">
        {STYLE_LIST.map((s) => (
          <button
            key={s.id}
            type="button"
            className="sky-style-card"
            aria-pressed={style === s.id}
            onClick={() => setStyle(s.id)}
          >
            <span className="sky-style-preview" style={{ background: s.preview }}>
            </span>
            <span className="sky-type">{s.name}</span>
          </button>
        ))}
      </div>
      <div className="sky-type sky-muted" style={{ margin: "20px 0 8px" }}>
        Legacy themes
      </div>
      <div className="sky-legacy-grid">
        {THEME_LIST.map((t) => (
          <button
            key={t.id}
            type="button"
            className="sky-legacy-card"
            aria-pressed={style === "legacy" && theme === t.id}
            onClick={() => setTheme(t.id)}
          >
            <span
              className="sky-legacy-preview"
              style={{ background: t.tokens.bg, borderColor: t.tokens.border }}
            >
              <span style={{ background: t.tokens.surface }}>
                <i style={{ background: t.tokens.text }} />
                <i style={{ background: t.tokens.accent }} />
              </span>
            </span>
            <span className="sky-type">{t.name}</span>
          </button>
        ))}
      </div>
    </SkySheet>
  );
}
