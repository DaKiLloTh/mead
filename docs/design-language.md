# mead design language

mead 3.0 is a bold, dark-first honey design: deep honey-brown surfaces, honey-gold
gradient fills with a soft glow on the primary action, and cream, white and
deep-amber for the light theme. Dark is designed first and light mirrors its
structure. The app follows the system light/dark setting; there is no in-app toggle.

The tokens below are the source for the app (`frontend/src/style.css`) and for the
marketing site, which reuses them.

## Direction

Honey and mead, the drink and the room it is served in, drawn with confidence:
warm near-black browns, gold that glows, hairline borders and generous radii.
Working views stay calm. The personality (the bee, honeycomb texture, glow) lives
in the hero, empty states, errors and the "up to date" moment. Honey drips are for
the website only, never in the app.

## Color tokens

Two daisyUI 5 custom themes, `light` and `dark`, defined with `@plugin "daisyui/theme"`
blocks in `frontend/src/style.css`. The theme names did not change. Tokens that
daisyUI has no slot for are CSS variables on `:root`, overridden in the
`prefers-color-scheme: dark` block.

| Token                       | Dark                  | Light                 | CSS variable                                     |
| --------------------------- | --------------------- | --------------------- | ------------------------------------------------ |
| bg (page)                   | `#0B0806`             | `#FBF4E2`             | `--color-base-100`                               |
| floor                       | `#120D08`             | `#F5EBD0`             | `--floor` (`bg-floor`)                           |
| surface (card)              | `#1A130C`             | `#FFFFFF`             | `--color-base-200`                               |
| surface high                | `#251B10`             | `#FFF8E6`             | `--surface-hi` (`bg-surface-hi`); dialogs use it |
| sidebar                     | `#0F0A06`             | `#F6EBCF`             | `--sidebar` (`bg-sidebar`)                       |
| line                        | `#3A2C1A`             | `#E6D6AE`             | `--color-base-300`                               |
| control border              | `#8C7650`             | `#8A7549`             | `--ctl`                                          |
| text                        | `#F6ECD8`             | `#2B1F0E`             | `--color-base-content`                           |
| muted text                  | `#BBAB8E`             | `#63563D`             | `--text-muted`                                   |
| gold (text)                 | `#F2BE5A`             | `#7A4F00`             | `--text-primary`, `--focus-ring`                 |
| honey gradient top / bottom | `#FFD98A` / `#EFA52B` | `#FFD27A` / `#EBA52B` | `--honey-top`, `--honey-bottom`                  |
| text on honey               | `#1C1305`             | `#2B1A02`             | `--on-honey`                                     |
| teal                        | `#6CCBDA`             | `#17606C`             | `--text-secondary`                               |
| success                     | `#6FD39A`             | `#25674A`             | `--text-success`                                 |
| error text                  | `#FF8F78`             | `#A23A28`             | `--text-error`                                   |
| error fill                  | `#C1503D`             | `#B8452F`             | `--color-error`                                  |
| nav active bg / text        | `#2E2111` / `#FFD98A` | `#FBE3A6` / `#4A2F00` | `--nav-active-bg`, `--nav-active-text`           |
| warning callout bg          | `#2B1F0C`             | `#FFF0C9`             | `--warn-bg`                                      |

Also: `--glow` (primary button glow: `0 6px 18px` at 35% gold), `--shadow-card` (card
and dialog shadow with a 1px top highlight) and `--page-glow` (a faint radial honey
glow at the top right of the page, decoration only).

### daisyUI slot mapping

| Slot                       | Dark                              | Light                             | Content colour (dark / light)        |
| -------------------------- | --------------------------------- | --------------------------------- | ------------------------------------ |
| `base-100` / `200` / `300` | `#0B0806` / `#1A130C` / `#3A2C1A` | `#FBF4E2` / `#FFFFFF` / `#E6D6AE` | `base-content` `#F6ECD8` / `#2B1F0E` |
| `primary`                  | `#EFA52B`                         | `#EBA52B`                         | `#1C1305` / `#2B1A02`                |
| `secondary`                | `#6CCBDA`                         | `#17606C`                         | `#0B0806` / `#FFFFFF`                |
| `accent`                   | `#FFD98A`                         | `#7A4F00`                         | `#1C1305` / `#FFF8E6`                |
| `neutral`                  | `#2E2111`                         | `#4A2F00`                         | `#FFD98A` / `#FBE3A6`                |
| `success`                  | `#6FD39A`                         | `#25674A`                         | `#0B0806` / `#FFFFFF`                |
| `warning`                  | `#F2BE5A`                         | `#EBA52B`                         | `#1C1305` / `#2B1A02`                |
| `error`                    | `#C1503D`                         | `#B8452F`                         | `#FFFFFF`                            |
| `info`                     | `#BBAB8E`                         | `#63563D`                         | `#0B0806` / `#FFFFFF`                |

