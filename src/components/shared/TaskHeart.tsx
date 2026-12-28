import { useRef, useState } from "react";
import { Heart } from "lucide-react";
import { profileLabel, type SharedProfile, type SharedTask } from "../../shared/model";
import { useSync } from "../../state/sync";
import { useToast } from "../../state/toast";
import { CheckIcon } from "../sky/SkyPrimitives";

export function SharedTaskRow({ task, self, onSaved }: {
  task: SharedTask;
  self: SharedProfile;
  onSaved: (author: SharedProfile | null) => void;
}) {
  const { client } = useSync();
  const notify = useToast();
  const [pending, setPending] = useState<boolean | null>(null);
  const firstTap = useRef<number | null>(null);
  const active = pending ?? (task.heartedBy === self);
  const react = async () => {
    firstTap.current = null;
    if (!client || pending !== null || !task.done) return;
    setPending(!active);
    try {
      const result = await client.setTaskHeart(task.id, !active);
      onSaved(result.heartedBy);
    } catch {
      notify("Heart couldn’t be saved. Refresh and try again.", "error");
    } finally {
      setPending(null);
    }
  };
  return (
    <div className="sky-row partner-task" data-loved={active}
      onClick={task.done ? (event) => {
        if ((event.target as Element).closest("button")) return;
        const last = firstTap.current;
        firstTap.current = event.timeStamp;
        if (last !== null && event.timeStamp - last < 360) void react();
      } : undefined}>
      <span className="sky-check" data-on={Boolean(task.done)} aria-hidden="true">
        {task.done ? <CheckIcon /> : null}
      </span>
      <span className="sky-title sky-task-title" data-done={Boolean(task.done)}>{task.title}</span>
      {task.time ? <span className="sky-type sky-muted sky-task-meta">{task.time}</span> : null}
      {task.done && (
        <button type="button" className="partner-heart" aria-pressed={active}
          aria-label={`Heart ${task.title}`} disabled={pending !== null} onClick={() => void react()}>
          <Heart aria-hidden="true" size={19} fill={active ? "currentColor" : "none"} />
        </button>
      )}
    </div>
  );
}

export function ReceivedHeart({ author }: { author: SharedProfile }) {
  const label = `Heart from ${profileLabel(author)}`;
  return (
    <span className="received-heart" role="img" aria-label={label} title={label}>
      <Heart size={16} fill="currentColor" aria-hidden="true" />
    </span>
  );
}
