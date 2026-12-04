# Planner setup — second person (Mac + Android)

The Planner is one codebase. The API is a **hosted Supabase Edge Function**, so
there is no backend to run locally. Each device gets its own token; the token
decides whose data the device owns (`profile = her` for you).

## 1. Get the code and run it on the Mac

```sh
unzip Planner-share.zip && cd planner && npm ci
npm run dev
```

The archive contains one top-level `planner/` folder, so `cd planner` lands in the project root.
The debug APK (`Planner-android-debug.apk`) is a **separate file shared alongside the zip**, not
inside it — keep it next to the extracted folder.

Open the URL Vite prints (usually `http://localhost:5173`).

Optional desktop build (needs Rust + Xcode command line tools):

```sh
npm run tauri dev
```

Do **not** commit `.env.local` or `supabase/device-tokens.local.json` — they hold
secrets and are deliberately excluded from the shared archive.

## 2. Connect the app to the hub

Each device needs its own token. If the owner has not minted one for a device yet, run this
from the project root on a machine with Node installed:

```sh
node scripts/new-profile-device.mjs "<name>" --profile her
```

Use a distinct label per device, e.g. `"her Mac"` or `"her Android"`. The script prints a fresh
token and an `insert into device (...)` statement: **apply the printed SQL in the Supabase SQL
editor** before using the token. The token is shown **once** — only its SHA-256 hash is stored,
so it cannot be recovered. The person who mints it must deliver it to you securely (password
manager or private message); it should never appear in a shared doc or a commit. The printed
output also contains a device `id`; keep it, because revocation uses that id, not the name.

In **Settings → Cloud / Hub**:

- **Hub URL:** `https://ndexsdyjzwlhzevzmnle.supabase.co/functions/v1/hub`
- **Device token:** the token minted for this device (`her Mac` on the Mac,
  `her Android` on the phone). Tokens are shown once; keep them safe.
- Press **Test connection**, then **Save**.
- **Settings → This device is** switches to **her** by itself once the hub
  answers (the token decides it). If it still says "me", select **her**.

The token stays in this browser/app only. To revoke a device later, run in the Supabase SQL
editor, using the **device id printed by the mint script** (not the name — names are not unique):

```sql
update device set revoked_at = now() where id = '<device-id-from-the-mint-output>';
```

## 3. Android

You can either install the supplied debug APK (`Planner-android-debug.apk`,
allow "install unknown apps" when prompted) or build from the source:

```sh
npm ci && npm run build && npx cap sync android
cd android
# JDK 17 + Android SDK 35 required
./gradlew assembleDebug
```

The APK appears at `android/app/build/outputs/apk/debug/app-debug.apk`.

Open the app → Settings → enter the **Hub URL** and the **her Android** token →
press **Save**; the profile switches to **her** by itself. After a successful sync, add the **Shared day**
home-screen widget from the launcher; it shows the other person's shared
categories and completed-task counts.

## 4. What you can see and do

- Two small circles in the header: **S** = your own day, **O** = the other
  person's day. Press **O** for a read-only view of their calendar, tasks, goals
  and notes. Press **S** to return.
- In the shared view you may **add notes**; you cannot tick, edit or reorder
  their tasks.
- Categories are **shared by default**. In Settings → Categories, switch any
  category to **Private** to hide its tasks/goals from the other view. Switching
  is instant and reversible.
- Both home-screen widgets use the same snapshot format; the Android widget
  shows the shared progress, and the iPhone widget does the same on iOS.

## 5. LearnHarness desktop hand-off

In Settings, point the hand-off folder at your own LearnHarness desktop's
import folder if you want finished notes handed off. This is per device and does
not affect the hub.

## 6. Troubleshooting

- **Empty day after connecting:** check that "This device is" matches the token
  profile (`her`). Changing the token clears sync state; re-enter it and wait for
  a sync.
- **Widget says "Waiting for a shared day":** open the app on the shared (O)
  view once so it pushes a snapshot. On iOS, the shared widget requires the
  entitled `Planner-health.ipa`; the unsigned build cannot open the App Group.
- **Notes fail to post:** only `user` role tokens can use `/shared`; widget tokens
  are read-only.
