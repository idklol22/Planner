import { DayIllustration } from "./sky/DayIllustration";
import { CATEGORY_COLORS } from "../domain/palette";
import { setStyle, useThemeState } from "../theme/store";
import { STYLE_LIST, type StyleDef } from "../theme/styles";

function StylePreview({ s }: { s: StyleDef }) {
  if (s.id === "sprout" || s.id === "rooftop") return <div className="theme-preview" style={{ background: s.preview }}><DayIllustration style={s.id} /></div>;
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

/** Settings: all Sky styles. */
export function ThemePicker() {
  const { style } = useThemeState();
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
    </div>
  );
}
