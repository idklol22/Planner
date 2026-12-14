# GQ-02 pass 2: goal buttons — bug hunt + quality-of-life

Scope read end to end: goal chips per subject/heading on the day view, the
bottom sheet (standalone, heading, shared read-only), the persistent add field,
the "+" chip, chip long-press menus, move/reorder/delete + Undo, goal
groups/headings with linked tasks (GG/GR lanes), the day board's linked tasks,
persistence/migration, and the overlays that surround them. Read as a daily
user on a small phone: one thumb, keyboard open, app backgrounded, Back button,
midnight, many goals/headings.

Pass-1 findings were read first and none is repeated here. Its fixes were
re-checked in code and in the suites: undo fidelity (single goal + group
keep/delete), link resolution on add, `moveTaskToGoalGroup` validation,
popover clamping/keep-tap/focus return, chip click suppression, the bounded
sheet, backdrop keep-tap, and Escape blur all still hold. One nuance found
while verifying: with a rename input focused, Android Back reaches the input
and cancels the edit (the documented edit-cancel layer), while Backdrop/Close
save it; that is the intended layering, not a regression.

## Findings

| Severity | What | Where | Fixed? |
|---|---|---|---|
| High | Opening a task from a heading/sheet row left the goal sheet on top of it. Portals live above `#root` (`#root` is a `z-index: 1` stacking context), so the sheet (z-70) covered the task page (z-50) and kept its Tab trap, making the task unreachable. | `src/components/CategoryGoals.tsx` `taskRow` | **Yes** — the row closes the sheet/popups before opening the task, and a `hashchange` listener closes them for any task navigation (notification/deep link too). The shared view's goal sheet closes on task navigation as well. Test: `goalPass2-ui.test.ts`. |
| Medium | Rename-from-chip/+ lost keyboard focus: the sheet's dialog-focus effect is passive and ran *after* the rename focus effect, so it moved focus from the rename input to the sheet container (rename field visible, keyboard not up). | `src/components/CategoryGoals.tsx` focus effects | **Yes** — the rename focus is a passive effect declared after both dialog hooks, and the popover trap is declared before the sheet trap so its cleanup (focus to chip) runs first. Pin: `goalPass2-ui.test.ts`. |
| Medium | A chip held longer than ~1.5 s opened its menu at 500 ms but the trailing click arrived after the 1 s suppression window, so releasing opened the sheet and replaced the menu. | `src/components/chipPress.ts`, `CategoryGoals.tsx` chip button | **Yes** — `refreshedChipPress` re-arms the window at pointerup (any hold length), while another chip/idle latch is untouched. Pure tests in `chipPress.test.ts`, wiring pin in `goalPass2-ui.test.ts`. |
| Medium | Changing a task's subject kept its heading link: `updateTask` (task page / task panel), a drag to another day section, and a synced row all left the task listed under a foreign heading and counted in its progress. | `src/state/store.tsx` `updateTask`/`moveTask`; `src/sync/mapping.ts` task merge | **Yes** — a pure `reconcileGoalGroupLink` keeps the link only for a live heading of the task's own subject; local writes and remote rows both apply it. Tests: `goalPass2.test.ts`, `goal-group-mapping.test.ts`. |
| Medium | Load-time orphan pruning only checked that the heading existed, not that it belonged to the record's subject. A goal/task linked to another subject's live heading stayed invisible in both lists (standalone excludes grouped records; the heading lists another subject). | `src/domain/goals.ts` `pruneOrphanGoalGroupLinks` | **Yes** — pruning now uses `resolveGoalGroupLink` (live + same subject), repairing cross-subject links on load. Test: `goalPass2.test.ts`. |
| Medium | IME composition was submitted/cancelled by Enter/Escape in the goal add field and every rename/edit input: confirming a Japanese/Chinese/Korean candidate saved half a word or dropped the edit. | `src/components/GoalAddField.tsx`, `CategoryGoals.tsx` inputs | **Yes** — pure `isComposingKey` (`nativeEvent.isComposing` or keyCode 229) guards all five handlers. Tests: `inlineSave.test.ts`, pins in `goalPass2-ui.test.ts`. |
| Medium | Tapping the goal/task toggle or Add could blur the add field first on touch, committing the draft with the *old* kind (a goal instead of the task just chosen). | `src/components/GoalAddField.tsx` | **Yes** — both controls now keep focus on `pointerdown` as well as `mousedown`, and a blur into the field's own controls no longer settles the draft. Pins in `goalPass2-ui.test.ts`. |
| Medium | With the keyboard opening in a subject sheet, every mounted heading add field reacted to the inset: the last heading's field won `scrollIntoView`, yanking the list to the bottom while the user typed in the field at the top. | `src/components/GoalAddField.tsx` keyboard-inset effect | **Yes** — only the focused field scrolls. Test updated in `goalGroups-ui.test.ts`. |
| Medium | Day keyboard shortcuts still acted under an open dialog: arrows changed the day beneath the goal sheet, `n` opened a hidden task field, `t` jumped to today. | `src/components/AppShell.tsx` key handler | **Yes** — an open `[role="dialog"]` now owns the keyboard, like an open popup already did. Pin: `goalPass2-ui.test.ts`. |
| Medium | Deleting a heading from its sheet's header menu while the list was scrolled down opened the confirmation at the top of the scroll content, off-screen: it read as if nothing had happened. | `src/components/CategoryGoals.tsx` group confirm | **Yes** — the sheet scrolls back to the confirm when it opens. Pin: `goalPass2-ui.test.ts`. |
| Medium | An add-field draft could ride into another heading: closing heading A and reopening heading B within the exit animation reused the same field instance, so text typed for A landed in B. | `src/components/CategoryGoals.tsx` sheet scroll content | **Yes** — the scroll content is keyed per bucket, so A's field commits to A on unmount and B starts fresh at the top. Pin: `goalPass2-ui.test.ts`. |
| Low | Undoing a deletion could regress a stamp when the record had to be recreated: the snapshot's `updatedAt` was replaced with `now` even when the snapshot was newer (another device's clock ahead), losing last-write-wins at the hub. | `src/domain/goals.ts` `restoreGoalGroupDelete` | **Yes** — `newerStamp(now, item.updatedAt)` like the other undo paths. Test: `goalPass2.test.ts`. |
| Low | Undoing a deleted heading put a task's old heading link back even after that task had been moved to another subject, creating a cross-subject link. | `src/domain/goals.ts` `restoreGoalGroupDelete` | **Yes** — restored task links are reconciled against the restored headings; a task's subject is never changed by the Undo. Test: `goalPass2.test.ts`. |
| Low | An "Out"/"Remove from heading" Undo relinked unconditionally: if the task had been linked to a newer heading first, the old Undo stole it back. | `src/components/CategoryGoals.tsx`, `TaskRow.tsx` | **Yes** — pure `canRestoreTaskLink` (live, unlinked) guards the relink against the current store data. Test: `goalPass2.test.ts`, pins in `goalPass2-ui.test.ts`. |
| Low | The home-screen widget kept goals of archived or deleted subjects: they were hidden in the app but stayed on the widget (a remotely deleted subject never tombstones its local-only goals). | `src/lib/widget.ts` `buildWidgetProfile` | **Yes** — goals of archived/deleted categories are filtered; unknown legacy category ids stay. Test: `widget.test.ts`. |
| Low | Deleting a subject from the categories page only counted tasks in its confirmation; its goals and headings were also tombstoned (Undo can restore them) with no mention. | `src/domain/categories.ts`, `CategoriesView.tsx` delete dialog | **Yes** — `countCategoryGoalItems` feeds "…and its N tasks, M goals, K headings?" Tests: `categories.test.ts`, pin in `goalPass2-ui.test.ts`. |
| Low | A chip long-press gave no feedback when its menu opened, unlike drag pickup and ticks. | `src/components/CategoryGoals.tsx` | **Yes** (QoL) — a light `tap()` haptic when the hold fires. |
| Low | Ticking a goal left its options menu attached to an id that moved to the achieved lane (invisible, or reappearing there after expanding achieved). | `src/components/CategoryGoals.tsx` goal row | **Yes** — ticking closes the row's menu. |
| Low | A pending chip long-press could still fire after the user pressed a key on the chip. | `src/components/CategoryGoals.tsx` chip button | **Yes** — keydown cancels the hold timer as well as clearing the latch. |
| Low | The chip popover did not follow the visual viewport when iOS *scrolled* the page under the keyboard (only resize/scroll of the layout viewport were watched), so it could drift under the keyboard. | `src/components/CategoryGoals.tsx` placement effect | **Yes** — `visualViewport` scroll is watched too. Pin: `goalPass2-ui.test.ts`. |
| Low | A sheet switch (`openSheet`) cleared rename/goal-edit state without saving it; on a path where blur does not fire (chip tap on iOS) the typed name was dropped. | `src/components/CategoryGoals.tsx` | **Yes** — `flushEdits` saves goal/heading/subject edits before `openSheet`, `createGroup` and `renameGroupInSheet`. Pin: `goalPass2-ui.test.ts`. |
| Low | A double-tap on a chip opened the sheet and immediately closed it: the second tap landed on the full-screen backdrop. | `src/components/CategoryGoals.tsx` | **Yes** (QoL) — backdrop taps within 350 ms of a fresh open are ignored; the Close button still closes at once. Pin: `goalPass2-ui.test.ts`. |
| Low | After Close/Backdrop the focused add field stayed live under the closing sheet, still accepting text for the exit frame and keeping the keyboard up. | `src/components/CategoryGoals.tsx` `closeSheet` | **Yes** — the focused add input is blurred (draft commits at once). Pin: `goalPass2-ui.test.ts`. |
| Low | The shared goal sheet scrolled its own header/Close away on a long list. | `src/components/SharedView.tsx` | **Yes** (QoL) — fixed header, the goal rows scroll under it. Pin: `goalPass2-ui.test.ts`. |
| Low | Reordering goals stamped plain `now`, which could regress an existing (future) stamp on a row. | `src/domain/goals.ts` `applyGoalOrder`, store `reorderGoals` | **Yes** (QoL/consistency) — the lane renumbering lives in a pure helper using `newerStamp`; unchanged rows keep identity. Test: `goalPass2.test.ts`. |
| Low | The sheet's Escape handler captured an old `closeSheet` (it did not re-subscribe when a heading/subject rename started), so a Back after the input lost focus could close without saving. | `src/components/CategoryGoals.tsx` Escape effect | **Yes** — `editingGroup`/`editingSubject` are dependencies. Pin: `goalPass2-ui.test.ts`. |

