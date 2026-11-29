# Hub deploy record

- **Time (UTC):** 2026-11-29T15:08:28Z
- **Project:** `ndexsdyjzwlhzevzmnle` (project ref parsed from `device-tokens.local.json` URL)
- **Commits:** `8804371192e61606cc9b3c78fda9d506ba8ef9aa` (final), `f7dcadb348a279a76e690f30be0ccd41368d75ea` (security fixes)
- **Command:** `SUPABASE_YES=1 npx supabase@3.4.0 functions deploy hub --no-verify-jwt --project-ref <ref>`
  (DB password loaded from `supabase/.env.local` into `SUPABASE_DB_PASSWORD`; never recorded here)
- **Result:** Deployed successfully. Live smoke test: `GET /` → 200, `GET /widget?date=2026-11-29` with a user token → 200.

Round-3 command-queue privacy fix (see `git log -- supabase/migrations/20261202000001_command_profile.sql`):

- **Time (UTC):** 2026-11-29T15:29:05Z
- **Project:** `ndexsdyjzwlhzevzmnle`
- **Command:** `SUPABASE_YES=1 npx supabase@3.4.0 functions deploy hub --no-verify-jwt --project-ref <ref>`
  (from `supabase/`; DB password loaded into `SUPABASE_DB_PASSWORD` as above)
- **Result:** Deployed successfully. Live smoke test: `GET /` → 200; `GET /commands/nonexistent-id`
  with the existing harness token → 404; `POST /commands/claim` with that token → 200
  `{"command":null}` (exercises the new profile-aware RPC against an empty queue).

## Migrations

`supabase db push` cannot connect from this environment (TCP to the pooler on 5432/6543 times out;
HTTPS 443 works). All profile-sharing migrations were applied through the Management API instead:

- `20261130000001_profile_sharing.sql` — applied via
  `npx supabase@3.4.0 db query --remote --file <migration>` (verified: `task.profile`,
  `category.shared`, `shared_note` present).
- `20261201000001_widget_profile_scope.sql` — applied the same way after the round-2 deploy.
- `20261202000001_command_profile.sql` — applied after the round-3 deploy with
  `npx supabase@3.4.0 db query --remote --file <absolute path to migration>`. The CLI resolves a
  relative `--file` from the `planner/` project root (not `supabase/`), so the absolute path was
  used. Verified on the live DB: `command.profile` is `NOT NULL DEFAULT 'me'`, constraint
  `command_profile_check` allows only `('me','her')`, and both `claim_command_profile` (3 args)
  and the `me`-only `claim_command` alias exist. All existing commands had already been cleaned
  up, so the backfill affected zero rows.

**Verify after the DB change:** `GET /widget` returns the owner's theme/goal and
`widget_profile` has the `default` row for `me` — the migration backfills pre-existing rows to
`me` and changes the primary key to `(profile, id)`. It does **not** create a `her` row: that row
appears only after the app writes it through `PUT /widget/profile` with a `her` token (the
`upsert` in `pg-store.ts`). Until then, `GET /widget` for her returns no stored profile (null),
not `me`'s theme/goal. No re-deploy is needed after a DB-only change; a future network with
Postgres access can run `npm run sb:deploy` (which pins the CLI via `npx supabase@3.4.0`) normally.
For the command migration, also verify `GET /commands/<id>` with a her token returns 404 for a me
command and that `claim_command_profile` can be called with `p_profile`; never call the old
`claim_command` alias for her commands.
