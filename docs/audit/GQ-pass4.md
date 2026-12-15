# GQ-04 pass 4: goal buttons — bug hunt + quality-of-life

Scope read end to end: the day-view goal chips (one per subject/heading), the
bottom sheet (standalone, heading, shared read-only), the persistent add field,
the "+" chip, chip long-press menus, heading reorder, move/delete + Undo, goal
groups/headings with linked tasks (GG/GR lanes), the day board's linked tasks,
the home-screen widget payload, persistence/migration of old goals, and the
overlays around them. Read as a daily user on a small phone: one thumb, keyboard
open, app backgrounded, Back button, midnight, many goals/headings.

`docs/audit/GQ-pass1.md`, `GQ-pass2.md` and `GQ-pass3.md` were read first; none
of their findings is repeated. Their fixes were re-checked in code and in the
suites: undo fidelity (goal + heading keep/delete), link resolution on add and
on every category change, load-time pruning, IME guards, add-field focus/inset
scroll, the bounded sheet, per-bucket content, the sheet-surface double-tap
guard, Escape layering, popover placement/height cap, chip click suppression,
focus return to the sheet opener, the other-day hint, and the direct
heading-to-heading task move all still hold.

## Findings

| Severity | What | Where | Fixed? |
|---|---|---|---|
| Medium | The sheet's focus trap and its Escape listener were keyed on `shownSheet`, which is deliberately kept after the sheet fully closes so the exit animation can render its content. The trap's `open` flag therefore stayed true for good: reopening the same chip never re-ran the hook, so the second and later opens had no initial focus and no Tab containment (focus stayed on the day behind the sheet). | `src/components/CategoryGoals.tsx`; `src/components/shared/dialogFocus.ts` | **Yes** — `dialogFocusActive(sheetTarget, closing)` is now the hook's flag and the Escape effect keys on `sheetTarget`. Pure test in `dialogFocus.test.ts`; pins in `goalPass4-ui.test.ts` (pass-2/3 pins updated). |
| Medium | Undoing a goal (or heading) deletion after its subject was deleted in the meantime revived the record under a tombstoned subject: no chip, sheet or list ever renders it, so the Undo silently created invisible live data. | `src/domain/goals.ts` `restoreGoal`, `restoreGoalGroupDelete` | **Yes** — both refuse when `goalSubjectExists` is false (archived subjects still restore; their goals are kept for a later restore). Tests in `goalPass4.test.ts`. The subject's own Undo still restores everything. |
| Medium | The subject Undo could clobber a record another Undo (or a synced row) had changed after the delete: it matched by id only, so a task/goal revived from its own toast was re-deleted by the older category toast. | `src/domain/categories.ts` `undoCategoryDelete` | **Yes** — a record is restored only while it is still the exact post-delete record; anything newer stays. Test in `goalPass4.test.ts`. |
| Medium | `addGoal`/`addGoalGroup` accepted a subject deleted since the field opened (a remote category delete, or an unmount flush after one), committing goals/headings where nothing can ever show them. | `src/state/store.tsx`; `src/domain/goals.ts` `goalSubjectExists` | **Yes** — both bail before minting an id. Helper tested in `goalPass4.test.ts`; store pins in `goalPass4-ui.test.ts`. |
| Medium | Occurrences of a recurring task never inherited its heading link, so a task in a heading appeared there on its first day only: later occurrences were on the board but missing from the heading list and progress. | `src/domain/recurrence.ts` `materializeOccurrences`; `src/state/store.tsx` `materialize` | **Yes** — the link is copied and reconciled against the live headings. Tests in `goalPass4.test.ts`; store pin in `goalPass4-ui.test.ts`. |
| Medium | The goal sheet is fixed to the layout viewport's bottom while iOS shrinks only the visual viewport for the keyboard. In a short sheet (empty heading, no goals) the add field and a goal edit sat under the keyboard with no scroll range to rescue them. | `src/components/CategoryGoals.tsx`; `src/lib/keyboard.ts` | **Yes** — height-only `keyboardOverlap`/`useKeyboardOverlap` (offsetTop ignored on purpose: scrolling the page must not drop the sheet back) pads the sheet by the overlap while it is mounted. Pure tests in `keyboard.test.ts`; pin in `goalPass4-ui.test.ts`. |
| Low | The shared read-only goal sheet dropped focus to `body` on close and had no fresh-open tap guard: a normal double tap on a chip opened and immediately closed it. | `src/components/SharedView.tsx` | **Yes** — explicit return ref for the chip, plus `sheetTapIgnored` on the backdrop and sheet surface. Pin in `goalPass4-ui.test.ts`. |
| Low | The goal title and heading task title buttons were ~34px tall inside their 44px row: a short touch target next to the 44px tick and options. | `src/components/CategoryGoals.tsx` | **Yes** — `min-h-11` on both. Pin in `goalPass4-ui.test.ts`. |
| Low (a11y) | "Delete items" and "Delete subject" inside the alertdialog confirms carried `role="menuitem"`, and a confirmation opened without moving focus. | `src/components/CategoryGoals.tsx` | **Yes** — the roles are gone and Cancel autofocuses. |
| Low | Subject Rename/Delete in the sheet header left a goal options menu (or delete confirm) open underneath, two live layers at once. | `src/components/CategoryGoals.tsx` | **Yes** — both clear the other layer before starting. |
| Low | Every subject's chip row was announced as "Goals", indistinguishable in a screen reader's landmark list. | `src/components/CategoryGoals.tsx` | **Yes** — "Goals for \<subject\>". |
| Low (QoL) | A heading's `order` was fixed at creation: no way to move or reorder headings anywhere, while goals already had Move up/down. Proposed in passes 1–3, implemented now. | `src/components/CategoryGoals.tsx`; `src/domain/goals.ts`; `src/state/store.tsx` | **Yes** — Move up/down in the heading sheet's menu and the chip popover's heading menu (bounded, with a haptic), via `reorderGoalGroups`/`applyGoalGroupOrder`. Tests in `goalPass4.test.ts`; pins in `goalPass4-ui.test.ts`. |