### Checked and deliberately left (verified behaviour, not new bugs)

- **Back while a rename/add field is focused** cancels the edit/draft (the
  documented edit-cancel layer), while Backdrop/Close/outside taps save. This
  is unchanged and consistent across goal edit, heading/subject rename and the
  persistent add field.
- **A tick can still mistick the next row on a very fast double tap** (the row
  moves to achieved and the next slides under the finger). A time guard would
  also swallow intentional fast sequential ticking; the clean fix is keeping
  the achieved row in place until the sheet closes. Listed for a later pass
  (already noted in pass 1).
- **Group/heading `collapsed`** is intentionally not read by the day view or
  the sheet (GR-01 design: chips are always compact, content lives in the
  sheet). The field is kept for data compatibility.
- **Goals/goal-groups do not sync** and the shared view's goal rows carry no
  completion column (hub schema), so shared chips read `0/N` for hub goals.

## QoL

### Done this pass

- Long-press haptic on a chip (matches drag pickup).
- Backdrop double-tap guard so a chip double-tap leaves the sheet open.
- The goal options menu and a heading delete confirmation scroll into view.
- Sheet content is per-bucket: drafts cannot ride to another heading and each
  bucket opens at the top.
- The shared goal sheet keeps its header/Close fixed while goals scroll.
- The focused add field is blurred on close, settling its draft immediately.

