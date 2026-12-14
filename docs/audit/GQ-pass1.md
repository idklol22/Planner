# GQ-01 pass 1: goal buttons — audit findings

Scope audited end to end: goal chips per subject/heading on the day view, the
bottom sheet (standalone + heading), the persistent add field, the "+" chip,
the chip long-press menu, move/reorder/delete + undo, goal groups/headings
with linked tasks (GG/GR lanes), the day board's linked tasks, the shared
read-only view, and persistence/migration of old goals. Phone-first reading:
one thumb, keyboard open, small screen, Android Back, midnight rollover.

No `docs/audit/GQ-pass*.md` existed before this pass. The GG-01 and GR-01
review fixes were re-verified in code and tests (one add path, draft
lifecycle with frozen dates, empty categories take no space, untouched
"New heading" reuse, 44px targets, date-scoped heading tasks, orphan-link
pruning + local-only wire link, Back-to-subject sheet, subject archive on
delete, portalled chip popover, dialog focus to the sheet container,
subject/heading wording). All of those hold; items 2–3 below are gaps the
earlier undo work left behind.

## Findings

| Severity | What | Where | Fixed? |
|---|---|---|---|
| High | Goal sheet had no height bound (`max-h`). With many goals/headings the sheet grew past the top of the phone screen: the header (Close, Rename, Delete) and the backdrop left the viewport, and the internal `flex-1 min-h-0` scroll area never engaged because it only scrolls against a bounded height. On `md:` (centred) the same overflow clipped the top. | `src/components/CategoryGoals.tsx` (sheet container) | **Yes** — sheet is now `max-h-[92dvh]` (same bound the shared sheet already had). Test: `goalAudit-ui.test.ts`. |
| High | Undoing a heading deletion restored whole pre-delete record copies. In "keep" mode the heading's tasks stay live on the board and its goals stay live standalone, so a tick/rename made in the 5s before tapping Undo was silently reverted (done flags, titles, achieved state), despite the comment claiming later edits survive. | `src/domain/goals.ts` `restoreGoalGroupDelete` | **Yes** — restore now takes every field from the current record and restores only the deletion + group link (stamp via `newerStamp`). Tests in `goalAudit.test.ts`. |
| High | Undoing a single goal deletion resurrected the snapshot verbatim, including its `groupId`. If the heading was deleted in between ("delete goal in heading" → "delete heading" → tap the goal toast's Undo), the goal came back inside a dead heading: no standalone list shows it and a deleted heading has no chip — an invisible goal until the load-time orphan prune happens to rescue it on the next reload. | `src/domain/goals.ts` `restoreGoal` | **Yes** — same preserve-current-fields rule, and a dead heading link falls back to a standalone goal of its subject. Tests in `goalAudit.test.ts`. |
| Medium | The sheet task row's **Out** button unlinked a task from its heading with no Undo, and nothing anywhere offered a way back in (the only link control was inside the rendered heading the task had just left). One mis-tap stranded the link for good in the UI. | `src/components/CategoryGoals.tsx` `taskRow`; `src/components/TaskRow.tsx` (board row) | **Yes** — Out now toasts **Undo** (relinks), and the board task's "…" menu gained **Add to heading \<name\>** entries for headings of its own subject plus **Remove from heading** (also with Undo), so board ↔ heading linking works both ways. Tests: `goalAudit-ui.test.ts`, domain link rules already covered. |
| Medium | Android Back (dispatched as Escape) could never close the goal sheet while the add field was focused. Escape cancelled the draft but left the input focused; the sheet's Escape handler defers to any focused sheet input, so every later Back repeated the cancel. The only exits were the on-screen Close button or tapping the backdrop. | `src/components/GoalAddField.tsx` `onKeyDown` | **Yes** — Escape now cancels **and blurs**, so the next Back/Escape closes the sheet (first press still only drops the draft, matching the layering for edits). Test: `goalAudit-ui.test.ts`. |
| Medium | A subtask carrying `goalGroupId` itself was missed by both the delete snapshot and "delete items": the seed set only took top-level linked tasks, then walked descendants. So "delete items" left such a subtask alive (still linked to a tombstoned heading) while "keep" unlinked it — the two modes and the snapshot disagreed about the same record. | `src/domain/goals.ts` `goalGroupDeleteSnapshot`, `deleteGoalGroup` | **Yes** — any live task carrying the link seeds the set in both places. Tests in `goalAudit.test.ts`. |
| Medium | Adds trusted their heading link blindly. A goal/task committed from a field whose heading had been deleted since the field opened (unmount/visibility/day-change commits, stale sheet) landed in a dead or foreign heading — invisible goals (standalone lists exclude grouped goals; dead headings have no chip) or tasks linked under the wrong subject. | `src/state/store.tsx` `addGoal`/`addTask` | **Yes** — both resolve the link through new pure `resolveGoalGroupLink` (live group, same subject) and fall back to a visible bucket (standalone goal / unlinked board task) instead of stranding the record. Tests in `goalAudit.test.ts`. |
| Medium | `moveTaskToGoalGroup` accepted any link: onto a subtask (headings list top-level tasks only, so the link would be invisible) and across subjects (task shown under a foreign heading, counted in its progress). | `src/domain/goals.ts` `moveTaskToGoalGroup` | **Yes** — linking now requires a top-level task and a heading of the task's own subject; unlinking (`null`) always works so pre-existing bad links remain escapable. Tests in `goalAudit.test.ts`. |
| Medium | A category's chip popover stayed open behind another category's sheet. The outside-tap handler exempted **every** `[data-goal-menu-trigger]` on the page, including other categories' chips; tapping one closed nothing, opened its sheet over the stale popover, and the popover reappeared when the sheet closed. | `src/components/CategoryGoals.tsx` (outside-tap handler) | **Yes** — the exemption is now scoped to triggers inside this instance's own chip row or sheet. Test: `goalAudit-ui.test.ts`. |
| Low | Moving a goal (out of its heading, to another heading/subject) gave no feedback — the row simply vanished from the sheet, reading exactly like a deletion. | `src/components/CategoryGoals.tsx` goal overflow menu | **Yes** — each move now toasts its destination ("Moved to \<heading\>", "Moved to \<subject\> goals", …). Test: `goalAudit-ui.test.ts`. |
| Low | The chip long-press timer armed on any pointer button, including right-click; the resulting `pressFired` flag could then swallow a later keyboard-activated click on the chip. | `src/components/CategoryGoals.tsx` chip button | **Yes** — secondary mouse buttons no longer arm the long-press. Tests: `goalAudit-ui.test.ts` (+ updated pin in `goalChips-ui.test.ts`). |
| Low | `pendingFocusAdd` was never cleared on close: a header "Add goal" focus that failed to land (sheet replaced/deleted before mount) would fire on the next manual sheet open and yank focus into the field unasked. | `src/components/CategoryGoals.tsx` `closeSheet` | **Yes** — cleared on close. Test: `goalAudit-ui.test.ts`. |
| Low | Shared goal chips counted goals with a `deletedAt` stamp (defence in depth: the hub already filters its rows, but a widget-sourced or older snapshot may not). | `src/shared/model.ts` `sharedGoalChips` | **Yes** — deleted goals are excluded before grouping. Test in `src/shared/model.test.ts`. |
| Low | Long shared goal titles were truncated to one line in the read-only sheet, so a partner's long goal could not be read in full. | `src/components/SharedView.tsx` goal sheet | **Yes** — titles now wrap (`break-words`). |
| Low (QoL) | A goal tick gave no haptic, unlike a task tick (`TaskCheck` buzzes on check). | `src/components/CategoryGoals.tsx` goal tick | **Yes** — achieving a goal now calls the same `success()` haptic. |
| Low (QoL) | A fully-done chip looked identical to a pending one except for the counts. | `src/components/CategoryGoals.tsx`, `src/components/SharedView.tsx` chips | **Yes** — completed chips (local and shared) show a check before the count. |

### Checked and deliberately left (verified behaviour, not bugs)

- **Goals/goal-groups do not sync and do not appear in the shared view** — by
  design. The shared view's goal chips show the hub's separate period-metric
  goal rows. Those rows carry no completion column (`supabase/migrations`
  `goal` table: period/metric/target/scope only), so shared chips read `0/N`;
  fixing that needs a hub/schema change, listed under proposed QoL below.
- **Empty subjects show no chip row** (GG review 3): goals remain reachable
  via the header "Add goal" menu item, which opens the subject sheet focused
  on the add field. A permanent "+" row per empty subject was rejected for
  screen space; the sheet's "+ New heading" covers heading creation.
- **Un-achieving returns a goal to its old position** (`achievedAt` cleared,
  `order` kept). That is the right behaviour for an accidental untick; after
  an intervening reorder a returned goal can land mid-list (orders are only
  renumbered within the open lane by `reorderGoals`). Predictable-append on
  unachieve was considered and rejected for breaking untick-restore.
- **Midnight rollover**: `AppShell` rolls a followed "today" at midnight and
  on resume; heading task lists/counts re-scope to the new day and an unsent
  add draft commits to the day it was typed for (frozen-date rule).
- **Rotation/resume**: sheets are `dvh`-bounded and fixed; the chip popover
  repositions on resize/scroll; drafts commit on backgrounding; edits save on
  outside-tap blur. Back button layering (confirm → menu → edit cancel →
  sheet → view) verified for the goal sheet, chip popover and shared sheet.

### Low items not fixed

- **Rapid double-tap on a goal tick can mistick the next goal**: achieving
  removes the row, so the next row slides up under the finger. A guard would
  also swallow intentional fast sequential ticking; the real fix (keep the
  achieved row in place until the sheet closes) changes the sheet's
  open/achieved split design. Proposed for a later pass.
- **Duplicate subject/heading names** are indistinguishable on chips (same
  title dot, differing only by counts). Categories allow duplicates today;
  a disambiguating suffix or duplicate warning is a product decision.
- **Cancelling the rename of a brand-new heading leaves the empty
  "New heading" chip** on the day view (reused by the next "+" tap, deletable
  by long-press). Deleting it on cancel would need create-site tracking.
- **Subject rename inside the chip popover** can sit under the keyboard on
  small phones when the keyboard doesn't resize the layout viewport (iOS);
  renaming from the sheet header avoids it. Moving popover rename into the
  sheet (as heading rename already does) is the clean fix.
- **Background behind the sheet is not `inert`** for screen readers (Tab is
  trapped by `useDialogFocus`; same pattern as the other sheets).
- **Duplicating a heading-linked task** copies the link too, so the copy
  joins the heading silently. Consistent with duplicate-keeps-everything,
  but worth a conscious decision.

## QoL

### Done this pass

- Haptic tick on achieving a goal (matches task ticks).
- Completed chips (local + shared) show a check.
- Board tasks can join/leave headings from their own "…" menu; sheet "Out"
  is undoable.
- Move-goal actions confirm their destination with a toast.

### Proposed (not implemented)

- **Swipe a goal row to tick it** in the sheet, reusing the task-row swipe
  machinery (the goal rows are a separate, simpler component today).
- **Drag to reorder** goals in the sheet, replacing Move up/down in the
  overflow menu (long-press drag like board tasks would fit the thumb model).
- **Pin the add field at the sheet bottom** instead of at the end of a long
  list — needs care on iOS, where a fixed footer can hide under the keyboard
  (the current in-scroll field survives via `scrollIntoView`).
- **Progress ring on chips** in place of/alongside `done/total` text.
- **Remember the last opened chip** per subject and reopen/restore it after
  the task page or a rotation.
- **Shared-view goal completion**: add a done/achieved column to the hub
  `goal` rows so shared chips/sheet marks can reflect real progress.
- Delete a still-untouched "New heading" when its first rename is cancelled,
  and a light haptic when a chip long-press fires.

## Checks

- `npx tsc --noEmit` — clean.
- `npx vitest run` — 103 files / 1064 tests pass, including new
  `src/domain/goalAudit.test.ts` (9), `src/components/goalAudit-ui.test.ts`
  (10) and the shared-chips deleted-goal case.
- Existing GG/GR suites (`goalGroups`, `goalChips`, both UI suites) pass
  unchanged except one pinned handler string in `goalChips-ui.test.ts`,
  updated for the primary-button guard above.

---

## Addendum: follow-up review of the pass-1 commit (same pass)

A second read of the pass-1 commit against the spec found the correction
below plus the items in this table. All are fixed with tests
(`goalAudit.test.ts`, `goalChips-ui.test.ts`, `goalChips.test.ts`,
`shared/model.test.ts`, new `chipPress.test.ts`, `goalAudit-ui.test.ts`).

**Correction to row 1 above:** the sheet-height bound already existed in CSS
(`.goal-sheet { max-height: 92dvh }` in `src/index.css`, unlayered, so it
applied to the sheet container before pass 1). The `max-h-[92dvh]` utility
added in pass 1 duplicates that bound explicitly at the component — harmless
and kept — but the "unbounded sheet" High does not stand as written; the
pre-pass sheet was already bounded and its internal scroll area did engage.

| Severity | What | Where | Fixed? |
|---|---|---|---|
| Medium | Closing the sheet via the backdrop or Android Back while renaming a heading/subject lost the typed name: `closeSheet` saved only goal edits, and those paths unmount the rename input without a blur. The chip-popover subject rename had the same loss on outside-tap dismiss. | `src/components/CategoryGoals.tsx` `closeSheet`, `closeAllPopups` | **Yes** — both now save the in-progress rename (cancel flag still honoured), matching goal-edit and blur-save behaviour. |
| Medium | Escape (incl. Android Back) inside the popover's subject-rename input was intercepted by the capture-phase popup handler, which closed the whole menu, dropped the typed name and left `editingSubject` stuck on for the next open. | `src/components/CategoryGoals.tsx` (popup Escape effect) | **Yes** — the handler now defers to an input focused inside the popover; the input cancels the edit and keeps the menu. |
| Medium | The long-press click-suppression latch (`pressFired`) survived a press released outside the chip (no click arrived to clear it) and then swallowed the next genuine activation — including keyboard/screen-reader clicks, which have no pointer events to reset it. The pass-1 primary-button guard did not cover this path (its own row cited the keyboard-click swallow). | `src/components/CategoryGoals.tsx` chip button | **Yes** — suppression is now chip-scoped and time-scoped (`src/components/chipPress.ts`, 1s window), also armed by the context-menu path. Pure-helper tests included. |
| Medium | Domain writes stamped plain `now`: with a future-dated hub row (other device's clock ahead), a heading "delete items" tombstone or unlink/move could carry an older stamp than the stored row, lose last-write-wins at the hub, and the task would resurrect/link wrong on next sync. | `src/domain/goals.ts` `moveGoalToSubject`, `moveTaskToGoalGroup`, `deleteGoalGroup` | **Yes** — `updatedAt` goes through `newerStamp` (as the store's task/goal mappers already did); `deletedAt` keeps the caller's stamp. |
| Low | Undoing a "keep" heading deletion re-grouped a goal under its old heading even if the goal had meanwhile been moved to another subject's standalone list, stranding it in a bucket no list renders. `restoreGoal` likewise kept a live heading link whose subject no longer matched the goal's. | `src/domain/goals.ts` `restoreGoalGroupDelete`, `restoreGoal` | **Yes** — group undo restores the subject with the heading; single-goal restore resolves the link via `resolveGoalGroupLink` (live + same subject, else standalone). |
| Low | Blank stored subject/heading names (legacy/corrupt rows) rendered as empty chips; shared chips also ignored the categories' `order` field in favour of array position. | `src/domain/goals.ts` `goalChipsForCategory`; `src/shared/model.ts` `sharedGoalChips` | **Yes** — blank names fall back to "Goals"/"Heading"; shared chips sort by `order` when numeric. |
| Low | The sheet backdrop carried no keep-tap marker, so with a task field open behind the sheet the day view's outside-tap guard could commit that field and swallow the tap meant to close the sheet (two taps to close). | `src/components/CategoryGoals.tsx`, `src/components/SharedView.tsx` backdrops | **Yes** — backdrops are now `data-inline-add-keep-tap`, like every other sheet control. |
| Low | Long goal/task titles inside the sheet were truncated to one line (`day-title-wrap` ellipsis), so a long goal could not be read in full without entering edit mode. | `src/components/CategoryGoals.tsx` sheet rows | **Yes** — sheet titles wrap anywhere (`break-words`), achieved/done shown with a plain strike; the board rows keep their one-line design. |
| Low | The subject-delete confirm said goals/headings are kept but omitted that archiving also hides the subject's tasks from the day. | `src/components/CategoryGoals.tsx` `subjectDeleteConfirm` | **Yes** — confirm now states tasks are hidden while archived. |
| Low | The goal edit input got no `scrollIntoView` on focus, so editing a goal low in the sheet could leave it under the keyboard. | `src/components/CategoryGoals.tsx` edit input | **Yes** — focus scrolls it to centre, like the add field. |
| Low | An empty heading sheet showed a bare add field with no explanation. | `src/components/CategoryGoals.tsx` heading sheet | **Yes** — "No goals or tasks in this heading yet…" empty state, mirroring the subject sheet. |
| Low | Chip popover could sit under the keyboard when it didn't resize the layout viewport (pass-1 report, "not fixed"); it also had no Tab trap. | `src/components/CategoryGoals.tsx` popover placement/focus | **Yes** — placement now clamps to the visual viewport (and re-places on its resize); Tab is trapped in the popover via `useDialogFocus`, returning focus to the chip. (Renaming from the sheet header remains available and unaffected.) |

### Checks (after the follow-up)

- `npx tsc --noEmit` — clean.
- `npx vitest run` — 104 files / 1082 tests pass; new coverage in
  `chipPress.test.ts` (3), `goalAudit.test.ts` (+4),
  `goalAudit-ui.test.ts` (+9), `goalChips.test.ts` (+1),
  `shared/model.test.ts` (+1), and updated long-press pins in
  `goalChips-ui.test.ts`.

---

## Review 2: follow-up on the pass-1 commit

A second review of commit `b9e5523` found the items below. All six are fixed,
with tests; `npx tsc --noEmit` is clean and `npx vitest run` passes 105 files /
1090 tests.

| Severity | What | Where | Fixed? |
|---|---|---|---|
| Medium | The chip popover was the one overlay without `data-inline-add-keep-tap`. With a day inline add field open, DayView's outside-tap guard committed the field and swallowed the first pointerdown, so the first menu item tap did nothing and the first backdrop tap did not close the popover. | `src/components/CategoryGoals.tsx` popover backdrop + container | **Yes** — both now carry the marker (like the sheet). Pinned in `goalAudit-ui.test.ts`. |
| Medium | The popover focus trap leaked on the first Shift+Tab: the container is focused on open (`tabIndex={-1}`), and `tabTarget` returned null when `active === dialog`, so the browser moved focus to the backdrop and out. | `src/components/shared/dialogFocus.ts` `tabTarget` | **Yes** — the dialog element is treated as the near edge (Tab → first control, Shift+Tab → last). Pure test added in `dialogFocus.test.ts`. |
| Low | Popover focus return was not the chip: the hook captured `document.activeElement` at open, which on a touch long-press is often `body` (iOS does not focus buttons on tap). | `src/components/shared/dialogFocus.ts` `useDialogFocus`; `CategoryGoals.tsx` chip button | **Yes** — the hook takes an explicit return ref; the chip records itself on pointerdown/contextmenu and the popover returns focus there. The addendum's "returning focus to the chip" claim is now accurate. Pinned in `goalAudit-ui.test.ts`. |
| Low | The visual-viewport clamp ignored `visualViewport.offsetTop`/`offsetLeft`, and had no safe-area insets, so on iOS with the keyboard open (page scrolled) the popover could still land above the visible region or under the notch. | `src/components/CategoryGoals.tsx` placement | **Yes** — placement moved to pure `src/components/chipPopover.ts` `placeChipPopover`, which clamps to the visual origin plus safe-area insets and only flips when the flipped box fits. `--safe-left`/`--safe-right` added to `src/index.css`. Six pure tests in `chipPopover.test.ts`. |
| Low | `onContextMenu` armed the 1 s click-suppression latch for mouse right-clicks and the keyboard context-menu key too; the next keyboard/AT activation (no pointerdown to reset it) could be swallowed. | `src/components/CategoryGoals.tsx` chip button; `src/components/chipPress.ts` | **Yes** — the last pointer kind is tracked and only touch/pen context menus arm the latch; keydown and auxclick clear it. `contextMenuArmsSuppression` tested in `chipPress.test.ts`, wiring pinned in `goalAudit-ui.test.ts`. |
| Low | The new `orderOf` helper was inserted between `sharedGoalChips`' JSDoc and the function, so the doc comment attached to `orderOf` and the export lost its documentation. | `src/shared/model.ts` | **Yes** — `orderOf` moved above the comment. |

Test-quality note from the review (exact source-string pins can pass while the
behaviour is broken) is addressed where the behaviour is testable: `tabTarget`
and the popover placement are now covered as pure functions, not only as
source pins.

