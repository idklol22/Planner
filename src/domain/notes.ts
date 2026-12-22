import { addDays, formatDay, type ISODate } from "./dates";
import type { AppData, Category, Note, Task } from "./model";

/** A task note as the Notes page shows it. */
export interface NoteItem {
  task: Task;
  note: Note;
  category: Category | null;
  /** Plain text for the list and search (Markdown markers stripped). */
  text: string;
}

function plain(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/[#>*_`~$|-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasNote(note: Note | null | undefined): note is Note {
  if (!note) return false;
  return !!(note.content.trim() || note.blocks?.length || note.images.length);
}

/** Top-level, live tasks that carry a real note, newest first by task date. */
export function noteTasks(data: AppData): NoteItem[] {
  const categories = new Map(data.categories.filter((c) => !c.deletedAt).map((c) => [c.id, c]));
  return data.tasks
    .filter((t) => !t.parentId && !t.deletedAt && !t.archivedAt && hasNote(t.note))
    .map((task) => ({
      task,
      note: task.note!,
      category: task.categoryId ? (categories.get(task.categoryId) ?? null) : null,
      text: plain(task.note!.content),
    }))
    .sort((a, b) => b.task.date.localeCompare(a.task.date) || b.task.updatedAt.localeCompare(a.task.updatedAt));
}

export function noteSubjectKey(item: NoteItem): string {
  return item.category?.id ?? "__inbox";
}

export function noteMatches(item: NoteItem, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return `${item.task.title} ${item.text}`.toLowerCase().includes(q);
}

export type NoteWhen = "any" | "today" | "week";

export function noteInWhen(item: NoteItem, when: NoteWhen, today: ISODate): boolean {
  if (when === "any") return true;
  if (when === "today") return item.task.date === today;
  const from = addDays(today, -6);
  return item.task.date >= from && item.task.date <= today;
}

export function noteWhenLabel(date: ISODate, today: ISODate): string {
  if (date === today) return "Today";
  if (date === addDays(today, -1)) return "Yesterday";
  if (date > today) return formatDay(date);
  const days = Math.round((Date.parse(today) - Date.parse(date)) / 86400000);
  if (days > 1 && days < 7) return `${days} days`;
  return formatDay(date);
}

export interface NoteFilter {
  query: string;
  subjects: string[];
  when: NoteWhen;
  sort: "newest" | "az";
}

export function filterNotes(items: NoteItem[], filter: NoteFilter, today: ISODate): NoteItem[] {
  const q = filter.query.trim().toLowerCase();
  const out = items.filter(
    (item) =>
      noteMatches(item, q) &&
      (!filter.subjects.length || filter.subjects.includes(noteSubjectKey(item))) &&
      noteInWhen(item, filter.when, today),
  );
  return out.sort((a, b) =>
    filter.sort === "az"
      ? a.task.title.localeCompare(b.task.title)
      : b.task.date.localeCompare(a.task.date) || b.task.updatedAt.localeCompare(a.task.updatedAt),
  );
}

export function notesBySubject(items: NoteItem[]): { category: Category | null; items: NoteItem[] }[] {
  const groups = new Map<string, { category: Category | null; items: NoteItem[] }>();
  for (const item of items) {
    const key = noteSubjectKey(item);
    const group = groups.get(key) ?? { category: item.category, items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()].sort(
    (a, b) => (a.category?.order ?? Number.MAX_SAFE_INTEGER) - (b.category?.order ?? Number.MAX_SAFE_INTEGER),
  );
}

export interface Highlight {
  pre: string;
  hit: string;
  post: string;
}

/** Split `text` around the first case-insensitive match of `query`. */
export function highlight(text: string, query: string, lead = 0): Highlight {
  const q = query.trim();
  if (!q) return { pre: text, hit: "", post: "" };
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return { pre: text, hit: "", post: "" };
  const from = lead && at > lead ? at - Math.floor(lead / 2) : 0;
  return {
    pre: (from ? "…" : "") + text.slice(from, at),
    hit: text.slice(at, at + q.length),
    post: text.slice(at + q.length),
  };
}
