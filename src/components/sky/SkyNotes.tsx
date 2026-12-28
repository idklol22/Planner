import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import type { ISODate } from "../../domain/dates";
import {
  filterNotes,
  highlight,
  noteSubjectKey,
  noteTasks,
  notesBySubject,
  noteWhenLabel,
  type NoteFilter,
  type NoteItem,
  type NoteWhen,
} from "../../domain/notes";
import { useKeyboardOverlap } from "../../lib/keyboard";
import { useStore } from "../../state/store";
import { useSync } from "../../state/sync";
import { useCategoryColor } from "../../theme/store";
import { MOTION_MS, usePresence, usePresenceEntered } from "../../lib/motion";
import {
  BackIcon,
  CloseIcon,
  DotsIcon,
  FilterIcon,
  SearchIcon,
  SkyLayer,
  SyncIcon,
  subjectIcon,
} from "./SkyPrimitives";
import { SkyDock } from "./SkyDock";

function NoteReader({
  item,
  query,
  today,
  onBack,
  onOpenTask,
}: {
  item: NoteItem;
  query: string;
  today: ISODate;
  onBack: () => void;
  onOpenTask: () => void;
}) {
  return (
    <div className="sky-reader" role="dialog" aria-modal="true" aria-label="Note reader">
      <div className="sky-reader-head">
        <button type="button" className="sky-round" aria-label="Back to all notes" onClick={onBack}>
          <BackIcon />
        </button>
        <span className="sky-type" style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {item.category?.name ?? "Inbox"} · {noteWhenLabel(item.task.date, today)}
        </span>
        <button type="button" className="sky-round" aria-label="Open task" onClick={onOpenTask}>
          <DotsIcon />
        </button>
      </div>
      <h2 className="sky-reader-title">{item.task.title}</h2>
      <div className="sky-reader-body">
        <ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}>
          {item.note.content || item.text || "This note has no text yet."}
        </ReactMarkdown>
      </div>
      {query ? <div className="sky-type sky-muted" style={{ marginTop: 16 }}>Searching “{query}”</div> : null}
    </div>
  );
}

