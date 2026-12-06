# Two-person sharing (profiles, privacy, notes, widgets)

Planner keeps **one hub and one database**, with two device profiles: `me` and `her`.
A profile is stamped on the **device** row, so ownership is decided by the token, never by the
client. Sync writes to `task`, `goal` and `category` are stamped with the authenticated device's
profile; a device cannot write into the other person's data by sending a `profile` field.

Migrations of record: `supabase/migrations/20261130000001_profile_sharing.sql`,
`supabase/migrations/20261201000001_widget_profile_scope.sql` and
`supabase/migrations/20261202000001_command_profile.sql` (do not paste them into a live
project by hand). The second migration makes one `widget_profile` row per owner possible (the
`her` row is created on the first app-side `PUT /widget/profile`) and adds CHECK constraints for
`profile in ('me','her')` and `shared in (0,1)`; the third stamps each command with its owner and
scopes the claim RPC. See `supabase/DEPLOY.md` for the live record.

The profile migrations were applied to the live project with
`npx supabase@3.4.0 db query --remote --file <migration>` through the Management API over HTTPS:
Postgres TCP to the pooler on 5432/6543 is blocked from this environment, so the `db push` half
of `npm run sb:deploy` cannot connect here. From a network that can reach 5432/6543,
`npx supabase@3.4.0 db push --remote` (i.e. `npm run sb:deploy`) works normally. Either way the
migrations must be applied before the new columns are read; see `supabase/DEPLOY.md` for the
exact commands and verification.

## Live hub target

The **live hub is the Supabase Edge Function** in `supabase/functions/hub`, reached at the
`VITE_HUB_URL` from `.env.local` (`https://<project-ref>.supabase.co/functions/v1/hub`). Deploy it with
`npm run sb:deploy` (or `npx supabase@3.4.0 functions deploy hub --no-verify-jwt`); device bearer
tokens are checked against the `device` table by the router, not by Supabase Auth.

The older Cloudflare Worker source in `hub/` is a **legacy reference implementation**, not the live
target. Do not port hub fixes into the Worker unless the client config actually points at a Worker
URL; every platform reads the same `VITE_HUB_URL`, so a fix belongs in the Supabase function.

## Profiles and device tokens

- `device.profile` is `text`; a null/missing value is treated as `me`, so **all existing tokens keep
  working as "me"**. There is no need to re-register old devices.
- Each person can have several devices (phone, laptop, widget). Create one token per device.
- Roles: `user` (full app, required for `/shared` and notes), `harness` (Learn Harness),
  `widget` (home-screen widget tokens only; every other route answers 403).
- Tokens are shown **once**. Only their SHA-256 hash is stored, so deliver a minted token to its
  owner securely (password manager or private message), never in a shared doc or commit. Revoke
  by the **device id printed by the mint script, not by name** (names are not unique):
  `update device set revoked_at = now() where id = '<id>';`.

Existing helper (unchanged, defaults to `me`):

```
node scripts/supabase-new-device.mjs "<name>"          # role user
node scripts/supabase-new-device.mjs "<name>" --role harness
```

New helper for the second person and for extra devices. Mint her token with:

```
node scripts/new-profile-device.mjs "<name>" --profile her
```

`<name>` is just a label; ownership comes from `--profile her`, which is stamped on the inserted
`device` row. Other examples:

```
node scripts/new-profile-device.mjs "me Mac"   --profile me
node scripts/new-profile-device.mjs "me iPhone" --profile me --role user
node scripts/new-profile-device.mjs "her Mac"   --profile her
node scripts/new-profile-device.mjs "her iPhone" --profile her
node scripts/new-profile-device.mjs "her Android" --profile her
```

Each call prints a fresh token, shown **once**, and one `insert into device (...)` line. Apply
that printed SQL in the Supabase SQL editor, then paste the base URL + matching token into
Planner's Settings. Only the token's SHA-256 hash is stored, so it cannot be recovered later:
deliver it to her securely (password manager or private message), not by posting it in a shared
doc or committing it. The script never reads existing tokens or `.env` files, so it cannot leak
an existing secret. The printed output also includes the device `id` — revoke by that **id**, not
by name: `update device set revoked_at = now() where id = '<id>';`. `--role widget` is available
for widget-only tokens; a `widget` token cannot read `/shared`.

