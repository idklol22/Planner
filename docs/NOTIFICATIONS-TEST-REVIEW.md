GAPS FOUND: 10

Review of the tests and code from steps 01-04 against the owner's rules. Each gap lists what was wrong or untested and the test that now covers it. "Fixed" means a real bug was corrected; "Test" means behaviour was right but unproven.

## Closed

1. **Fixed: a default-on feature never asked for permission.** Reminders and partner notices default to on, so someone who never opened Settings was never asked. The app now asks once, on the first run with either switch on (`useNotifications`), and the Settings toggles still ask when turned on. No unit test (needs React); covered by the e2e fake notifier granting permission, and the logic path in `review.test.ts` "asks the OS when the answer is still open".
2. **Fixed (step 1): subtasks counted as partner completions.** The partner view and the reminders only show top-level tasks, so a subtask notice named something nobody can see. Test: `partner.test.ts` "ignores subtasks".
3. **Fixed (step 1): a backwards device clock muted notices.** `due()` compared against a `lastShownAt` in the future. Test: `partner.test.ts` "does not stay muted when the device clock went backwards".
4. **Fixed (step 1): reminder grid drifted across DST.** Fire times were built by adding milliseconds. Now local wall-clock arithmetic. Tests: `reminders.test.ts` "keeps every fire time on the local 08:00 grid" and `review.test.ts` DST (America/New_York spring-forward).
5. **Test: permission denied.** The native notifier schedules nothing and never throws; a throwing plugin is swallowed; replacing an id cancels first and creates the Android channel once. `review.test.ts` "permission denied".
6. **Test: web/desktop without native plugins or the Notification API** is a quiet no-op. `review.test.ts`. The web build is also exercised end to end by `npm run e2e:notify`.
7. **Test: midnight rollover.** A new day's first partner view is a baseline (no flood); reminders after midnight name the new day's tasks. `review.test.ts` "midnight rollover".
8. **Test: undo then redo across views** announces once; **category deleted or archived while selected** gives no reminder and cancels the slots (silently: the stale id stays in settings until the user edits the list picker).
9. **Test: app killed with a deferred partner notice.** The queue persists; relaunch before the 2 h mark re-schedules the same time under id 2001, after it shows at once, then stays silent. `review.test.ts`.
10. **Test: SJ/SA labels and unthrottled widgets.** Reminder and partner text never contains me/her/self/other (both owners); the Settings card builds its text from `profileLabel()`. The shared widget feed pushes every refresh with no debounce before publishing to the notifier (source-level check, in the repo's existing style).

## Remaining gaps (not closed)

- **Two devices on the same profile each notify** (queues are per device; the hub has no "already announced" record). Documented by a test, not fixed.
- **Nothing here was run on a real phone.** iOS cannot be built on this machine; the Swift/Info.plist/Podfile edits follow the plugin README and were checked statically only. Android builds (`assembleDebug`) but delivery, the channel, doze behaviour and the background runner were not run on a device.
- **iOS background checks are best effort.** iOS decides if and when the runner runs; after a force-quit it may not run at all. Android repeats at best every 15 minutes and vendor battery savers can stop it. Partner notices while the app is closed can therefore be late or missing; local reminders are scheduled by the OS and do not depend on the runner.
- **The runner file is tested in Node with stubs**, not in the real JavaScriptCore / QuickJS engines (`Date`, `fetch`, `CapacitorKV` behaviour is taken from the README).
- **e2e scenario 5** (partner toggle off) completes SJ's task with a hub write instead of a UI tick; the SA side (the part under test) is the real UI. Scenarios 1-4 use real SJ UI ticks and Settings clicks.
- **Foreground notifications on iOS** use the plugin's default presentation; not verified.
- **Web notifications with a deferred time live in page timers**, so they only fire while the tab is open.
