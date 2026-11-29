# Shared day Home Screen widget (iOS)

A third widget in the existing `PlannerWidgets` extension. It shows the **other person's** shared categories
with `done / total` task counts and their latest shared note. It is read-only, minimal, and uses Planner's
existing widget palette (`WidgetPalette` / `ThemeSpec`), so it matches the Tasks and Calories widgets.

It does **not** replace the hub-backed Tasks and Calories widgets. Those still use their own storage.

## Data flow

```
app (React) -> PlannerWidget.update({snapshot}) -> PlannerWidgetPlugin.swift
            -> UserDefaults(suiteName: "group.dev.planner.app")
            -> WidgetCenter.reloadAllTimelines() -> SharedWidget / SharedWidgetView
```

App Group suite: `group.dev.planner.app`, with **two** keys:
`planner.self.snapshot.v1` for the app's own day and `planner.shared.snapshot.v1` for the shared day.
The shared widget reads only the shared key, so viewing your own day cannot erase the shared widget.
The same constants and profile routing live in `App/PlannerWidgetPlugin.swift` and
`PlannerWidgets/Shared/SharedSnapshot.swift`; change both together and both entitlements files.

## Call from the app (agent 3 / app side)

The Capacitor plugin is registered as `PlannerWidget` in `MainViewController.swift`. Its single method is
`update`. The TS wrapper is `src/plugins/planner-widget.ts`; its `snapshot` argument may be either a JSON
**string** or a JS **object** (`string | Record<string, unknown>`) — both native bridges accept either
form. Payloads over 32 KiB of UTF-8 are rejected before storage.

```ts
import { PlannerWidget } from "./plugins/planner-widget";

const snapshot = {
  date: "2026-11-30",                       // local day, YYYY-MM-DD
  heading: "Their day",                     // short title shown in the widget
  profile: "other",                         // "self" (app's own day) or "other" (shared day)
  categories: [                             // in display order
    { name: "Mathematics", done: 3, total: 5 },
    { name: "Reading", done: 2, total: 2 }
  ],
  notes: ["Question 4 is the one to check."],
  // optional, same shape as the app theme; keeps the widget theme-consistent
  // theme: { bg, surface, text, muted, faint, accent, accentContrast, dark }
};

await PlannerWidget.update({ snapshot: JSON.stringify(snapshot) });
// or: await PlannerWidget.update({ snapshot });
```

Call it on iOS only (other platforms use the no-op web implementation), and call it again whenever the
shared data changes. Both profiles go through this one method, so stamp `profile: "self"` on the app's
own day and `profile: "other"` on the shared day: the bridge routes `"self"` / `"me"` to the self key
and everything else to the shared key, reloading timelines in both cases. For legacy payloads without
the field it falls back to `heading`: `"Today"` is self, anything else (e.g. `"Their day"`) is shared.
The shared widget still skips `"self"` payloads found under the shared key, including legacy
`"Today"` ones. Counts are clamped to `0...total`, and malformed or missing snapshots fall back to a
calm empty state rather than an error. Widgets show at most 3 (small), 4 (medium) or 8 (large)
categories; a `+N more` line appears only when rows are hidden by the available space, and a note
appears on medium and large.

## Display rules

- **Layout** — the view measures the space it is given and shows only the rows that fit, keeping room for
  the header, the `+N more` line and (on medium/large) the note. The family caps above are ceilings, never
  a fixed row count, so no family clips its last line. When no whole row fits there is no overflow line
  either.
- **States** — no snapshot yet shows "Waiting for a shared day" (loading); a decoded but blank snapshot
  shows "Nothing shared yet"; a missing App Group entitlement shows "Shared widget unavailable" even in
  previews, where sample data must never be substituted. All use the same centred `WidgetMessageView`
  as the other widgets. The distinct unavailable state is deliberate: a hub-backed fallback would need
  a new hub API, which the contract does not define.
- **Text** — names, headings and notes have whitespace collapsed. One visual line uses an ellipsis instead
  of an unbounded string, while spoken labels get a longer (but still bounded) version. Arrays are capped
  at 32 categories and 16 notes; a wrong type in one field falls back for that field alone instead of
  discarding the whole day.
- **Accessibility** — each category row is one element reading "name, done of total tasks complete", the
  decorative progress bar is hidden, and the header, note, overflow line and messages carry labels.
