# Putting Planner on your iPhone (from Windows)

The iPhone app is built for you by GitHub Actions on a Mac in the cloud. You do not need a Mac. Every successful build produces two files: `Planner.ipa` (plain) and `Planner-health.ipa` (entitled, for the Shared day widget and Apple Health). AltStore (or SideStore) puts your free Apple ID's signature on the one you choose and installs it on your phone.

## 1. One-time setup on your Windows PC

Using AltStore (the usual way):

1. On your Windows PC, go to [altstore.io](https://altstore.io) and download **AltServer**.
2. Install iTunes from Apple, not the version from the Microsoft Store. AltServer uses it to talk to the iPhone. (iCloud for Windows also works.)
3. Open AltServer. Connect the iPhone with its cable and tap **Trust this computer** on the phone if it asks.
4. Click the AltServer icon in the Windows tray, choose **Install AltStore** and select your iPhone. Sign in with the free Apple ID you want to use. If your Apple ID has two-factor authentication, create an app-specific password at [appleid.apple.com](https://appleid.apple.com) and enter that instead of your usual password.
5. **AltStore** now appears on the iPhone. Keep it installed - you will use it to install and refresh Planner.

If AltServer will not install on your PC, use **SideStore** instead. Follow the SideStore Windows guide; it does the same job with a free Apple ID, and its refreshes do not need AltServer running.

## 2. Download the latest build

1. On GitHub, open the Planner repository and click **Actions**.
2. Open the newest successful run of **iOS build (unsigned IPA for sideloading)**. If there is no successful run yet, click **Run workflow** and wait for it to finish.
3. Under **Artifacts**, download **Planner.ipa**. GitHub downloads a ZIP file; unzip it to get `Planner.ipa`.
4. Get that file onto the phone: AirDrop it, email it to yourself and open the email on the phone, or copy it across with a USB cable.

The workflow publishes two builds:

- **`Planner.ipa`** — the plain unsigned app. It asks for no special permissions and is fine if you
  only use the calendar, tasks, habits and the hub-backed Tasks/Calories widgets.
- **`Planner-health.ipa`** — the same app ad-hoc signed with its entitlements: the App Group
  (`group.dev.planner.app`) plus HealthKit. Download **this one if you use the Shared day widget
  (or Apple Health)**. The plain `Planner.ipa` is unsigned, so the app and widget extension do not
  share the App Group entitlement: the bridge cannot open the shared suite and the widget says
  "Shared widget unavailable". The signed build keeps the entitlement through sideloading, and
  AltStore or SideStore then re-signs it with your free Apple ID just like the plain one.

If you start with `Planner.ipa` and later add the Shared day widget, install `Planner-health.ipa`
in its place; your Planner data stays on the phone.

## 3. Install Planner on the phone

1. Open **AltStore** on the iPhone and go to **My Apps**.
2. Tap the **+** at the top, then choose `Planner.ipa` (or `Planner-health.ipa` if you need the Shared day widget or Apple Health).
3. AltStore signs the app with your Apple ID and installs it. Wait for the Planner icon to appear on the home screen.
4. If iOS says the developer is not trusted, go to **Settings > General > VPN & Device Management**, choose your Apple ID and tap **Trust**.

With SideStore, open it and use its install option to pick the same `Planner.ipa` instead.

## 4. The 7-day refresh

Apple only lets a free Apple ID sign an app for 7 days. After a week, Planner will refuse to open until it is refreshed:

- Leave AltServer running on the PC and keep the iPhone on the same Wi-Fi. AltStore normally refreshes in the background; you can also open AltStore > **My Apps** and tap **Refresh** (or **Refresh All**).
- If the PC was off or you were away, reconnect to the same Wi-Fi and refresh as soon as you can.
- If the app has already expired, install `Planner.ipa` again from AltStore. Your Planner data stays on the phone.
- SideStore can refresh over the internet after its one-time setup, so the PC does not need to be on or even nearby.

## 5. Free Apple ID limits

- You can have up to **3 sideloaded apps** on the phone at once, and AltStore counts as one of them. Remove an old sideloaded app before adding another if you hit this limit.
- Apple allows **10 new app IDs per 7-day period**. Reinstalling the same app is fine; installing many different apps can reach this cap. If it happens, wait a week or use a different free Apple ID.
- Free signing is for personal use: no App Store listing and no push notifications. The IPA from GitHub is unsigned on purpose; AltStore or SideStore adds your personal signature when you install it.
