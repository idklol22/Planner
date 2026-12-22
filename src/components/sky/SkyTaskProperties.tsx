import { useEffect, useState } from "react";
import { TASK_KINDS, type Task } from "../../domain/model";
import { parseDays, REPEAT_OPTIONS } from "../../domain/recurrence";
import { activeCategories } from "../../domain/tasks";
import { useStore } from "../../state/store";
import { useToast } from "../../state/toast";
import { goBack, taskHref } from "../task-page/route";
import { SkySheet } from "./SkyPrimitives";

const DURATIONS = [0, 15, 30, 45, 60, 90, 120, 180];
const DAYS = ["M", "T", "W", "T", "F", "S", "S"];

export function SkyTaskProperties({
  task,
  open,
  onClose,
}: {
  task: Task;
  open: boolean;
  onClose: () => void;
}) {
  const { data, actions } = useStore();
  const toast = useToast();
  const [repeat, setRepeat] = useState(task.rrule?.startsWith("days:") ? "custom" : task.rrule ?? "");
  const [days, setDays] = useState<number[]>(() => parseDays(task.rrule ?? ""));
  useEffect(() => {
    setRepeat(task.rrule?.startsWith("days:") ? "custom" : task.rrule ?? "");
    setDays(parseDays(task.rrule ?? ""));
  }, [task.id, task.rrule]);

  const categories = activeCategories(data.categories);

  function setRepeatRule(value: string) {
    setRepeat(value);
    if (value === "custom") actions.updateTask(task.id, { rrule: `days:${days.join(",")}` });
    else actions.updateTask(task.id, { rrule: value || undefined });
  }

  function toggleDay(index: number) {
    const next = days.includes(index) ? days.filter((d) => d !== index) : [...days, index].sort((a, b) => a - b);
    setDays(next);
    actions.updateTask(task.id, { rrule: next.length ? `days:${next.join(",")}` : undefined });
  }

  function duplicate() {
    const id = actions.duplicateTask(task.id);
    onClose();
    if (id) {
      toast("Task duplicated", "success");
      window.location.hash = taskHref(id);
    }
  }

  function remove() {
    const snapshot = actions.snapshotTaskChange();
    actions.deleteTask(task.id);
    onClose();
    goBack();
    toast("Task deleted", "success", { label: "Undo", run: () => actions.undoTaskChange(snapshot ?? undefined) });
  }

  return (
    <SkySheet open={open} onClose={onClose} label="Task properties" title="TASK">
      <div className="sky-settings">
        <label className="sky-settings-field">
          <span className="sky-type sky-muted">Subject</span>
          <select
            className="sky-select"
            value={task.categoryId ?? ""}
            onChange={(e) => actions.updateTask(task.id, { categoryId: e.target.value || null })}
          >
            <option value="">No subject</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </label>
        <label className="sky-settings-field">
          <span className="sky-type sky-muted">Date</span>
          <input
            type="date"
            className="sky-field"
            value={task.date}
            onChange={(e) => e.target.value && actions.updateTask(task.id, { date: e.target.value })}
          />
        </label>
        <label className="sky-settings-field">
          <span className="sky-type sky-muted">Time</span>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input
              type="time"
              className="sky-field"
              value={task.time ?? ""}
              onChange={(e) => actions.updateTask(task.id, { time: e.target.value || undefined })}
            />
            {task.time ? (
              <button type="button" className="sky-type sky-muted" onClick={() => actions.updateTask(task.id, { time: undefined })}>
                Clear
              </button>
            ) : null}
          </div>
        </label>
        <label className="sky-settings-field">
          <span className="sky-type sky-muted">Duration</span>
          <select
            className="sky-select"
            value={String(task.durationMin ?? 0)}
            onChange={(e) => actions.updateTask(task.id, { durationMin: Number(e.target.value) || undefined })}
          >
            {DURATIONS.map((d) => (
              <option key={d} value={d}>{d ? `${d} min` : "None"}</option>
            ))}
          </select>
        </label>
        <label className="sky-settings-field">
          <span className="sky-type sky-muted">Repeat</span>
          <select className="sky-select" value={repeat} onChange={(e) => setRepeatRule(e.target.value)}>
            {REPEAT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
            <option value="custom">Custom days</option>
          </select>
        </label>
        {repeat === "custom" ? (
          <div className="sky-days-row">
            {DAYS.map((d, i) => (
              <button
                key={`${d}-${i}`}
                type="button"
                className="sky-pill"
                data-on={days.includes(i)}
                aria-pressed={days.includes(i)}
                onClick={() => toggleDay(i)}
              >
                {d}
              </button>
            ))}
          </div>
        ) : null}
        <label className="sky-settings-field">
          <span className="sky-type sky-muted">Kind</span>
          <select
            className="sky-select"
            value={task.kind}
            onChange={(e) => actions.updateTask(task.id, { kind: e.target.value as Task["kind"] })}
          >
            {TASK_KINDS.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="sky-row sky-settings-row"
          aria-pressed={task.deadline}
          onClick={() => actions.updateTask(task.id, { deadline: !task.deadline })}
        >
          <span className="sky-title">Deadline</span>
          <span className="sky-check" data-on={task.deadline} aria-hidden="true" />
        </button>
        {task.seriesId ? (
          <div className="sky-type sky-muted" style={{ padding: "6px 0" }}>
            Part of a repeating series
          </div>
        ) : null}
        <div className="sky-order-row" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className="sky-chip" onClick={duplicate}>
            Duplicate
          </button>
          <button type="button" className="sky-chip sky-danger" onClick={remove}>
            Delete
          </button>
        </div>
      </div>
    </SkySheet>
  );
}
