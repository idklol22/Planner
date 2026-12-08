import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NotesList, readCachedNotes, NOTES_FOR_ME_KEY } from "./NotesForYou";
import { formatNoteStamp, noteAuthorLabel, notesForMe, type SharedNote } from "../shared/model";

const note = (o: Partial<SharedNote>): SharedNote => ({
  id: "n", author: "her", target: "me", text: "hi", createdAt: "2026-12-08T14:05:00", updatedAt: "2026-12-08T14:05:00", ...o,
});

describe("notesForMe", () => {
  it("keeps only own-target, non-deleted notes, newest first", () => {
    const out = notesForMe(
      [
        note({ id: "a", text: "old", updatedAt: "2026-12-01T10:00:00" }),
        note({ id: "b", text: "new", updatedAt: "2026-12-05T10:00:00" }),
        note({ id: "c", target: "her" }),
        note({ id: "d", deletedAt: "2026-12-06T00:00:00" }),
      ],
      "me",
    );
    expect(out.map((n) => n.id)).toEqual(["b", "a"]);
  });
  it("maps authors to SJ/SA, never me/her", () => {
    expect(noteAuthorLabel("me")).toBe("SJ");
    expect(noteAuthorLabel("her")).toBe("SA");
    expect(formatNoteStamp("2026-12-08T14:05:00")).toBe("8 Dec, 14:05");
    expect(formatNoteStamp("junk")).toBe("");
  });
});

describe("NotesList", () => {
  it("renders nothing when empty", () => {
    expect(renderToStaticMarkup(<NotesList notes={[]} />)).toBe("");
  });
  it("shows text, From SJ and a date, with no me/her", () => {
    const html = renderToStaticMarkup(<NotesList notes={[note({ author: "me", target: "her", text: "Buy milk" })]} />);
    expect(html).toContain("Buy milk");
    expect(html).toContain("From SJ");
    expect(html).toContain("8 Dec, 14:05");
    expect(html).not.toMatch(/\b(me|her)\b(?![^<]*>)/);
  });
  it("reads a cached list, tolerating junk", () => {
    expect(readCachedNotes({ getItem: () => "{bad" })).toEqual([]);
    expect(readCachedNotes({ getItem: (k) => (k === NOTES_FOR_ME_KEY ? '[{"id":"x"}]' : null) })).toHaveLength(1);
  });
});