Shape: `--radius-box: 1rem` (cards, dialogs), `--radius-field: 0.625rem` (buttons,
inputs, nav items), `--radius-selector: 999px` (badges, chips, toggles). Checkboxes
and `btn-xs` use 0.375rem. `--border: 1px`, `--depth: 1`, `--noise: 0`. Spacing steps
are 4, 8, 12, 16, 24 and 32px.

### Honey gradient

Solid `btn-primary` and `btn-warning` buttons and solid `badge-primary` and
`badge-warning` badges are drawn with `linear-gradient(180deg, honey-top, honey-bottom)`
in `style.css`, with `--on-honey` text and (for buttons) the glow. Views do not
change: the classes are the daisyUI ones. Outline, soft, ghost, link and disabled
variants keep their own look. `.bg-honey`, `.shadow-glow`, `.shadow-card` and
`.nav-active` are available for new markup. The sidebar and menu active item uses
`--nav-active-bg` and `--nav-active-text`.

### Text-safe tones (WCAG AA)

Fills are for backgrounds. Text uses the `--text-*` variables, which
`style.css` applies to `text-primary`, `text-warning`, `text-secondary`,
`text-success`, `text-error`, `text-accent`, `text-neutral`, `text-info`, and the outline
and soft variants of those badges, alerts and buttons.
`text-base-content/40`, `/50` and `/60` are drawn in the muted tone in both themes.
New code should use `text-base-content/70` or `--text-muted`.

`frontend/src/test/themeContrast.test.ts` parses `style.css` and fails when a pair
below drops under 4.5:1 (text) or 3:1 (UI parts), in both themes. Ratios:

| Pair                                          | Dark                          | Light                         |
| --------------------------------------------- | ----------------------------- | ----------------------------- |
| text on page / card / surface high / sidebar  | 17.03 / 15.68 / 14.41 / 16.79 | 14.67 / 16.09 / 15.19 / 13.56 |
| muted on page / card / surface high / sidebar | 8.87 / 8.17 / 7.51 / 8.75     | 6.53 / 7.17 / 6.77 / 6.04     |
| gold text on page / card / surface high       | 11.69 / 10.76 / 9.89          | 6.50 / 7.13 / 6.73            |
| on-honey on gradient top / bottom             | 13.58 / 8.81                  | 11.79 / 7.95                  |
| nav active text on nav active bg              | 11.58                         | 9.80                          |
| teal text on card                             | 9.80                          | 7.18                          |
| success text on card                          | 10.03                         | 6.74                          |
| error text on card / page                     | 8.27 / 8.99                   | 6.62 / 6.03                   |
| white on error fill                           | 4.69                          | 5.34                          |
| control border on page / card (3:1)           | 4.59 / 4.22                   | 4.05 / 4.45                   |
| gold focus ring on page / card (3:1)          | 11.69 / 10.76                 | 6.50 / 7.13                   |
| text on warning bg                            | 13.73                         | 14.22                         |

`--field-border` is the control border (`input`, `select`, `textarea`, `checkbox`, `toggle`,
`radio`, `file-input`); `--checked-border` is the gold text tone, so a checked box or
toggle outline reaches 3:1.

Translucent surfaces (the sidebar blur) are checked against their opaque fallback. The
nav active marker, glow and page glow are decoration. Honeycomb is never behind text.

`btn-outline` with `btn-primary`, `btn-warning` or `btn-error` uses the text-safe tone for its label at rest. On hover and press daisyUI's own filled style applies.

Job console: the output pane is a dark terminal surface in both themes (`.console-pane`,
`--console-bg` `#120D08`, text `#F6ECD8`). Error lines use `--console-error` `#FF8F78`
and the job error message uses `--console-warning` `#F2BE5A`. The pane has `role="log"`,
and the job list shows a check, an X or a spinner with a text label, never colour alone.