## Category privacy (shared by default)

- `category.shared` is `integer not null default 1` (the hub stores booleans as `0`/`1`):
  **every category is shared by default**. `1` = shared, `0` = private.
- Setting a category's `shared` to `0` hides that category and its tasks from the other person's
  read-only view. Goals scoped to a hidden category are hidden too.
- Uncategorized tasks are surfaced only when the viewed profile has **no private categories** at
  all; otherwise a private note could leak through a category-less task.
- Deleted and archived categories/tasks are never exposed: the hub filters `task.archived_at IS NULL`
  from both shared task queries and ignores archived categories in the private-category probe.
- The hub's widget list (`listWidgetCategories(profile)`) applies the same two filters — owner
  **and** `shared = 1` — so one person's private categories never appear in the other person's
  widget. A legacy category with no `shared` value is treated as shared (the DB default).

## Ownership of sync rows

- Every `store.upsertRows()` call passes the **authenticated device's profile** as its second
  argument — both `/ops` and widget actions. A row's own `profile` field is never trusted.
- For `task`, `goal` and `category`, an existing row keeps its owner: if the stored owner is another
  valid profile, the whole operation is rejected with **403** (no partial write, no change log
  entry). Legacy rows with a null owner count as `me`.
- Ownership is pre-validated for **all** ops before any write: both stores read and check every op
  first, then apply the batch. A multi-op push whose last row belongs to the other person leaves
  neither the earlier rows nor their change log entries behind.
- `ownerProfile()` normalises missing/invalid owners to `me` in code for legacy rows, while new
  writes are constrained in Postgres to exactly `me` or `her`.
- The static audit enumerates every `upsertRows()` call site and rejects any call that does not pass
  the device profile, or that writes a row fetched by ID without an ownership comparison.

## Command queue

`POST /commands`, `GET /commands/:id`, `POST /commands/claim` and `POST /commands/:id/complete`
are all profile-scoped. The owner comes from the **authenticated device token**; a `profile` field
in a request body is ignored. A command enqueued by one person cannot be read, claimed or
completed by the other — those calls answer **404**, the same as a missing id, so the other
person cannot even detect that the command exists. `claim` returns only queued (or lease-expired)
commands belonging to the claiming token's profile.

`command.profile` is `not null`, defaults to `me`, and is constrained to `('me','her')`; rows that
predate the column were backfilled to `me`. The profile-aware claim RPC is
`claim_command_profile(p_device, p_profile, p_lease_seconds)`; the old two-argument
`claim_command` remains as a `me`-only alias for legacy callers.

**Harness commands** — including `harness.note` photo hand-offs — belong to the profile of the
harness device token that enqueues/claims them. The standard
`node scripts/supabase-new-device.mjs "<name>" --role harness` helper creates that token as
`me`, so the usual Learn Harness flow handles **me** commands only. To give the harness access to
her commands, mint its token with `node scripts/new-profile-device.mjs "her Harness" --profile her
--role harness`; a single harness token cannot cross profiles. The static audit enumerates all four
command routes and rejects any store call that drops the device profile.

## Read-only cross view

```
GET /shared?profile=her      # or ?profile=me
Authorization: Bearer <user-role token>
```

Returns `{ tasks, goals, categories, notes }` — a snapshot of the **target** profile's shared
categories, their tasks/goals, plus notes left for that profile. Requires role `user`; widget
tokens get 403. `profile` must be exactly `me` or `her` (400 otherwise).

This route is **read-only**. There is no `POST /shared` and no route that upserts another
profile's tasks, goals or categories. The only cross-profile write is a note (below).

## Device-scoped sync

`GET /sync` is profile-scoped: `task`, `goal` and `category` changes are filtered to the
authenticated device's profile, so neither person pulls the other's rows (including tasks in a
private category) into their local store. Tables without an owner column (`meal`, `health`,
`message`, `h_*`) are unchanged. Paging and the cursor are derived from the full change log, so
skipped rows still advance the cursor and no change is replayed.

## Notes

```
POST /shared/notes
Authorization: Bearer <user-role token>
{ "text": "Question 4 is the one to check.", "target": "her" }
```

- `author` always comes from the authenticated device; the client cannot spoof it.
- `target` (or the alias `profile`) defaults to the **other** profile. Notes live in
  `shared_note` and never edit the other person's tasks/goals/categories.
