# Pending deployment (as of 2026-12-04)

The live database stops at `20261128000001`. `docs/SHARING.md` and `supabase/DEPLOY.md` describe
the three profile migrations as applied; that is not true of the live project. Until the steps
below run, the other person's view cannot work.

Run in PowerShell from `C:\code\LearnHarness\planner` (project already linked; log in with
`npx supabase@3.4.0 login` if asked). The campus network blocks Postgres ports, so use `db query`
(HTTPS), not `db push`. `<ref>` is the project ref in `supabase\.temp\project-ref`.

## 1. Migrations, in this order (stop on the first error)

```powershell
$sb = "supabase@3.4.0"
$m = "$PWD\supabase\migrations"
foreach ($n in "20261130000001_profile_sharing", "20261201000001_widget_profile_scope", "20261202000001_command_profile") {
  npx $sb db query --remote --yes -f "$m\$n.sql"
  if ($LASTEXITCODE) { break }
  $version, $name = $n -split "_", 2
  $row = "$env:TEMP\record.sql"
  "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name') on conflict (version) do nothing;" | Set-Content -Encoding ascii $row
  npx $sb db query --remote --yes -f $row
  if ($LASTEXITCODE) { break }
}
"select version, name from supabase_migrations.schema_migrations order by version;" | Set-Content -Encoding ascii "$env:TEMP\check.sql"
npx $sb db query --remote --yes -f "$env:TEMP\check.sql"
```

## 2. Hub function (only after step 1 succeeds)

```powershell
npx supabase@3.4.0 functions deploy hub --no-verify-jwt --use-api --project-ref (Get-Content supabase\.temp\project-ref)
```

This ships: `GET /me`, the packaged-app CORS origins (`https://localhost`, `capacitor://localhost`,
`tauri://localhost`, `http://tauri.localhost`; `ALLOWED_ORIGINS` is now only needed for other web
origins), `/shared`, `/shared/notes` and profile scoping.

## 3. The second person's token

```powershell
node scripts/new-profile-device.mjs "her Android" --profile her
```

Save the printed `insert into device ...` line to a file outside the repo, apply it with
`npx supabase@3.4.0 db query --remote --yes -f <that file>`, delete the file, and send her the token
privately. One token per device.

## 4. Owner

- Install `C:\code\LearnHarness\Planner-android-debug.apk` over the old app (same debug key,
  versionCode 2). It has the hub URL built in and **no token**. The old build's built-in token was
  a one-character placeholder from `.env.local`.
- Settings: paste your device token (the `planner` entry in `supabase\device-tokens.local.json`,
  or mint a new one with `--profile me`), press Save, then "Test connection". A token saved
  earlier is kept.

## 5. Second person

- Send her the same APK (built with `npm run build:share`, so it carries no token).
- Settings: paste her token, Save. "This device is" changes to **her** by itself.
- If she ever used the owner's token on that phone, clear the app's storage first, so the owner's
  tasks are not left on it.
- Tap **O** in the header to see the other person. Add the Planner widget to the home screen and
  open the app once; it refreshes while the app is open (about once a minute), not while closed.
- iPhone: use `Planner-health.ipa` from the iOS workflow (the shared widget needs its entitlement).

## Known limit

Meals and Apple Health rows have no owner column: both profiles sync the same ones. Tasks, goals
and categories are separate. Fixing this needs another migration.
