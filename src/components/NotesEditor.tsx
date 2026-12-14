import { useRef, useState, type ChangeEvent } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import {
  Bold,
  Check,
  FileText,
  ImagePlus,
  Italic,
  Link2,
  Send,
  Sigma,
  Trash2,
} from "lucide-react";
import type { Task } from "../domain/model";
import { useStore } from "../state/store";
import { useToast } from "../state/toast";
import { Button, Chip, IconButton, Segmented } from "./ui";

/** Markdown note editor, embedded in the task sheet. */
export function NoteEditor({ task }: { task: Task }) {
  const { data, actions } = useStore();
  const notify = useToast();
  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [sending, setSending] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const note = task.note;
  const status = note?.handoff.status;
  const subject = data.categories.find((c) => c.id === task.categoryId)?.linkedSubjectId ?? null;
  const words = note?.content.trim() ? note.content.trim().split(/\s+/).length : 0;

  function insert(snippet: string, caretOffset = snippet.length) {
    if (!note) return;
    const element = textareaRef.current;
    const start = element?.selectionStart ?? note.content.length;
    const end = element?.selectionEnd ?? note.content.length;
    const next = note.content.slice(0, start) + snippet + note.content.slice(end);
    actions.updateNote(task.id, next);
    requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(start + caretOffset, start + caretOffset);
    });
  }

  function attachImage(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      actions.addImage(task.id, { name: file.name, dataUrl: String(reader.result) });
      notify("Image attached to note", "info");
    };
    reader.readAsDataURL(file);
    event.target.value = "";
  }

  async function send() {
    setSending(true);
    const result = await actions.sendToLearnHarness(task.id);
    setSending(false);
    notify(
      result.ok ? `Handoff written · ${result.message}` : result.message,
      result.ok ? "success" : "error",
    );
  }

  const previewSource = (note?.content ?? "").replace(
    /\[\[([^\]]+)\]\]/g,
    (_match, name: string) => `[${name}](#wikilink-${encodeURIComponent(name)})`,
  );

  return (
    <div className="flex flex-col">
      <div className="mb-3 flex items-center gap-2 px-1">
        <FileText size={15} className="text-faint" />
        <h3 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-faint">Note</h3>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {status === "ready" && <Chip tone="amber">ready for LearnHarness</Chip>}
          {status === "sent" && <Chip tone="mint">sent</Chip>}
          {status === "failed" && <Chip tone="rose">handoff failed</Chip>}
          {subject && (
            <Chip tone="slate">
              <Link2 size={10} /> {subject}
            </Chip>
          )}
          {note && <Chip tone="slate">{words} words</Chip>}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        {!note ? (
          <div className="flex flex-col items-center justify-center gap-3 py-10">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-line bg-ink/[0.03] text-accent">
              <FileText size={24} />
            </div>
            <p className="text-sm text-muted">This task has no note yet.</p>
            <Button variant="primary" onClick={() => actions.ensureNote(task.id)}>
              Start writing
            </Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-1 border-b border-line bg-canvas/10 px-4 py-2.5">
              <IconButton onClick={() => insert("**bold**", 2)} title="Bold">
                <Bold size={14} />
              </IconButton>
              <IconButton onClick={() => insert("*italic*", 1)} title="Italic">
                <Italic size={14} />
              </IconButton>
              <button
                onClick={() => insert("\n## Heading\n", 9)}
                className="rounded-md px-2 py-1 text-[11px] font-semibold text-muted hover:bg-ink/[0.06] hover:text-ink"
              >
                H2
              </button>
              <div className="mx-1 h-4 w-px bg-line-2" />
              <IconButton onClick={() => insert("$x^2$", 1)} title="Inline LaTeX">
                <Sigma size={14} />
              </IconButton>
              <button
                onClick={() => insert("\n$$\nE = mc^2\n$$\n", 5)}
                className="rounded-md px-2 py-1 text-[11px] font-medium text-muted hover:bg-ink/[0.06] hover:text-ink"
              >
                $$ block
              </button>
              <button
                onClick={() => insert("\n- [ ] subtask\n", 7)}
                className="rounded-md px-2 py-1 text-[11px] font-medium text-muted hover:bg-ink/[0.06] hover:text-ink"
              >
                ☑ task
              </button>
              <IconButton onClick={() => fileRef.current?.click()} title="Attach image">
                <ImagePlus size={14} />
              </IconButton>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={attachImage}
              />

              <div className="ml-auto">
                <Segmented
                  value={tab}
                  onChange={setTab}
                  options={[
                    { value: "edit", label: "Write" },
                    { value: "preview", label: "Preview" },
                  ]}
                />
              </div>
            </div>

            <div className="px-4 py-4">
              {/* Keyed so switching Write/Preview fades the new pane in instead of cutting. */}
              <div key={tab} className="animate-fade">
              {tab === "edit" ? (
                <textarea
                  ref={textareaRef}
                  value={note.content}
                  onChange={(event) => actions.updateNote(task.id, event.target.value)}
                  placeholder={
                    "Write notes in Markdown…\n\n- [ ] nested tasks\n$x^2$ inline math, $$blocks$$\n[[wikilinks]] and pasted images"
                  }
                  className="min-h-[16rem] w-full resize-y rounded-xl border border-line bg-canvas p-4 font-mono text-[16px] leading-7 text-ink outline-none transition-colors duration-[var(--motion-fast)] ease-[var(--ease-out)] placeholder:text-faint focus:border-ink/40"
                />
              ) : (
                <div className="md-preview min-h-[16rem] rounded-xl border border-line bg-canvas p-5">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm, remarkMath]}
                    rehypePlugins={[rehypeKatex]}
                  >
                    {previewSource}
                  </ReactMarkdown>
                </div>
              )}
              </div>

              {note.images.length > 0 && (
                <div className="mt-5">
                  <h3 className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-faint">
                    Attached images
                  </h3>
                  <div className="flex flex-wrap gap-3">
                    {note.images.map((image) => (
                      <div key={image.id} className="group relative">
                        <img
                          src={image.dataUrl}
                          alt={image.name}
                          className="h-24 w-24 rounded-xl border border-line object-cover"
                        />
                        <button
                          onClick={() => actions.removeImage(task.id, image.id)}
                          className="absolute -right-1.5 -top-1.5 rounded-full border border-line-2 bg-surface-2 p-1.5 text-muted opacity-0 shadow-lg transition-opacity duration-[var(--motion-fast)] ease-[var(--ease-out)] group-hover:opacity-100 hover:text-rose"
                          title="Remove image"
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line bg-canvas/10 px-4 py-4">
              <Button
                variant="secondary"
                onClick={() => actions.markNoteDone(task.id)}
                disabled={task.done}
              >
                <Check size={16} /> {task.done ? "Task done" : "Mark done & prepare"}
              </Button>

              <div className="flex items-center gap-3">
                {status === "sent" && note.handoff.fileName && (
                  <span className="hidden max-w-52 truncate text-[10px] text-faint sm:block">
                    {note.handoff.fileName}
                  </span>
                )}
                {status === "failed" && note.handoff.error && (
                  <span className="max-w-52 truncate text-[10px] text-rose">
                    {note.handoff.error}
                  </span>
                )}
                <Button
                  variant="primary"
                  onClick={() => void send()}
                  disabled={sending || !subject || !note.content.trim()}
                  title={
                    subject
                      ? "Write this note to the LearnHarness handoff folder"
                      : "Link the category to a LearnHarness subject first"
                  }
                >
                  <Send size={15} /> {sending ? "Sending…" : "Send to LearnHarness"}
                </Button>
              </div>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