- `text` is required; it is **trimmed before storing** and the 20,000-character cap counts
  Unicode code points (one emoji is one character, not two UTF-16 units).
- Notes appear in the `notes` array of `GET /shared?profile=<target>` and in the shared widget.

## Both widgets

**Android** — two home-screen widgets: **"Their progress"** (the other person's
shared day) and **"My day"** (the owner's own tasks for today). The web app pushes a
JSON snapshot through the Capacitor bridge `PlannerWidget.update({ snapshot })`
(`src/plugins/planner-widget.ts`); native code routes it by its `profile` field into
`SharedPreferences(planner_widget)` under `snapshot.self` or `snapshot.shared` (a
legacy `snapshot` key is still read for the shared day), so the two widgets never
overwrite each other's data. Sources:
`android/app/src/main/java/dev/planner/app/{WidgetData,PlannerWidget,MyDayWidget,
PlannerWidgetReceiver,MyDayWidgetReceiver,PlannerWidgetPlugin}.kt` and
`res/xml/{planner_widget_info,myday_widget_info}.xml`.
The bridge rejects payloads over 32 KB.

**iOS** — two kinds of widget:
- Hub-backed Tasks and Calories widgets read `GET /widget` (see `docs/WIDGET-CONTRACT.md`).
  Widget routes are profile-scoped: `GET /widget` lists only the token owner's tasks and shared
  categories, and reads that owner's `widget_profile` row; `PUT /widget/profile` writes only that
  owner's row. `POST /widget/action` refuses to change a task owned by another profile (404), and
  `POST /widget/token` stamps the new widget device with the requesting profile without revoking
  the other person's widget. Neither person's theme, calorie goal or private categories can reach
  the other's widget.
- A shared widget reads the **same bridge snapshot** as Android from the App Group
  `group.dev.planner.app`, key `planner.shared.snapshot.v1`. A **"My day" widget** reads the
  owner's own day from the same suite under `planner.self.snapshot.v1`; each widget only ever
  reads its own key, and a self push can never erase the shared day. Sources:
  `ios/App/PlannerWidgets/Shared/SharedSnapshot.swift`, `Views/SharedWidgetView.swift`,
  `Widgets/SharedWidget.swift`, `Widgets/MyDayWidget.swift`, plus
  `ios/App/App/PlannerWidgetPlugin.swift` in the app target.

The App Group opens only when **both** the app and the widget extension are signed with the
entitlement. The sideloaded, unsigned `Planner.ipa` cannot use it: install the ad-hoc-signed
**`Planner-health.ipa`** instead (the workflow signs its app with `App.entitlements` and every nested
`.appex` with `PlannerWidgets.entitlements`). Without it, the native bridge rejects with a distinct
"App Group is unavailable" message and the shared widget shows "Shared widget unavailable", not a
blank or loading day. There is deliberately no hub-backed fallback for the shared widget; it would
need a new hub API, which the contract does not define.

Canonical **shared-snapshot shape** pushed by the app bridge and parsed by both platforms:

```
{ "date": "YYYY-MM-DD",
  "heading": "Their day",
  "profile": "other",
  "tasks": [],
  "categories": [ { "name": "Mathematics", "done": 3, "total": 5 }, ... ],
  "notes": ["Question 4 is the one to check."],
  "theme": { ... } | null }
```

`profile` is a top-level **string**, `"self"` for the app's own day and `"other"` for the shared
day. The app pushes both payloads through the *same* `PlannerWidget.update` bridge, so the shared
widget skips every payload whose `profile` is `"self"` (also accepts `"me"` as an alias) and renders
those marked `"other"` (`"her"` is accepted as an alias). For payloads that predate the field, the
iOS parser falls back to `heading`: exactly `"Today"` (after trimming) is treated as self and
skipped, `"Their day"` renders. Android may keep ignoring `profile`; adding the key is additive and
cannot break the older parsers.

`tasks` is the legacy row list: the self snapshot fills it, the shared snapshot sends an empty
array so an old parser cannot show yesterday's self tasks. `done` is clamped to `total`, and
`total` is never negative. The bridge accepts `snapshot` either as a JSON **string** or as an
already-parsed **object**: `src/plugins/planner-widget.ts` declares
`update({ snapshot: string | Record<string, unknown> })` and both native bridges parse either form.
Payloads over 32 KiB of UTF-8 are rejected before being stored. `theme` is **optional** in this
bridge snapshot: the app currently omits it and native widgets use their bundled Wabi palette.
When present it uses the same role-token subset as the hub profile (Android reads
`bg`/`surface`/`text`/`muted`/`accent`/`dark`; iOS decodes a full `ThemeSpec`) — see
`docs/THEME-TOKENS.md`. The other fields are the shape the two Capacitor platforms must agree on;
the audit below checks that agreement.

## Verification

No deployment or live Supabase access is needed for the audit:

```
node tests-shared/profile-sharing-audit.mjs          # human-readable report, exit 1 on failures
node tests-shared/profile-sharing-audit.mjs --json   # machine-readable
node tests-shared/profile-sharing-audit.mjs --report-only  # always exit 0
```

It checks that both Capacitor platforms have widget sources, that they parse the same snapshot
shape (including the required top-level `profile` key), that `category.shared` defaults to true,
that no route can write another profile's data, that every `upsertRows()` call passes the device
profile, that fetched rows get an ownership check, that batch ownership is validated before any
write, that both stores filter archived and cross-profile rows (including widget tasks, categories
and profiles), that invalid owners are constrained in the database, that every command route passes
the device profile and that the command table/claim RPC enforce ownership, and that notes are
trimmed and counted in code points. Native parsers may carry extra legacy aliases; only the canonical fields
are required, so a harmless extra key never fails the audit. Fix any FAIL before shipping; a FAIL
is a contract drift, not a test flake. The extraction helpers are covered by
`tests-shared/profile-sharing-audit.test.mjs` (`node --test tests-shared/`); the runtime behaviour
is covered by `npm run test:sb`.

## Web client (shared across iOS, Android and desktop)

The profile UI is ordinary React in `src`, so all platforms get the same behaviour.

- **Switcher** — two small circles (`S` = self, `O` = other) sit in the app header beside the menu
  button (`src/components/ProfileSwitcher.tsx`). "Self" is whichever profile owns this device,
  so the letters follow the token, not a fixed person. Selecting **other** replaces the day view
  with a read-only snapshot; selecting **self** returns to the unchanged normal view. The circles
  are also in the shared header so the way back is always visible.
- **Shared view** (`src/components/SharedView.tsx`) — a date header with prev/next day buttons, a
  refresh control, category filter chips, a grouped read-only task list (with counts per task
  group), a goals list and a notes list. Tasks and goals are rendered with `TaskMark` only; there is no checkbox,
  drag, inline edit or add-task field, so another person's data cannot be changed from here.
- **Notes** — the single input at the bottom posts `{ target, text }` to `/shared/notes` through
  `HubClient.addSharedNote`, then reloads the snapshot. The author is taken from the device token.
- **Category privacy** — each category's expanded editor in Settings → Categories has a
  **Shared / Private** toggle (`aria-checked`), default `Shared`. It writes `category.shared`
  through the normal store action, so the flag travels in the regular sync push. A private
  category (and its goals/tasks) is omitted from the hub's `/shared` snapshot.
- **Types** — the snapshot and profile types are local to `src/shared/model.ts` and the client
  calls live in `src/storage/hub.ts`; no server code is imported into the app bundle.
- **Widget refresh** — while `me` is selected, `AppShell` pushes the self snapshot (top-level
  task rows plus category counts), which feeds the Android **"My day"** widget and the iOS
  `planner.self.snapshot.v1` key. While `her` is selected, `SharedView` pushes their
  `categories` with `done`/`total` counts and the `notes` texts through `PlannerWidget.update`,
  which feeds the **"Their progress"** / shared widgets.
  It re-pushes after every load, refresh, date change and added note. Both snapshots include
  the legacy `tasks` array, so the Android bridge's task-list fallback and the current
  category-count widget can coexist without a second bridge method. Each snapshot must also carry
  `profile: "self"` (from `selfWidgetSnapshot`) or `profile: "other"` (from `sharedWidgetSnapshot`),
  so both native bridges can route it to the right slot; the heading fallback covers older payloads.

Pure helpers (`src/shared/model.ts`, `src/shared/widget.ts`) are covered by
`src/shared/*.test.ts`; the two new hub calls are covered by `src/storage/hub-shared.test.ts`.
