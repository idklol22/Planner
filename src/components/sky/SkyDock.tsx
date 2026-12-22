import { NoteIcon, PlannerIcon } from "./SkyPrimitives";

export function SkyDock({
  active,
  onToggle,
}: {
  active: "planner" | "notes";
  onToggle: () => void;
}) {
  const notes = active === "planner";
  return (
    <div className="sky-dock">
      <button type="button" onClick={onToggle} aria-label={notes ? "Open notes" : "Open planner"}>
        {notes ? <NoteIcon /> : <PlannerIcon />}
        {notes ? "Notes" : "Planner"}
      </button>
    </div>
  );
}