### Checked and deliberately left (verified behaviour, not new bugs)

- **A goal Undo into an archived subject still restores it.** Archived
  subjects are restorable and keep their goals; only a tombstoned subject is
  refused (a goal under it would be unreachable forever).
- **Goals whose subject record was dropped by the tolerant loader stay
  preserved but unreachable.** There is no "goals Inbox", and deleting them
  would be data loss; a later category record with the same id shows them again.
- **A very fast double tap on a goal tick can still mistick the row that slides
  under the finger.** A time guard would also swallow intentional fast ticks;
  the clean fix is keeping the achieved row in place until the sheet closes
  (listed below).
- The pass-3 "deliberately left" items (heading `collapsed` unused, shared goal
  rows without a completion column, Android widget without goals, one add field
  per heading) were re-checked and are unchanged; not repeated here.

## QoL

### Done this pass

- **Heading reorder**: Move up/down in both heading menus (sheet header and chip
  popover), disabled at the ends, renumbering only what moved and never
  regressing a stamp.
- **Keyboard lift** for the goal sheet, so short sheets stay usable with the
  keyboard open (also the Medium fix above).
- **Shared goal sheet**: focus returns to its chip and the double-tap guard now
  matches the local sheet.

### Proposed (not implemented)

- **Swipe a goal row to tick it** (reusing the task swipe resolver) and **drag
  to reorder** goals in the sheet instead of Move up/down.
- **Keep an achieved row in place until the sheet closes**, removing both the
  fast-double-tap mistick window and the focus loss after a tick.
- **Remember the last opened chip and the scroll position per bucket**, so
  coming back from a task page lands where you left.
- **A "New goal" action in the chip long-press menu** (one less trip through
  the sheet).
- **Pin the add field at the sheet bottom** instead of at the end of a long
  list (careful with the iOS keyboard).
- **Progress ring on chips** alongside `done/total`.
- **Shared goal completion**: a done/achieved column on the hub `goal` rows.
- **Undo for moving a goal between buckets** that also restores its old
  position.
- **Remember the goal/task kind** chosen in a heading's add field.
- **Move "+ New heading" nearer the add field**: with many headings it is a
  long scroll away at the bottom of the subject sheet.

## Checks

- `npx tsc --noEmit` — clean.
- `npx vitest run` — 112 files / 1164 tests pass.
- New coverage: `src/domain/goalPass4.test.ts` (10),
  `src/components/goalPass4-ui.test.ts` (7), `dialogFocus.test.ts` (+1),
  `keyboard.test.ts` (+2); `goalPass2.test.ts`'s stamp fixture now carries its
  subject. Existing pins updated only where the pinned behaviour changed
  (sheet focus/Escape keys, shared sheet focus call).

---

## Review follow-up

A review of `62a9d08` re-checked every pass-4 row in code and found no high or
medium issue: the four items below are all low and outside the suites'
coverage. All four are fixed, with tests; `npx tsc --noEmit` is clean and
`npx vitest run` passes 112 files / 1167 tests.

| Severity | What | Where | Fixed? |
|---|---|---|---|
| Low | The keyboard lift ignored `visualViewport.offsetTop`: the sheet is anchored to the layout viewport's bottom, so when iOS panned the page under the keyboard the padding exceeded the real overlap and could squeeze the scroll area (and the add field) to a sliver. | `src/lib/keyboard.ts`; `src/components/CategoryGoals.tsx` | **Yes** — `keyboardOverlap` is the offsetTop-aware `keyboardInset`, and `useKeyboardOverlap` follows the visual viewport's `scroll` as well as `resize`. Tests in `keyboard.test.ts`; pin in `goalPass4-ui.test.ts`. |
| Low (a11y) | Moving between buckets inside the open sheet unmounted the tapped heading row and dropped focus to `body` while the sheet stayed modal. | `src/components/CategoryGoals.tsx` `openSheet` | **Yes** — a switch while the sheet is already open applies the new target and focuses the sheet panel (only its keyed content remounts). Pin in `goalPass4-ui.test.ts`. |
| Low (a11y) | Cancel autofocuses in the delete confirms, but dismissing one unmounted the focused button and left focus on `body`. | `src/components/CategoryGoals.tsx` | **Yes** — Cancel and both Escape branches hand focus back to the surviving container (the sheet, else the chip popover). Pin in `goalPass4-ui.test.ts`. |
| Low (UX) | Materialised recurring copies carry the heading link, so a daily repeat flooded the "N more tasks on other days" hint (the widget materialises a week, the calendar months) and read as hidden work. | `src/domain/goals.ts` `tasksInGroupOnOtherDays` | **Yes** — `seriesId` copies are excluded; the template stands for its series. Test in `goalPass4.test.ts`. The delete confirm still counts every linked copy. |

The review's test-quality note is addressed where a decision is extractable:
the keyboard geometry and the series hint are pure tests, and the focus
hand-offs are source pins. A new pin also covers the earlier pass-4 a11y
choices (confirm actions without `menuitem` roles, Cancel autofocus, header
layer clearing, the "Goals for \<subject\>" label).

REMAINING HIGH/MED: 0
