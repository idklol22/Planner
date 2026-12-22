import type { ReactNode } from "react";
import { otherProfile, profileLabel, type SharedProfile } from "../../shared/model";
import { CheckIcon, SkySheet, MoreIcon, PixelIcon, subjectIcon } from "./SkyPrimitives";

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
      <span className="sky-more-icon">{icon ?? <MoreIcon size={16} />}</span>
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
        <Row label="Subjects" hint="Rename, colour, privacy, archive" icon={<PixelIcon path={subjectIcon(null, 1)} size={17} />} onClick={() => page("subjects")} />
        <Row label="Habits" hint="Daily suggestions and schedules" icon={<PixelIcon path={subjectIcon(null, 5)} size={17} />} onClick={() => page("habits")} />
        <Row label="Archive" hint="Restore or delete archived tasks" icon={<PixelIcon path={subjectIcon(null, 2)} size={17} />} onClick={() => page("archive")} />
        <Row label="Settings" hint="Sync, health, notifications, widgets" icon={<MoreIcon size={16} />} onClick={() => page("settings")} />
        <Row
          label={`View ${profileLabel(other)}’s day`}
          hint="Read-only shared planner"
          icon={<PixelIcon path={subjectIcon(null, 3)} size={17} />}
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
        {selected !== today ? (
          <Row
            label="Move unfinished to today"
            hint="Only from an earlier day"
            onClick={() => {
              onClose();
              onMoveUnfinished("today");
            }}
          />
        ) : (
          <Row
            label="Move unfinished to tomorrow"
            hint="Today’s open tasks move one day forward"
            onClick={() => {
              onClose();
              onMoveUnfinished("tomorrow");
            }}
          />
        )}
        <Row
          label="Reorder subjects"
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
