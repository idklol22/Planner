import { useMemo } from "react";
import { addDays, formatDayTitle, monthGrid } from "../../domain/dates";
import { dayTiles } from "../../domain/calendar";
import { groupsForCategory } from "../../domain/goals";
import { activeCategories, tasksForDay } from "../../domain/tasks";
import { useStore } from "../../state/store";
import { useToast } from "../../state/toast";
import { useCategoryColor } from "../../theme/store";
import { CalendarIcon, SkySheet } from "./SkyPrimitives";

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
  const color = useCategoryColor();
  const task = taskId ? data.tasks.find((t) => t.id === taskId && !t.deletedAt && !t.archivedAt) : undefined;

  const grid = useMemo(() => (task ? monthGrid(task.date, 1) : []), [task]);
  const groups = task ? groupsForCategory(data.goalGroups, task.categoryId) : [];
  const categories = activeCategories(data.categories);
  const siblings = task
    ? tasksForDay(data.tasks ?? [], task.date).filter((t) => (t.categoryId ?? null) === (task.categoryId ?? null))
    : [];
  const index = task ? siblings.findIndex((t) => t.id === task.id) : -1;

  if (!task) return null;

  function moveTo(date: string) {
    if (!task) return;
    actions.moveTaskToDay(task.id, date);
    onClose();
  }

  function act(run: () => void, message: string) {
    if (!task) return;
    const snapshot = actions.snapshotTaskChange();
    run();
    toast(message, "success", { label: "Undo", run: () => actions.undoTaskChange(snapshot ?? undefined) });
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
      <div className="sky-move-grid" role="grid" aria-label="Choose a date">
        {grid.map((date) => {
          const tiles = dayTiles(data.tasks ?? [], data.categories, date, 10);
          return (
            <button
              key={date}
              type="button"
              className="sky-day"
              data-sel={date === task.date}
              data-today={date === today}
              aria-label={formatDayTitle(date)}
              aria-pressed={date === task.date}
              onClick={() => moveTo(date)}
            >
              {Number(date.slice(8))}
              <span className="sky-marks" aria-hidden="true">
                {tiles.tiles.map((t) => (
                  <span
                    key={t.id}
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: 1,
                      background: t.done
                        ? t.color
                          ? color(t.color)
                          : "var(--ui-ink)"
                        : "color-mix(in srgb, var(--ui-ink) 30%, transparent)",
                    }}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>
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
        {categories.length > 1 ? (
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