Disabled buttons keep a quiet look (8% text-colour fill) with the muted text tone for the label.

Keyboard focus: every focusable control gets a 2px solid gold ring (`--focus-ring`,
the gold text tone) with a 2px offset. A zero specificity rule in `style.css` covers
buttons, links, summaries and `tabindex` elements (stat cards, health rows); `btn`,
`tab`, `toggle`, `radio`, `checkbox` and fields take the same colour (daisyUI would draw
the control's own colour, which fails 3:1 for gold on cream). Sidebar and menu items draw
it inside the item (`outline-offset: -2px`).

Motion: under `prefers-reduced-motion: reduce` all transitions and animations are cut to near zero, scroll is not smoothed and the button hover brightening is off. Spinners (`.loading`, `.animate-spin`) keep turning at 2.5s a turn so a loading state still shows.

Sizing: use `rem` for heights that hold text (the job console is `17.5rem` open and `2.5rem` collapsed) so they follow the text size setting. `checkbox-xs` stays 16px to the eye and gets a 24px hit area through a transparent border.

Command palette: the selected row uses `bg-primary/25` with a 2px primary left border, and is scrolled into view with the arrow keys.

Package icon fallback: `frontend/src/lib/monogram.ts` keeps its fixed palette of
background and letter pairs, each at 4.5:1 or better (checked by `monogram.test.ts`).

## The bee

`components/Bee.tsx` draws the mead bee (cute but mean) in six poses: `smirk` (default, empty states), `smug` (everything is up to date), `annoyed` (errors), `guard` (security, placed in the Security view), `buzz` (loading) and `hero`. It is decorative by default (`aria-hidden`); pass `label` to expose it as an image. Only `buzz` and `hero` move, and `prefers-reduced-motion` leaves the still frame.

- At most one bee per view. None in tables, confirmation dialogs or the job console. Every state also has text.
- Props: `EmptyState` takes `pose` (or `false` for the icon), `ErrorAlert` and `LoadingRow` take `bee={false}` for dense places (settings rows, panels, dialogs).
- Colours: the outline of parts that sit on the page uses `--bee-edge` (dark amber on light, muted cream on dark, 3:1 on every page background). Features on the gold body stay dark amber.
- `Honeycomb` is a faint, edge-faded patch that sits only behind the bee, never behind text.

## Typography

- **Instrument Serif (italic)**: used only for the "mead" wordmark in the
  sidebar (`frontend/src/components/Sidebar.tsx`, the `nav.brand` i18n
  key), via the `.font-wordmark` CSS class defined in
  `frontend/src/style.css`. Not used anywhere else in the UI.
- **Manrope**: the general UI font, applied globally via `body`'s
  `font-family` in `frontend/src/style.css`. Covers every other piece of
  text in the app.

Both are loaded from local font files vendored into the repo under
`frontend/src/assets/fonts/` (`manrope-400.woff2`, `manrope-500.woff2`,
`manrope-600.woff2`, `manrope-700.woff2`, `instrument-serif-italic.woff2`, and
`manrope-latin-ext-*.woff2` for letters such as Polish ł and Turkish ğ),
declared via `@font-face` in `frontend/src/style.css`, rather than fetched
from Google Fonts at runtime. This is a native desktop app that should
look the same fully offline. The files came from the `@fontsource/manrope`
and `@fontsource/instrument-serif` npm packages (SIL Open Font License),
used only to extract the actual font files during this pass; they are not
runtime dependencies of the app. The four Manrope weights vendored match
the font-weight utility classes actually used in the codebase today
(`font-medium`/500, `font-semibold`/600, `font-bold`/700, plus the
default 400); add a new weight's `.woff2` file and `@font-face` block if a
future change needs one that isn't already vendored.

## Window toolbar

On macOS the page's title, Update Homebrew and search are in the window's own
toolbar (`internal/toolbar`), which mead fills in through AppKit. macOS draws
it, so it uses the system font and SF Symbols rather than Manrope and mead's
icons, and gets each macOS version's look, such as glass buttons on macOS 26.
Don't restyle it to match the page.

The page shows through it, so the background stays honey and the sidebar runs
to the top. It's 52px high at every text size. A page's heading goes in
`PageTitle`, which hides it when the toolbar is already showing it. A dialog
needs `HoldToolbar` inside it, because it can't cover the toolbar's buttons.

Settings and package windows have no toolbar. Their title bar is see-through so
the page colour runs up to the top edge, and `SmallWindow.tsx` leaves a 32px
strip for the title and window buttons.

Linux and the browser build have no toolbar, so `Toolbar.tsx` draws a header in
mead's own style.

## Icon set

Source: `docs/design_handoff_mead_icons/icons/*.svg` (see the handoff's
`README.md`), recreated as Preact SVG components in
`frontend/src/components/Icons.tsx`. The handoff is checked in unchanged, as
received.

### Integrated

- **Toolbar action glyphs** (`toolbar-install.svg`, `toolbar-update.svg`,
  `toolbar-remove.svg`, `toolbar-search.svg`, `toolbar-refresh.svg`):
  redrawn as the existing `DownloadIcon`, `ArrowUpCircleIcon`, `TrashIcon`,
  `SearchIcon`, and `RefreshIcon` components respectively, on the
  handoff's native 32x32 grid, using `currentColor`/`fill:none` instead of
  the handoff's fixed amber. These five icon components were already used
  everywhere across the app (install/export buttons, uninstall/clear
  buttons, upgrade buttons, search fields, refresh/reinstall/link
  buttons in `Dashboard.tsx`, `Installed.tsx`, `Search.tsx`,
  `PackageDetailModal.tsx`, `Settings.tsx`, `Maintenance.tsx`,
  `AppStore.tsx`, `Updates.tsx`, `Services.tsx`, `History.tsx`,
  `Collections.tsx`, `Adopt.tsx`, `CommandPalette.tsx`,
  `DependencyGraph.tsx`), so redrawing their internals in place updates
  every one of those call sites at once, rather than adding five unused
  duplicates. Kept on `currentColor` so buttons that use a non-default
  color (e.g. an error-colored uninstall button) keep working correctly.
- **Status badge glyphs** (`badge-installed.svg`, `badge-outdated.svg`,
  `badge-broken.svg`): added as new components `BadgeInstalledIcon`,
  `BadgeOutdatedIcon`, `BadgeBrokenIcon`, self-colored circles matching
  the handoff exactly (not `currentColor`, since these are small
  illustrations rather than monochrome glyphs). Placed as a small leading
  icon inside the existing text badge pills, not replacing them:
  - `BadgeInstalledIcon` next to the "installed" badge in
    `frontend/src/views/Search.tsx` and
    `frontend/src/components/PackageDetailModal.tsx`.
  - `BadgeOutdatedIcon` next to the "outdated" badge in
    `frontend/src/views/Installed.tsx` and
    `frontend/src/components/PackageDetailModal.tsx`.
  - `BadgeBrokenIcon` next to the "deprecated" badge in
    `frontend/src/components/PackageDetailModal.tsx`. The app has no
    separate "broken package" concept; a package flagged deprecated
    upstream is the closest existing match for the handoff's red
    exclamation glyph, so that mapping was used rather than leaving the
    icon unused.

### Added but not wired in (left unused, on purpose)

- **`SidebarFormulasIcon`, `SidebarCasksIcon`, `SidebarTapsIcon`,
  `SidebarServicesIcon`** (from `sidebar-formulas.svg`,
  `sidebar-casks.svg`, `sidebar-taps.svg`, `sidebar-services.svg`): every
  item in `Sidebar.tsx`'s nav list renders the same `size-4` (16px)
  `currentColor` line icon today. `sidebar-taps` and `sidebar-services`
  have an exact 1:1 nav item to attach to, but swapping only 2 of the
  sidebar's 13 items to filled 26px amber tiles (while the rest stay
  16px monochrome line icons) would read as inconsistent rather than
  intentional, not a "minimal, non-disruptive" integration. `formulas`
  and `casks` don't even have a 1:1 nav item to begin with, since the
  sidebar's "Installed" entry already covers both formulae and casks
  together. All four are kept in `Icons.tsx` for a future pass that
  redoes the whole nav icon set as tiles, or a different call site.