export function SkyNotes({
  open,
  today,
  onClose,
  onOpenTask,
}: {
  open: boolean;
  today: ISODate;
  onClose: () => void;
  onOpenTask: (id: string) => void;
}) {
  const { data } = useStore();
  const keyboardOverlap = useKeyboardOverlap(open);
  const sync = useSync();
  const color = useCategoryColor();
  const presence = usePresence(open, MOTION_MS.sheet);
  const entered = usePresenceEntered(presence.mounted);
  const [query, setQuery] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [subjects, setSubjects] = useState<string[]>([]);
  const [when, setWhen] = useState<NoteWhen>("any");
  const [sort, setSort] = useState<"newest" | "az">("newest");
  const [board, setBoard] = useState(true);
  const [reading, setReading] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const all = useMemo(() => noteTasks(data), [data]);
  const filter: NoteFilter = { query, subjects, when, sort };
  const filtered = useMemo(() => filterNotes(all, filter, today), [all, query, subjects, when, sort, today]);
  const groups = useMemo(() => notesBySubject(filtered), [filtered]);
  const subjectOptions = useMemo(() => {
    const map = new Map<string, { key: string; name: string; color: string; icon: string }>();
    for (const item of all) {
      const key = noteSubjectKey(item);
      if (map.has(key)) continue;
      map.set(key, {
        key,
        name: item.category?.name ?? "Inbox",
        color: item.category ? color(item.category.color) : "var(--ui-sub)",
        icon: subjectIcon(item.category, map.size),
      });
    }
    return [...map.values()];
  }, [all, color]);

  useEffect(() => {
    if (!open) return;
    setReading(null);
    setQuery("");
    setFilterOpen(false);
  }, [open]);

  useEffect(() => {
    if (!open || (!reading && !filterOpen)) return;
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || document.querySelector(".sky-sheet-layer, .sky-task-page")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (reading) setReading(null);
      else setFilterOpen(false);
    };
    window.addEventListener("keydown", dismiss, true);
    return () => window.removeEventListener("keydown", dismiss, true);
  }, [open, reading, filterOpen]);

  if (!presence.mounted) return null;
  const syncLabel = !sync.configured ? "Local" : syncing || sync.status.syncing ? "Syncing"
    : sync.status.error ? "Sync failed" : sync.status.pending ? "Pending"
    : sync.status.lastSyncedAt ? "Synced" : "Waiting";

  const active = reading ? all.find((i) => i.task.id === reading) : undefined;
  const list = !board || !!query.trim();
  const filterCount = (subjects.length ? 1 : 0) + (when !== "any" ? 1 : 0) + (sort === "az" ? 1 : 0);

  async function syncNow() {
    if (!sync.configured || syncing) return;
    setSyncing(true);
    try {
      await sync.syncNow();
    } finally {
      setSyncing(false);
    }
  }

  function pickSubject(key: string) {
    setSubjects((current) => (current.includes(key) ? current.filter((k) => k !== key) : [...current, key]));
  }

  return (
    <section
      className={`sky-notes ${presence.closing ? "is-closing" : entered ? "is-open" : "is-pre"}`}
      style={keyboardOverlap ? { bottom: keyboardOverlap } : undefined}
      aria-label="Notes"
      aria-hidden={presence.closing}
    >
      <div className="sky-notes-header">
        <div className="sky-notes-titlebar">
          <h1 className="sky-dots sky-notes-title">NOTES</h1>
          <span className="sky-type sky-muted">{syncLabel}</span>
          <button type="button" className="sky-round" aria-label="Sync notes" disabled={!sync.configured || syncing || sync.status.syncing} onClick={() => void syncNow()}>
            <span className={syncing ? "sky-spin" : ""}>
              <SyncIcon />
            </span>
          </button>
        </div>
        <div className="sky-notes-searchrow">
          <div className="sky-notes-search">
            <SearchIcon />
            <input
              className="sky-field"
              placeholder="Search titles and text"
              aria-label="Search notes"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query ? (
              <button type="button" className="sky-ic" aria-label="Clear search" onClick={() => setQuery("")}>
                <CloseIcon />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            className="sky-notes-filter"
            data-on={filterOpen}
            aria-label="Filter notes"
            aria-expanded={filterOpen}
            onClick={() => setFilterOpen((v) => !v)}
          >
            <FilterIcon />
            {filterCount ? <span className="sky-filter-count">{filterCount}</span> : null}
          </button>
        </div>
        <div className={`sky-filter-wrap ${filterOpen ? "is-open" : ""}`}>
          <div>
            <div className="sky-type sky-muted" style={{ margin: "12px 0 6px" }}>
              Subjects · pick any number
            </div>
            <div className="sky-filter-chips">
              {subjectOptions.map((s) => (
                <button
                  key={s.key}
                  type="button"
                  className="sky-pill"
                  data-on={subjects.includes(s.key)}
                  onClick={() => pickSubject(s.key)}
                >
                  <span style={{ width: 7, height: 7, borderRadius: "50%", background: s.color }} />
                  {s.name}
                </button>
              ))}
            </div>
            <div className="sky-type sky-muted" style={{ margin: "12px 0 6px" }}>
              When and order
            </div>
            <div className="sky-filter-chips">
              {(["any", "today", "week"] as const).map((w) => (
                <button key={w} type="button" className="sky-pill" data-on={when === w} onClick={() => setWhen(w)}>
                  {w === "any" ? "Any time" : w === "today" ? "Today" : "This week"}
                </button>
              ))}
              <button type="button" className="sky-pill" data-on={sort === "az"} onClick={() => setSort((s) => (s === "az" ? "newest" : "az"))}>
                {sort === "az" ? "A to Z" : "Newest first"}
              </button>
              <button
                type="button"
                className="sky-pill"
                onClick={() => {
                  setSubjects([]);
                  setWhen("any");
                  setSort("newest");
                }}
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="sky-window sky-notes-window">
        <SkyLayer />
        <div className="sky-notes-content">
          <div className="sky-notes-modes">
            <button type="button" className="sky-chip" data-on={!list} onClick={() => { setBoard(true); setQuery(""); }}>
              By subject
            </button>
            <button type="button" className="sky-chip" data-on={list} onClick={() => setBoard(false)}>
              Timeline
            </button>
            <span style={{ flex: 1 }} />
            <span className="sky-chip sky-type">{filtered.length} {filtered.length === 1 ? "note" : "notes"}</span>
          </div>
          <div className="sky-notes-scroll">
            {!filtered.length ? (
              <div className="sky-panel" style={{ padding: "18px 16px" }}>
                {all.length ? (
                  <>
                    No matching notes.
                    <button type="button" className="sky-chip" style={{ marginTop: 12 }} onClick={() => {
                      setQuery(""); setSubjects([]); setWhen("any"); setSort("newest");
                    }}>Clear search and filters</button>
                  </>
                ) : "Open a task and start writing. Your notes will appear here."}
              </div>
            ) : !list ? (
              <div className="sky-board">
                {groups.map((group) => {
                  const key = group.category?.id ?? "__inbox";
                  const tone = group.category ? color(group.category.color) : "var(--ui-sub)";
                  return (
                    <div key={key} className="sky-panel sky-board-card">
                      <button
                        type="button"
                        className="sky-board-head"
                        aria-label={`Show only ${group.category?.name ?? "Inbox"}`}
                        onClick={() => {
                          setSubjects([key]);
                          setBoard(false);
                        }}
                      >
                        <span style={{ width: 9, height: 9, borderRadius: "50%", background: tone, flex: "none" }} />
                        <span className="sky-board-name">{group.category?.name ?? "Inbox"}</span>
                        <span className="sky-dots sky-board-count">{group.items.length}</span>
                      </button>
                      {group.items.slice(0, 3).map((item) => (
                        <button key={item.task.id} type="button" className="sky-board-note" onClick={() => setReading(item.task.id)}>
                          {item.task.title}
                        </button>
                      ))}
                      {group.items.length > 3 ? (
                        <button type="button" className="sky-type sky-muted sky-board-more" onClick={() => { setSubjects([key]); setBoard(false); }}>
                          +{group.items.length - 3} more
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              filtered.map((item) => {
                const tone = item.category ? color(item.category.color) : "var(--ui-sub)";
                const title = highlight(item.task.title, query);
                const text = highlight(item.text, query, 80);
                return (
                  <button key={item.task.id} type="button" className="sky-panel sky-note-card" onClick={() => setReading(item.task.id)}>
                    <span className="sky-type sky-muted sky-note-meta">
                      <span style={{ width: 7, height: 7, borderRadius: "50%", background: tone }} />
                      <span style={{ flex: 1 }}>{item.category?.name ?? "Inbox"}</span>
                      <span>{noteWhenLabel(item.task.date, today)}</span>
                    </span>
                    <span className="sky-note-title">
                      {title.pre}
                      {title.hit ? <mark className="sky-mark">{title.hit}</mark> : null}
                      {title.post}
                    </span>
                    <span className="sky-note-excerpt">
                      {text.pre}
                      {text.hit ? <mark className="sky-mark">{text.hit}</mark> : null}
                      {text.post}
                    </span>
                  </button>
                );
              })
            )}
          </div>
          {active ? <NoteReader item={active} query={query} today={today} onBack={() => setReading(null)} onOpenTask={() => onOpenTask(active.task.id)} /> : null}
        </div>
      </div>
      <SkyDock active="notes" onToggle={onClose} />
    </section>
  );
}