### Proposed (not implemented)

- **Reorder headings**: the heading menu has rename/delete only; `order` is
  set at creation and can never change. Move up/down (or long-press drag) in
  the heading menu would complete the move/reorder story.
- **Move a linked task straight to another heading** from the board task's
  "…" menu (today: Remove from heading, then reopen the menu to Add).
- **Keep the achieved row visible in place until the sheet closes**, so an
  accidental tick is a second tap away (also removes the mistick window).
- **"N on other days" hint** on a heading row/chip: task counts are
  day-scoped, so a task moved to tomorrow seems to vanish from the heading.
- **Remember scroll per bucket** instead of resetting to the top on Back.
- **A "new goal" action in the chip long-press menu** (one less trip through
  the sheet for a quick add).

## Checks

- `npx tsc --noEmit` — clean.
- `npx vitest run` — 107 files / 1122 tests pass.
- New coverage: `src/domain/goalPass2.test.ts` (9),
  `src/components/goalPass2-ui.test.ts` (17), `chipPress.test.ts` (+1),
  `inlineSave.test.ts` (+2), `widget.test.ts` (+1),
  `categories.test.ts` (+1), `goal-group-mapping.test.ts` (+1 and updated
  fixtures). Existing GG/GR pins updated only where the pinned behaviour was
  deliberately strengthened (Out Undo guard, task opener, add-field inset
  scroll, haptics import).

