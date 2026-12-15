import { Archive } from "lucide-react";
import { useStore } from "../state/store";
import { useToast } from "../state/toast";
import { catColor } from "../theme/store";
import { useListExit } from "./listExit";
import { Empty } from "./ui";

const ACTION = "ui-press min-h-11 px-2 text-[12px] font-medium";

/** Full-screen archive of tasks: restore them to their day or delete them for good. */
export function ArchiveView() {
  const { data, actions } = useStore();
  const notify = useToast();
  const archived = data.tasks
    .filter((t) => !!t.archivedAt && !t.deletedAt)
    .sort((a, b) => (b.archivedAt ?? "").localeCompare(a.archivedAt ?? ""));
  const rows = useListExit(archived);

  // Archived categories still supply the saved name/colour, so use them here too.
  const dotColor = (categoryId: string | null) => {
    const cat = data.categories.find((c) => c.id === categoryId && !c.deletedAt);
    return cat ? catColor(cat.color) : "var(--text-muted)";
  };

  function undo(message: string) {
    const snapshot = actions.snapshotTaskChange();
    notify(message, "success", {
      label: "Undo",
      run: () => actions.undoTaskChange(snapshot ?? undefined),
      durationMs: 5000,
    });
  }

  return (
    <div className="pb-6">
      <h2 className="page-block mb-3 px-1 text-[13px] font-semibold uppercase tracking-wider text-faint">Archived tasks</h2>
      {rows.length === 0 ? (
        <div className="page-block pg-card">
          <Empty icon={<Archive size={26} strokeWidth={1.6} />} title="Nothing archived." hint="Archived tasks wait here until you restore or delete them." />
        </div>
      ) : (
        <div className="page-block pg-list">
          {rows.map(({ item: task, exiting, entering }) => (
            <div key={task.id} className={`row-shell ${exiting ? "is-exiting" : ""} ${entering ? "is-pre" : ""}`}>
              <div className="flex min-h-14 items-center gap-3 border-b border-line">
                <span
                  aria-hidden
                  className="h-[7px] w-[7px] shrink-0 rounded-full"
                  style={{ backgroundColor: dotColor(task.categoryId) }}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold">{task.title}</div>
                  <div className="truncate text-[12px] text-muted">{task.date}</div>
                </div>
                <button
                  onClick={() => {
                    actions.restoreTask(task.id);
                    undo("Task restored");
                  }}
                  aria-label={`Restore ${task.title}`}
                  className={`${ACTION} text-ink`}
                >
                  Restore
                </button>
                <button
                  onClick={() => {
                    actions.deleteTask(task.id);
                    undo("Task deleted");
                  }}
                  aria-label={`Delete ${task.title}`}
                  className={`${ACTION} text-rose`}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
