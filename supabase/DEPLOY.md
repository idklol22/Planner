# Hub deploy record

- **Time (UTC):** 2026-11-29T15:08:28Z
- **Project:** `ndexsdyjzwlhzevzmnle` (project ref parsed from `device-tokens.local.json` URL)
- **Commits:** `8804371192e61606cc9b3c78fda9d506ba8ef9aa` (final), `f7dcadb348a279a76e690f30be0ccd41368d75ea` (security fixes)
- **Command:** `SUPABASE_YES=1 npx supabase@3.4.0 functions deploy hub --no-verify-jwt --project-ref <ref>`
  (DB password loaded from `supabase/.env.local` into `SUPABASE_DB_PASSWORD`; never recorded here)
- **Result:** Deployed successfully. Live smoke test: `GET /` → 200, `GET /widget?date=2026-11-29` with a user token → 200.

## Migrations

`supabase db push` cannot connect from this environment (TCP to the pooler on 5432/6543 times out;
HTTPS 443 works). All profile-sharing migrations were applied through the Management API instead:

- `20261130000001_profile_sharing.sql` — applied via
  `npx supabase@3.4.0 db query --remote --file <migration>` (verified: `task.profile`,
  `category.shared`, `shared_note` present).
- `20261201000001_widget_profile_scope.sql` — applied the same way after the round-2 deploy.

**Verify after the DB change:** `GET /widget` returns the owner's theme/goal and
`widget_profile` has the `default` row for `me` — the migration backfills pre-existing rows to
`me` and changes the primary key to `(profile, id)`. It does **not** create a `her` row: that row
appears only after the app writes it through `PUT /widget/profile` with a `her` token (the
`upsert` in `pg-store.ts`). Until then, `GET /widget` for her returns no stored profile (null),
not `me`'s theme/goal. No re-deploy is needed after a DB-only change; a future network with
Postgres access can run `npm run sb:deploy` (which pins the CLI via `npx supabase@3.4.0`) normally.