---

## Review: follow-up on the pass-2 commit

A review of commit `93b6eea` re-checked every pass-2 row and found three items
below the test suites' coverage. All three are fixed, with tests;
`npx tsc --noEmit` is clean and `npx vitest run` passes 108 files / 1127 tests.

| Severity | What | Where | Fixed? |
|---|---|---|---|
| Medium | The chip double-tap guard covered only the backdrop. The sheet panel is a later sibling painted above it, so the second tap of a normal double tap (200-300 ms, while the entrance is 240 ms) could hit the header Close/Rename/Delete, a goal tick or title, the options button or the add field - the exact accidental actions the guard exists to prevent. The UI pin only checked the backdrop expression, so it passed while this path was broken. | `src/components/CategoryGoals.tsx` sheet surface | **Yes** - `sheetTapIgnored(openedAt, now)` is a pure helper (`src/components/sheetTap.ts`, with the constant) and both the backdrop's click and the sheet's `onPointerDownCapture`/`onClickCapture` consult it; taps inside the fresh-open window are swallowed on the sheet too. Tests: `sheetTap.test.ts` (4, including the boundary and a backwards clock jump), pin in `goalPass2-ui.test.ts` that the sheet surface - not just the backdrop - consults it. |
| Low | Both heading-delete paths ("Keep items" and "Delete items") ended with `setSheetTarget(null)` instead of `closeSheet()`, skipping the pass-2 close cleanup: saving an in-progress edit, clearing a pending focus-add, blurring the add field (draft commit + keyboard drop) and resetting `addRevealed`. | `src/components/CategoryGoals.tsx` `groupDeleteConfirm` | **Yes** - both handlers now call `closeSheet()` (safe once the group is tombstoned); pin in `goalPass2-ui.test.ts` checks both and that no direct `setSheetTarget(null)` remains there. |
| Low | The sheet's Escape listener still closed over stale rename drafts. It re-subscribed on `editingGroup`/`editingSubject`, but `closeSheet` saves through `saveGroupTitle`/`saveSubjectName`, which read `groupDraft`/`subjectDraft` from the render that created the listener. If a rename input lost focus without a React blur (iOS background/rotation), Back saved the title as it was when the rename started. | `src/components/CategoryGoals.tsx` Escape effect | **Yes** - both drafts are dependencies of the listener (cheap to re-subscribe), so it always saves what was typed; pin in `goalPass2-ui.test.ts` on the dependency list. |

The review's test-quality note is addressed where the decision is
extractable: the fresh-open window is now a pure function with its own tests,
not only an exact source-string pin.

