# GQ-03 pass 3: goal buttons — bug hunt + quality-of-life

Scope read end to end: the day-view goal chips (one per subject/heading), the
bottom sheet (standalone, heading, shared read-only), the persistent add field,
the "+" chip, chip long-press menus, move/reorder/delete + Undo, goal
groups/headings with linked tasks (GG/GR lanes), the day board's linked tasks,
persistence/migration of old goals, and the overlays around them. Read as a
daily user on a small phone: one thumb, keyboard open, app backgrounded, Back
button, midnight, many goals/headings.

`docs/audit/GQ-pass1.md` and `GQ-pass2.md` were read first; none of their
findings is repeated. Their fixes were re-checked in code and in the suites:
undo fidelity (goal + heading keep/delete), link resolution on add, subject
reconciliation on edit/drag/sync, prune-on-load, IME guards, add-field focus
and inset scroll, chip suppression, the bounded sheet, the sheet-surface
double-tap guard, the Escape layering and the popover Tab trap all still hold.
Two claims did not hold fully and are rows below: the chip popover was
position-clamped but never height-clamped to the visual viewport (#6), and the
subject-delete confirm said archived subjects' tasks are hidden from the day
when they keep showing under Inbox (#7).

## Findings

| Severity | What | Where | Fixed? |
|---|---|---|---|
| Medium | Unmounting the goals area without a blur dropped an in-progress rename or goal edit. The day list is keyed by day (`DayView` `key={day}`), so a midnight rollover, a `planner://` deep link or a profile switch remounts the whole section: the inputs vanish with no blur event, and the draft was lost (the add field already saved itself; renames did not). The same applies to a subject deleted by a synced row. | `src/components/CategoryGoals.tsx` (unmount cleanup) | **Yes** — the latest `flushEdits` (goal/heading/subject) runs from a mount-once cleanup through a ref, before the early return. Pin: `goalPass3-ui.test.ts`. |
| Medium | `deleteCategory` stamped its tombstones with plain `now`. The hub is last-write-wins: against a future-dated hub row (another device's clock ahead) the delete is rejected and the subject/tasks resurrect on the next pull, while the local-only goals stay deleted. | `src/domain/categories.ts` `deleteCategory` | **Yes** — category, tasks, goals, headings and the habit unlink all use `newerStamp`. Tests in `categories.test.ts` (existing ones updated, plus a future-stamp case). |
| Low | Undoing a heading deletion put a task's old heading link back even when the task had been relinked to another heading since the delete (the Out Undo already had such a guard). | `src/domain/goals.ts` `restoreGoalGroupDelete` | **Yes** — Undo keeps a newer current link, while a still-linked tombstoned task restores exactly. Test: `goalPass3.test.ts`. |
| Low | The subject sheet said "No goals yet" while headings in it held goals. | `src/components/CategoryGoals.tsx` standalone sheet | **Yes** — the empty state now also requires no headings. Pin: `goalPass3-ui.test.ts`. |
| Low | The chip long-press latch could stay armed across a backwards clock jump (NTP correction) and swallow a later keyboard/AT activation, which carries no pointerdown to reset it. | `src/components/chipPress.ts` `chipClickSuppressed` | **Yes** — a negative elapsed time counts as expired. Test: `chipPress.test.ts`. |
| Low | The chip popover's position was clamped to the visual viewport (pass 1) but its height was not: a long menu could still run under the keyboard, its lower entries only reachable by guess-scrolling. | `src/components/chipPopover.ts`, `CategoryGoals.tsx` placement | **Yes** — placement now returns an inline `maxHeight` from the visible height (minus safe-area insets, keeping the 70% design cap and a usable floor), measured from `scrollHeight`. Tests: `chipPopover.test.ts`, pin in `goalPass3-ui.test.ts`. |
| Low | The subject-delete confirm said the subject's tasks are hidden from the day while it is archived. Verified: they keep showing under Inbox (`sectionsForDay`'s loose bucket; `reorder.ts` even names a stale archived category id as an expected Inbox case). | `src/components/CategoryGoals.tsx` `subjectDeleteConfirm` | **Wording yes** — it now says they keep showing under Inbox. The day-view behaviour is pre-existing and left unchanged (see below). Pin updated in `goalAudit-ui.test.ts`. |
| Low | The goal and heading "..." buttons announced only expanded state, not that they open a menu, and the goal title button did not say it starts an edit. | `src/components/CategoryGoals.tsx` | **Yes** — `aria-haspopup="menu"` on both, `aria-label="Edit goal: …"` on the title. Pin: `goalPass3-ui.test.ts`. |
| Low | Every goal row rebuilt its move-destination lists (all subjects and their headings) on every render, menu open or not: O(rows × subjects × headings), noticeable at 50 goals. | `src/components/CategoryGoals.tsx` row | **Yes** — only the row whose menu is open computes them. |
| Low | The heading sheet's empty state ignored tasks living on other days, and a task moved to tomorrow looked like it had vanished from the heading. | `src/components/CategoryGoals.tsx` heading lists | **Yes** (QoL) — "N more on other days" under both heading task lists, and the empty state accounts for them. `tasksInGroupOnOtherDays` tested in `goalPass3.test.ts`, pins in `goalPass3-ui.test.ts`. |

### Checked and deliberately left (verified behaviour, not new bugs)

- **Archived subjects' tasks stay on the day under Inbox.** This predates the
  goals rework (`sectionsForDay` puts any task whose category is not active in
  the loose bucket, and `daySummary` still counts it). Hiding them would be a
  day-view product change touching the summary, reminders and the widget's
  grouping, so only the confirm's wording was corrected.
- **A fast double tap on a goal tick can still mistick the row that slides
  under the finger.** The clean fix is keeping the achieved row in place until
  the sheet closes; listed in QoL (already noted in passes 1–2).
- **The heading `collapsed` field is still not read by the day view or the
  sheet** (GR-01 design: chips are compact, content is in the sheet). Kept for
  data compatibility; `setGoalGroupCollapsed` has no UI caller.
- **The shared goal rows still carry no completion column** (hub `goal`
  schema), so shared chips/sheets cannot show real progress. Needs a hub change.
- **The Android home-screen widget has no goals section** (its native layout
  does not parse them); iOS shows subject goals. Native parity, not the JS
  goals UI.
- **With many headings, the subject sheet mounts one add field per heading.**
  The keyboard-inset work is already limited to the focused field; a
  virtualised list would be the next step.

## QoL

### Done this pass

- **"N more on other days"** under heading task lists (subject sheet sections
  and the heading sheet), so day-scoped counts never read as disappearance.
- **Direct move between headings** from a board task's "…" menu: a linked task
  now offers the other headings of its subject (previously Remove, reopen,
  Add), with an Undo that only fires while its own link is current.
- **Chip popover height cap** so its menu scrolls above the keyboard instead
  of running under it (also the #6 fix).

### Proposed (not implemented)

- **Swipe a goal row to tick it** (reusing the task swipe resolver) and
  **drag to reorder** goals in the sheet instead of Move up/down.
- **Reorder headings**: a heading's `order` is fixed at creation; Move up/down
  in its menu (or a drag) would complete the move/reorder story.
- **Keep an achieved row in place until the sheet closes**, removing the
  fast-double-tap mistick window.
- **Pin the add field at the sheet bottom** (careful with the iOS keyboard).
- **Progress ring on chips** alongside `done/total`.
- **Remember the last opened chip and the scroll position per bucket.**
- **A "new goal" action in the chip long-press menu** to skip the sheet trip.
- **Shared goal completion**: a done column on the hub `goal` rows.
- **Double-tap guard on the shared goal sheet**, like the local one.
- **Delete an untouched "New heading" when its first rename is cancelled.**
- **Hide the empty "+" chip row** once the last goal/heading is gone instead
  of keeping it until the next sheet close.

## Checks

- `npx tsc --noEmit` — clean.
- `npx vitest run` — 110 files / 1141 tests pass.
- New coverage: `src/domain/goalPass3.test.ts` (5),
  `src/components/goalPass3-ui.test.ts` (6), `chipPopover.test.ts` (+1),
  `chipPress.test.ts` (+1), `categories.test.ts` (+1, four updated), and the
  pass-1 pins updated for the corrected confirm wording and the clock guard.

---

## Review: follow-up on the pass-3 commit

A review of `af8b73b` re-checked every pass-3 row in code and found the three
items below, all low and all outside the suites' coverage. All three are fixed,
with tests; `npx tsc --noEmit` is clean and `npx vitest run` passes 110 files /
1144 tests.

| Severity | What | Where | Fixed? |
|---|---|---|---|
| Low | The other-day hint was ungrammatical for a single task ("1 more on other days") and never named what it counted. | `src/components/CategoryGoals.tsx` heading lists | **Yes** — pure `otherDayTasksHint` (`src/domain/goals.ts`) renders "1 more task on another day" / "N more tasks on other days"; used by both lists. Test: `goalPass3.test.ts`; pins in `goalPass3-ui.test.ts`. |
| Low (a11y) | Closing the goal sheet dropped focus to `body` for touch users: `useDialogFocus` captured `document.activeElement` at open, which on iOS is not the tapped button (the reason the chip popover already had an explicit return ref). Keyboard/screen-reader users lost their place after every Close/Back. | `src/components/CategoryGoals.tsx` sheet focus hook | **Yes** — the opener (chip via `chipRefs`, heading row, "+" chip, popover chip) is recorded in `sheetReturnRef` and passed as the hook's fourth argument, mirroring the popover; it is cleared once the sheet has fully closed so a later header-opened sheet cannot focus a stale control. Pins in `goalPass3-ui.test.ts`; related pins updated. |
| Low | Very long subject/heading names overflowed the 256px chip popover: both delete confirms interpolated the name into an unwrapped `<p>`, and the heading/subject menu headers did too (clipped text plus a stray horizontal scroller). The toast message had the same latent issue. | `src/components/CategoryGoals.tsx` confirms and menu headers; `src/state/toast.tsx` | **Yes** — `break-words [overflow-wrap:anywhere]` on both confirm paragraphs (shared by the popover and the sheet copies), both menu headers and the toast message span. Pin in `goalPass3-ui.test.ts`. |

The review's test-quality note is addressed where the decision is extractable:
the hint text is now a pure function with its own tests, not only a source pin.