- **`PackagePlaceholderIcon`** (from `package-placeholder.svg`): not
  wired into `PackageIcon.tsx`'s fallback. That fallback currently shows
  a deterministic colored monogram (`frontend/src/lib/monogram.ts`,
  unit-tested), which gives every formula (formulae never have icons at
  all) and every cask with a failed icon extraction a distinct color and
  letter. Replacing that with one identical gray box for every fallback
  case would be a real usability regression across list-heavy views like
  Installed (which can show 100+ formulae at once), not just a style
  change. Kept available in case a future "true unknown icon" state
  (distinct from "this package category never has icons") gets added.

## How to stay consistent

When adding a new UI element in this identity:

- **Color**: reach for a daisyUI semantic class (`bg-primary`,
  `text-base-content`, `badge-success`, etc), never a raw hex value.
  Every slot is themed via the tokens above and updates automatically for
  light/dark. If an existing slot doesn't fit, don't invent a new color;
  either reuse the closest token from the "Color tokens" table above, or
  raise it as a deliberate new mapping decision (and update this doc).
- **Font**: plain UI text needs no explicit font class (Manrope is the
  `body` default). Only use `.font-wordmark` for the literal "mead"
  wordmark itself, nowhere else.
- **Icons**: add new icons to `frontend/src/components/Icons.tsx`
  following the existing patterns there:
  - A monochrome UI glyph (the common case): spread the shared `base`
    (24x24 viewBox) or `toolbar32` (32x32 viewBox) constant and use
    `currentColor`, so it inherits whatever text/button color it's
    placed in.
  - A small self-colored illustration (a tinted tile or status circle,
    matching the handoff's sidebar-_/badge-_ style): use fixed hex
    values from the "Color tokens" table above, not `currentColor`, and
    say in a comment which handoff token each fill/stroke came from.
  - If a handoff icon doesn't have a genuine, non-disruptive call site,
    add it to `Icons.tsx` anyway (so it's discoverable and ready) but
    leave it unused, with a comment explaining why, rather than forcing
    it into a mismatched spot.
- **Contrast**: when pairing a color with text/icon color on top of it
  (a new badge variant, a new button style), check contrast against both
  candidate content colors (the theme's own dark text/bg color, and
  cream/white) the way the mapping table above does, and prefer whichever
  clears WCAG AA (4.5:1 for normal text, 3:1 for large text/UI
  components) rather than defaulting to white.

## Layout and component patterns

One rule for each of these, so a view does not pick its own.

- **Shell**: the sidebar is `bg-sidebar` with a hairline edge and a small static bee mark (`frontend/src/assets/brand-bee.svg`, decorative) before the gold "mead" wordmark. The current nav item takes `--nav-active-bg` and `--nav-active-text`, a hairline border and a 3px gold marker on the sidebar edge; the Updates count is a solid honey pill. Section labels are 11px uppercase with 0.09em tracking. The toolbar is on `bg-floor`. Page titles are 30/33 bold with -0.025em tracking. `TableShell` draws a `bg-base-200` card with the card shadow, a `bg-floor` header with 11px uppercase labels, and `bg-surface-hi` hover rows. Menus such as `SnoozeMenu` sit on `bg-surface-hi` with the card shadow.
- **Content width**: `App.tsx` wraps every view in `mx-auto max-w-7xl` (80rem, so it grows with the text size). A view does not set its own `max-w-*` on its page. Narrower blocks inside a page (a form field, a search box) may.
- **Page heading**: `PageTitle` is the page's `h1`, named after the nav item and the toolbar title (Adopt apps, not Adopt Existing Apps). The Dashboard follows it too: `h1` "Dashboard", then the status headline ("2 packages can be upgraded") in the hero as a `<p role="status">`, so it stays visible and is announced when it changes.
- **Cards**: one surface family, 1px `base-300` border, `bg-base-200`, `rounded-box`, 1rem padding. Use `card card-border card-sm bg-base-200` with `card-body` (Settings, Collections, App Store), or `rounded-box border border-base-300 bg-base-200 p-4` where the card holds its own layout (Dashboard panels, Maintenance cards, `ResultCard`). Never `border-base-300/60`. A card's title is an `h2` with `font-semibold` at the body size (`card-title text-base`).
- **Dialog headings**: `h3 font-bold text-lg`, named by `aria-labelledby`. The package detail dialog uses the same size as the confirm dialog.
- **Buttons, size**: three levels. Dialog footers use the default size (`btn`). Page-level buttons use `btn-sm`. Dense places (table rows, panels, toolbars, inline actions) use `btn-xs`. The same action has the same size and weight in every view: Scan, Run doctor and Upgrade all are `btn btn-sm btn-primary`. One `btn-primary` per region.
- **Buttons, destructive**: a labelled button that removes or erases things is solid `btn-error` (Uninstall, Clear all local data, Reset, Force stop, Move to trash, Clear history, Remove unused dependencies). An icon-only row action is `btn-ghost text-error` with a tooltip and an `aria-label`. The final button of a confirm dialog is `btn-error` when the action is `danger`. Do not use `btn-outline btn-error` or `btn-warning` for removal. `btn-warning` is for Upgrade.
- **Scan icons**: Security's vulnerability scan is the shield, duplicates is the copy icon, and scanning `/Applications` for Adopt is the magnifier. Download is only for install.
- **Links**: `link` (always underlined, inherits the text colour). No `link-hover` or `link-primary`. `link-error` only for a failure label such as a service exit code. An action that looks like a link is a `<button class="link">`.
- **Sentence case**: labels, tabs and headings use sentence case ("Dependency graph", "Adopt apps"). Proper nouns (Homebrew, App Store, Brewfile) and macOS names (Application Support, Move to Trash, the native menus) keep theirs. Check all 13 locales when a label changes.
- **Sidebar height**: the nav list scrolls (`min-h-0 overflow-y-auto`) with Settings pinned below it, and the active item is scrolled into view. At 820x520 with Extra Large text the list is 407px tall of 829px, so it scrolls; keyboard focus scrolls items in.
- **Narrow tables**: a table that can outgrow its window sits in an `@container`, and its secondary columns use container breakpoints (`@2xl:`, `@3xl:`), which are in rem and so follow the text size. Name keeps the remaining width, Type goes first, then Status (its badges move under the name). Installed keeps Name at 238px or more at 900px wide with Extra Large text.

## Accessibility patterns

Shared pieces that carry the semantics, so a new view gets them by using them:

- **Tabs**: always `components/Tabs.tsx` (`Tabs` plus `TabPanel`). It renders
  `role="tablist"`/`tab`/`tabpanel` with `aria-selected`, `aria-controls`, a roving
  tabindex (one tab stop) and ArrowLeft/ArrowRight/Home/End, and every tab is a
  `type="button"`. The selected `tabs-box` tab is bold with a 2px underline in the
  text colour, so it does not depend on the fill alone.
- **Dialogs**: `useModalDialog` opens with `showModal()` and puts focus back on the
  opener when the dialog closes or unmounts. Every `<dialog>` is named with
  `aria-labelledby` pointing at its heading (or an `aria-label`). The click-outside
  layer is `DialogBackdrop`: translated, `tabindex="-1"` and `aria-hidden`.
- **Dialog look**: `.modal-box` is `surface-hi` with the card shadow and a soft honey
  glow edge. The command palette adds a honey border and a `nav-active` row for the
  selected option. Toasts are `bg-surface-hi` cards with a coloured left edge
  (success, error, primary for info). The job console keeps its dark terminal pane
  and status icons. No bee in confirm dialogs or the job console.
- **Alerts**: `ErrorAlert` and hand-written errors use `role="alert"`; success and
  warning callouts use `role="status"`.
- **Toasts**: each has a dismiss button. Errors stay until dismissed; success and
  info toasts go after 5 seconds, and hovering or focusing one holds it.
- **Icons**: every icon in `Icons.tsx` is `aria-hidden` and not focusable. Give it an
  `aria-label` to make it a named image.
- **Names**: a control with no visible label (row checkboxes, a select, a search box)
  gets an `aria-label`; a placeholder is not a name.
- **Landmarks**: the page content is the `<main>` in `App.tsx`, and the toolbar drawn
  by the app (not the macOS one) is a `<header>`.
- **Translated links**: do not name a `<Trans>` component tag after an HTML void
  element (`link`, `br`, `img`, `input`, `hr`, `meta`): React drops the children of
  those, which leaves an empty link. Use `<a1>`. `i18n/trans.test.tsx` checks every
  locale.
