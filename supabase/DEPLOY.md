# Hub deploy record

- **Time (UTC):** 2026-11-29T15:08:28Z
- **Project:** `ndexsdyjzwlhzevzmnle` (project ref parsed from `device-tokens.local.json` URL)
- **Commits:** `8804371192e61606cc9b3c78fda9d506ba8ef9aa` (final), `f7dcadb348a279a76e690f30be0ccd41368d75ea` (security fixes)
- **Command:** `SUPABASE_YES=1 npx supabase@3.4.0 functions deploy hub --no-verify-jwt --project-ref <ref>`
  (DB password loaded from `supabase/.env.local` into `SUPABASE_DB_PASSWORD`; never recorded here)
- **Result:** Deployed successfully. Live smoke test: `GET /` → 200, `GET /widget?date=2026-11-29` with a user token → 200.

## Outstanding: migration not applied

`supabase db push` could not connect from this environment: TCP to
`aws-1-ap-northeast-1.pooler.supabase.com` on 5432 and 6543 times out (HTTPS 443 works).
`supabase/migrations/20261201000001_widget_profile_scope.sql` is **not yet applied** to the live
database, so `widget_profile` still has no `profile` column. The deployed hub deliberately returns
no widget profile data instead of the legacy global row, and `PUT /widget/profile` answers with an
error until the migration lands. No secret value is exposed by this state.

**Follow-up:** from a network with Postgres access run `npm run sb:deploy` (or
`npx supabase@3.4.0 db push --project-ref <ref>`), or apply that migration in the Supabase SQL
editor. Then confirm `GET /widget` returns the owner's theme/goal and that `widget_profile` has one
`default` row per `profile` in `('me','her')`. Re-deploy is not needed after the DB change.