- **Motion** — the progress bar has a short fill transition, disabled when Reduce Motion is on. There is
  no other animation in the shared widget.

## Files added / changed

- `App/PlannerWidgetPlugin.swift` — Capacitor bridge (`jsName: "PlannerWidget"`, `update`).
- `App/App/MainViewController.swift` — registers the new plugin instance.
- `App/App/App.entitlements` — adds the App Group to the app.
- `App/PlannerWidgets/PlannerWidgets.entitlements` — App Group for the extension.
- `App/PlannerWidgets/Shared/SharedSnapshot.swift` — snapshot model, suite read/write, pure helpers.
- `App/PlannerWidgets/Views/SharedWidgetView.swift` — SwiftUI view and empty states.
- `App/PlannerWidgets/Widgets/SharedWidget.swift` — timeline provider and `SharedWidget`.
- `App/PlannerWidgets/Widgets/CaloriesWidget.swift` — adds `SharedWidget()` to the widget bundle.
- `scripts/add_widget_target.rb` — adds all native/plugin/widget sources and entitlement build settings;
  idempotent, including when the widget target already exists.
- `WidgetTests/main.swift` — decoding, clamping, date and empty-state checks plus a rendered preview.

## Setup on a Mac (the Xcode project is generated on CI)

The checked-in `App.xcodeproj` is the plain Capacitor template: the widget target and native plugin sources
are added by the script **after** `npx cap sync ios` and **before** `pod install`, exactly as
`.github/workflows/ios.yml` already does.

```sh
npm ci && npm run build
npx cap sync ios
ruby ios/scripts/add_widget_target.rb
cd ios/App && pod install
```

In Xcode, if you build locally rather than via CI, check **Signing & Capabilities** for both targets:

- `App`: App Groups → `group.dev.planner.app`
- `PlannerWidgets`: App Groups → `group.dev.planner.app`

Both entitlements files are already in the repo; adding the capability in Xcode only refreshes the
provisioning profile. `add_widget_target.rb` sets `CODE_SIGN_STYLE = Automatic` and the widget's
`ProvisioningStyle = Automatic` for this. With automatic signing, both profiles must list the same
group. A widget whose suite cannot be created shows the explicit "unavailable" state — it never crashes.

**Deployment targets are deliberately different.** The widget target (both its minimum deployment in
`add_widget_target.rb` and its build setting) stays at iOS **17.0**: its `AppIntentTimelineProvider`,
`AppEnum`/`AppEntity`, `Button(intent:)`, `containerBackground` and `contentMarginsDisabled` APIs are
not available in iOS 14. The **app target and the Podfile remain at iOS 14.0**, so Planner is still
installable on iOS 14; on those devices the widget extension is simply not available. Rerunning
`add_widget_target.rb` also repairs the target dependency and embed phase instead of duplicating them.

Install the **entitled** IPA to use the shared widget: the unsigned `Planner.ipa` has no App Group.
`Planner-health.ipa` is ad-hoc signed with `App.entitlements` on the app and with
`PlannerWidgets.entitlements` on the nested `PlannerWidgets.appex`; CI verifies that **both** the app
and the extension contain `com.apple.security.application-groups` before publishing (plus HealthKit on
the app). Without the app entitlement the widget cannot open the suite even if the extension is signed.

## What is not done here

- **No build was run**: this machine has no Xcode/macOS, so none of the Swift has been compiled. The
  existing `ios/WidgetTests/main.swift` checks are designed to run with `swiftc` on the CI Mac.
- **CI packaging is in place**: the "Package the IPAs" step in `.github/workflows/ios.yml` signs nested
  frameworks unchanged, signs `PlannerWidgets.appex` with
  `--entitlements ios/App/PlannerWidgets/PlannerWidgets.entitlements` and verifies its App Group, then
  signs the app with `App.entitlements` and verifies **both** HealthKit and the App Group on the app
  binary. The entitled IPA is the one that can run the shared widget.
- **The app-side call is owned by agent 3** (`src/` was untouched). `src/plugins/planner-widget.ts` already
  declares `update({ snapshot: string })`; the app must import it and call it on iOS as shown above.
- `capacitor.config.ts` was left untouched: Capacitor 7's `ios` config has no `appGroup` key, so no
  iOS-specific config entry is needed.
