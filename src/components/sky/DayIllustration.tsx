import { isIllustratedStyle, type StyleKind } from "../../theme/styles";
import { CalendarScene } from "./CalendarScene";

/** Static thumbnails use the same scene and palette as the live calendar. */
export function DayIllustration({ style }: { style: StyleKind }) {
  return isIllustratedStyle(style) ? (
    <span className="day-art"><CalendarScene thumbnail style={style} date="" done={1} total={2} /></span>
  ) : null;
}
