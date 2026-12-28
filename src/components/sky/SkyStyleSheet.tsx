import { DayIllustration } from "./DayIllustration";
import { setStyle, useThemeState } from "../../theme/store";
import { STYLE_LIST } from "../../theme/styles";
import { SkySheet } from "./SkyPrimitives";

/** The style sheet: all Sky styles. */
export function SkyStyleSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { style } = useThemeState();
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
              <DayIllustration style={s.id} />
            </span>
            <span className="sky-type">{s.name}</span>
          </button>
        ))}
      </div>
    </SkySheet>
  );
}
