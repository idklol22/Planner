import { useState } from "react";
import { addDays, formatDayTitle } from "../../domain/dates";
import { SkyCalendar, useCalendarGesture } from "./SkyCalendar";
import { groupsForCategory } from "../../domain/goals";
import { activeCategories, tasksForDay } from "../../domain/tasks";
import { useStore } from "../../state/store";
import { useToast } from "../../state/toast";
import { CalendarIcon, SkySheet } from "./SkyPrimitives";

function MoveCalendar({ date, today, onMove }: { date: string; today: string; onMove: (date: string) => void }) {
  const { data } = useStore();
  const [month, setMonth] = useState(date);
  const gesture = useCalendarGesture({ selected: month, folded: false, onSelect: setMonth });
  return (
    <div {...gesture.handlers} className="sky-move-calendar" role="group" aria-label="Choose a date">
      <SkyCalendar tasks={data.tasks} selected={month} taskDate={date} today={today}
        folded={false} onSelect={onMove} gesture={gesture} />
    </div>
  );
}

export function SkyMoveSheet({
  taskId,
  today,
  onClose,
}: {
  taskId: string | null;
  today: string;
  onClose: () => void;
}) {
  const { data, actions } = useStore();
  const toast = useToast();
  const task = taskId ? data.tasks.find((t) => t.id === taskId && !t.deletedAt && !t.archivedAt) : undefined;

  const groups = task ? groupsForCategory(data.goalGroups, task.categoryId) : [];
  const categories = activeCategories(data.categories);
  const siblings = task
    ? tasksForDay(data.tasks ?? [], task.date).filter((t) => (t.categoryId ?? null) === (task.categoryId ?? null))
    : [];
  const index = task ? siblings.findIndex((t) => t.id === task.id) : -1;

  if (!task) return null;

  function moveTo(date: string) {
    if (!task) return;
    if (task.date === date) return onClose();
    act(() => actions.moveTaskToDay(task.id, date), `Moved to ${formatDayTitle(date)}`);
  }

  function act(run: () => void, message: string) {
    if (!task) return;
    const undo = actions.runTaskChange(run);
    if (undo) toast(message, "success", { label: "Undo", run: undo });
    onClose();
  }

  return (
    <SkySheet open={!!taskId} onClose={onClose} label="Move task" className="sky-move-sheet">
      <div className="sky-type sky-muted" style={{ padding: "0 4px" }}>
        Move
      </div>
      <div className="sky-move-title">{task.title}</div>
      <div className="sky-move-quick">
        <button type="button" className="sky-round" onClick={() => moveTo(today)}>
          Today
        </button>
        <button type="button" className="sky-round" onClick={() => moveTo(addDays(today, 1))}>
          Tomorrow
        </button>
      </div>
      <MoveCalendar key={task.id} date={task.date} today={today} onMove={moveTo} />
      <div className="sky-move-actions">
        <div className="sky-type sky-muted" style={{ padding: "4px 4px 2px" }}>
          Also
        </div>
        <button
          type="button"
          className="sky-row sky-move-action"
          disabled={index <= 0}
          onClick={() => act(() => actions.moveTask(task.id, task.categoryId, index - 1), "Moved up")}
        >
          <span className="sky-title">Move up</span>
        </button>
        <button
          type="button"
          className="sky-row sky-move-action"
          disabled={index < 0 || index >= siblings.length - 1}
          onClick={() => act(() => actions.moveTask(task.id, task.categoryId, index + 1), "Moved down")}
        >
          <span className="sky-title">Move down</span>
        </button>
        {groups.map((g) =>
          task.goalGroupId === g.id ? (
            <button
              key={g.id}
              type="button"
              className="sky-row sky-move-action"
              onClick={() => act(() => actions.moveTaskToGoalGroup(task.id, null), "Removed from heading")}
            >
              <span className="sky-title">Remove from {g.title}</span>
            </button>
          ) : (
            <button
              key={g.id}
              type="button"
              className="sky-row sky-move-action"
              onClick={() => act(() => actions.moveTaskToGoalGroup(task.id, g.id), `Moved to ${g.title}`)}
            >
              <span className="sky-title">
                {task.goalGroupId ? `Move to ${g.title}` : `Add to ${g.title}`}
              </span>
            </button>
          ),
        )}
        <button
          type="button"
          className="sky-row sky-move-action"
          onClick={() => act(() => actions.archiveTask(task.id), "Task archived")}
        >
          <span className="sky-title">Archive</span>
        </button>
        <button
          type="button"
          className="sky-row sky-move-action sky-danger"
          onClick={() => act(() => actions.deleteTask(task.id), "Task deleted")}
        >
          <span className="sky-title">Delete</span>
        </button>
        {categories.length > 0 ? (
          <label className="sky-row sky-move-action">
            <CalendarIcon />
            <span className="sky-title">Subject</span>
            <select
              aria-label="Subject"
              value={task.categoryId ?? ""}
              onChange={(e) => act(() => actions.updateTask(task.id, { categoryId: e.target.value || null }), "Subject changed")}
              className="sky-select"
            >
              <option value="">No subject</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
    </SkySheet>
  );
}
