import { useThemeState } from "../../theme/store";
import { isIllustratedStyle } from "../../theme/styles";
import { CalendarDays, NotebookPen, CalendarCheck, Plus } from "lucide-react";

type DockProps = { onToggle: () => void } & (
  { active: "planner"; onToday: () => void; onAdd: () => void } | { active: "notes" }
);

export function SkyDock(props: DockProps) {
  const { style } = useThemeState();
  const planner = props.active === "planner";
  const illustrated = planner && isIllustratedStyle(style);
  const iconSize = illustrated ? 21 : 18;
  return (
    <nav className="sky-dock" aria-label="Planner shortcuts">
      {planner && <>
        <button type="button" onClick={props.onToday} aria-label="Go to today">
          <CalendarCheck aria-hidden="true" size={iconSize} />Today
        </button>
        <button type="button" className="dock-add" onClick={props.onAdd} aria-label="New task in Inbox">
          <Plus aria-hidden="true" size={illustrated ? 25 : 19} />{!illustrated && "New task"}
        </button>
      </>}
      <button type="button" onClick={props.onToggle} aria-label={planner ? "Open notes" : "Open planner"}>
        {planner ? <NotebookPen aria-hidden="true" size={iconSize} /> : <CalendarDays aria-hidden="true" size={18} />}
        {planner ? "Notes" : "Planner"}
      </button>
    </nav>
  );
}
