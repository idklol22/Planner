import { useEffect, useMemo, useState } from "react";
import {
  formatNoteStamp,
  noteAuthorLabel,
  normalizeSharedView,
  notesForMe,
  otherProfile,
  type SharedProfile,
  type SharedNote,
} from "../shared/model";
import { useSync } from "../state/sync";
import { useListExit } from "./listExit";

export const NOTES_FOR_ME_KEY = "planner.notesForMe.v1";

export function readCachedNotes(storage: Pick<Storage, "getItem"> = localStorage): SharedNote[] {
  try {
    const raw = JSON.parse(storage.getItem(NOTES_FOR_ME_KEY) ?? "[]");
    return Array.isArray(raw) ? (raw as SharedNote[]) : [];
  } catch {
    return [];
  }
}

/** Read-only list; renders nothing when there are no notes. Each note is a
 *  collapsing row (row-shell): a new note grows in instead of taking its full
 *  height in one frame, and a removed one collapses before it drops. */
export function NotesList({ notes }: { notes: SharedNote[] }) {
  const rows = useListExit(notes);
  if (rows.length === 0) return null;
  return (
    <section className="mt-6 px-1" aria-label="Notes for you">
      <h2 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
        Notes for you
      </h2>
      {rows.map(({ item: note, exiting, entering }) => {
        const stamp = formatNoteStamp(note.createdAt);
        return (
          <div
            key={note.id}
            className={`row-shell ${exiting ? "is-exiting" : ""} ${entering ? "is-pre" : ""}`}
          >
            <div className="border-b border-line-2 py-2.5">
              <div className="min-w-0 whitespace-pre-wrap break-words text-[14px] leading-snug text-ink">
                {note.text}
              </div>
              <div className="mt-1 text-[11px] text-muted">
                From {noteAuthorLabel(note.author)}
                {stamp ? ` · ${stamp}` : ""}
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}

export type ReceivedHearts = Map<string, { author: SharedProfile; completedAt?: string | null }>;

export function NotesForYou({ onHearts }: { onHearts?: (hearts: ReceivedHearts) => void }) {
  const { client, configured, currentProfile, status } = useSync();
  const own = currentProfile();
  const [notes, setNotes] = useState<SharedNote[]>(() => readCachedNotes());
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const bump = () => {
      if (document.visibilityState !== "hidden") setTick((n) => n + 1);
    };
    document.addEventListener("visibilitychange", bump);
    window.addEventListener("focus", bump);
    return () => {
      document.removeEventListener("visibilitychange", bump);
      window.removeEventListener("focus", bump);
    };
  }, []);

  useEffect(() => {
    onHearts?.(new Map());
  }, [client, own, onHearts]);

  useEffect(() => {
    if (!client || !configured) return;
    let live = true;
    client
      .sharedView(own)
      .then((view) => {
        if (!live) return;
        const snapshot = normalizeSharedView(view);
        const hearts: ReceivedHearts = new Map();
        for (const task of snapshot.tasks) {
          if (task.done && task.heartedBy === otherProfile(own)) {
            hearts.set(task.id, { author: task.heartedBy, completedAt: task.completedAt });
          }
        }
        onHearts?.(hearts);
        const mine = notesForMe(snapshot.notes, own);
        setNotes(mine);
        try {
          localStorage.setItem(NOTES_FOR_ME_KEY, JSON.stringify(mine));
        } catch {
          /* cache is best-effort */
        }
      })
      .catch(() => {
        /* keep the cached list */
      });
    return () => {
      live = false;
    };
  }, [client, configured, own, tick, status.lastSyncedAt, onHearts]);

  const shown = useMemo(() => (configured ? notesForMe(notes, own) : []), [configured, notes, own]);
  if (!shown.length) return null;
  return (
    <section className="sky-panel" aria-label="Notes for you">
      <div className="sky-panel-head">
        <span className="sky-type" style={{ flex: 1 }}>
          Notes for you
        </span>
      </div>
      {shown.map((note) => {
        const stamp = formatNoteStamp(note.createdAt);
        return (
          <div key={note.id} className="sky-row" style={{ alignItems: "flex-start", paddingTop: 10, paddingBottom: 10 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", fontSize: 14, lineHeight: 1.35 }}>{note.text}</div>
              <div className="sky-type sky-muted" style={{ marginTop: 4 }}>
                From {noteAuthorLabel(note.author)}
                {stamp ? ` · ${stamp}` : ""}
              </div>
            </div>
          </div>
        );
      })}
    </section>
  );
}
