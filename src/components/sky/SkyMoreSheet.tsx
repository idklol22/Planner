import type { ReactNode } from "react";
import { otherProfile, profileLabel, type SharedProfile } from "../../shared/model";
import { Archive, CalendarArrowUp, Layers, ListFilter, Palette, Repeat2, Settings, UsersRound } from "lucide-react";
import { CheckIcon, SkySheet } from "./SkyPrimitives";

export type SkyMenuPage = "subjects" | "habits" | "archive" | "settings";

function Row({
  label,
  hint,
  icon,
  onClick,
  trailing,
}: {
  label: string;
  hint?: string;
  icon?: ReactNode;
  onClick: () => void;
  trailing?: ReactNode;
}) {
  return (
    <button type="button" className="sky-more-row" onClick={onClick}>
      <span className="sky-more-icon" aria-hidden="true">{icon ?? <CalendarArrowUp size={17} />}</span>
      <span className="sky-more-text">
        <span>{label}</span>
        {hint ? <span className="sky-type sky-muted">{hint}</span> : null}
      </span>
      {trailing}
    </button>
  );
}

export function SkyMoreSheet({
  open,
  onClose,
  profile,
  self,
  onPage,
  onShared,
  onStyles,
  showCompleted,
  onShowCompleted,
  selected,
  today,
  onMoveUnfinished,
  reorder,
}: {
  open: boolean;
  onClose: () => void;
  profile: SharedProfile;
  self: SharedProfile;
  onPage: (page: SkyMenuPage) => void;
  onStyles: () => void;
  onShared: (profile: SharedProfile) => void;
  showCompleted: boolean;
  onShowCompleted: (value: boolean) => void;
  selected: string;
  today: string;
  onMoveUnfinished: (to: "today" | "tomorrow") => void;
  reorder: () => void;
}) {
  const other = otherProfile(self);
  const page = (p: SkyMenuPage) => {
    onClose();
    onPage(p);
  };
  return (
    <SkySheet open={open} onClose={onClose} label="More" title="MORE" className="sky-more-sheet">
      <div className="sky-more-list">
        <Row label="Subjects" hint="Rename, colour, privacy, archive" icon={<Layers size={17} />} onClick={() => page("subjects")} />
        <Row label="Habits" hint="Daily suggestions and schedules" icon={<Repeat2 size={17} />} onClick={() => page("habits")} />
        <Row label="Archive" hint="Restore or delete archived tasks" icon={<Archive size={17} />} onClick={() => page("archive")} />
        <Row label="Themes" hint="Choose a look for this device" icon={<Palette size={17} />} onClick={() => { onClose(); onStyles(); }} />
        <Row label="Settings" hint="Sync, health, notifications, widgets" icon={<Settings size={17} />} onClick={() => page("settings")} />
        <Row
          label={`View ${profileLabel(other)}’s day`}
          hint="Read-only shared planner"
          icon={<UsersRound size={17} />}
          onClick={() => {
            onClose();
            onShared(other);
          }}
        />
      </div>
      <div className="sky-type sky-muted" style={{ margin: "16px 4px 6px" }}>
        Day
      </div>
      <div className="sky-more-list">
        <button
          type="button"
          className="sky-more-row"
          aria-pressed={showCompleted}
          onClick={() => onShowCompleted(!showCompleted)}
        >
          <span className="sky-more-icon">
            <span className="sky-check" data-on={showCompleted} aria-hidden="true">
              {showCompleted ? <CheckIcon /> : null}
            </span>
          </span>
          <span className="sky-more-text">
            <span>Show completed</span>
            <span className="sky-type sky-muted">Completed rows stay in their subject</span>
          </span>
        </button>
        {selected < today ? (
          <Row
            label="Move unfinished to today"
            hint="From the selected day"
            onClick={() => {
              onClose();
              onMoveUnfinished("today");
            }}
          />
        ) : selected === today ? (
          <Row
            label="Move unfinished to tomorrow"
            hint="Today’s open tasks move one day forward"
            onClick={() => {
              onClose();
              onMoveUnfinished("tomorrow");
            }}
          />
        ) : null}
        <Row
          label="Reorder subjects" icon={<ListFilter size={17} />}
          hint="Drag or use the arrows in Subjects"
          onClick={() => {
            onClose();
            reorder();
          }}
        />
      </div>
      <div className="sky-type sky-muted" style={{ margin: "16px 4px 0" }}>
        This device is {profileLabel(profile)}
      </div>
    </SkySheet>
  );
}
