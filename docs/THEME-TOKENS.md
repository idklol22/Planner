# Theme tokens (app roles → widget payloads)

The app has one set of **semantic role tokens**. `src/theme/themes.ts` is the source of truth;
`scripts/gen-theme-css.ts` generates `src/theme/tokens.css` from it, and `src/theme.css` maps the
older legacy names (`--muted`, `--dim`, `--line`, `--tile`, …) onto those roles. Components and
widgets never hard-code a colour — they use a role.

## Roles used by widgets

Widgets receive a reduced theme object. The JSON keys are fixed by the hub contract and the iOS
`ThemeSpec`; the values come from `ThemeTokens` as follows (`WIDGET_THEME_TOKENS` in
`src/theme/themes.ts` is the machine-readable copy of this table):

| Widget JSON field | `ThemeTokens` role | CSS variable | Hub `/widget/profile` | iOS hub widgets | iOS/Android shared widget |
| --- | --- | --- | --- | --- | --- |
| `bg` | `bg` | `--bg` | yes | yes | yes |
| `surface` | `surface` | `--surface` | yes | yes | yes |
| `text` | `text` | `--text` | yes | yes | yes |
| `muted` | `textMuted` | `--text-muted` | yes | yes | yes |
| `faint` | `textFaint` | `--text-faint` | yes | yes | no (Android ignores it) |
| `accent` | `accent` | `--accent` | yes | yes | yes |
| `accentContrast` | `accentContrast` | `--accent-contrast` | yes | yes | no (Android ignores it) |
| `dark` | `ThemeDef.dark` | `color-scheme` | yes | yes | yes |

- **Hub profile theme** (`PUT /widget/profile`, `GET /widget`) carries all seven colours plus
  `dark`. `src/lib/widget.ts:buildWidgetProfile` builds it from the active `ThemeDef`.
- **iOS hub widgets** decode the same object as `ThemeSpec` (`ios/…/WidgetModels.swift`); all
  eight fields are required when `theme` is present.
- **Shared bridge snapshot** (`PlannerWidget.update`) has an *optional* `theme`. The app currently
  omits it, so native code falls back to its bundled Wabi palette. Android reads
  `bg/surface/text/muted/accent` and `dark`; unknown or malformed hex colours fall back per field.
  iOS decodes a full `ThemeSpec` when it is present; a partial or wrong-typed theme now falls back
  **per field** (`decodeIfPresent`) so one bad colour cannot discard the widget.
- The TS wrapper accepts `update({ snapshot })` with `snapshot` as a JSON **string** or an already
  parsed **object** (`string | Record<string, unknown>` in `src/plugins/planner-widget.ts`); both
  native bridges accept either form. This is a bridge detail only — the hub contract above stays JSON.

## Invariants

- Every role is opaque hex for the colours a widget reads (`themes.test.ts` checks this for all
  themes). Text is ≥ 7:1 on background and surfaces, muted ≥ 4.5:1, faint ≥ 3:1, and
  `accentContrast` ≥ 4.5:1 on `accent`; the high-contrast theme raises the focus ring to 3px.
- A private category (`category.shared = 0`) never reaches a widget: the hub filters it from both
  `GET /shared` and `GET /widget`. Theme tokens do not carry any user data.
- `theme` is optional in the bridge snapshot. Do not make a native parser require it, and do not
  remove an existing field from the hub theme object — older widgets would fall back or fail to
  decode.

See `docs/WIDGET-CONTRACT.md` for the wire format and `docs/SHARING.md` for the two-profile rules.
