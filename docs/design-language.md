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

| Token                       | Dark                  | Light                 | CSS variable                                                            |
| --------------------------- | --------------------- | --------------------- | ----------------------------------------------------------------------- |
| bg (page)                   | `#120A03`             | `#FFF4CC`             | `--color-base-100`                                                      |
| floor                       | `#1D1206`             | `#FFE9A8`             | `--floor` (`bg-floor`)                                                  |
| surface (card)              | `#2C1C0A`             | `#FFFFFF`             | `--color-base-200`                                                      |
| surface high                | `#3D290F`             | `#FFFAEA`             | `--surface-hi` (`bg-surface-hi`); dialogs use it                        |
| sidebar                     | `#0C0702`             | `#FFEDB5`             | `--sidebar` (`bg-sidebar`)                                              |
| line                        | `#5C3F19`             | `#EFC864`             | `--color-base-300`                                                      |
| control border              | `#9A8052`             | `#8A7040`             | `--ctl`                                                                 |
| text                        | `#FFF3DC`             | `#2A1C06`             | `--color-base-content`                                                  |
| muted text                  | `#C9B591`             | `#65552F`             | `--text-muted`                                                          |
| gold (text)                 | `#FFC53D`             | `#8A5300`             | `--text-primary`, `--focus-ring`                                        |
| honey gradient top / bottom | `#FFCB3D` / `#FF9A14` | `#FFD23D` / `#FFA117` | `--honey-top`, `--honey-bottom`                                         |
| text on honey               | `#1F1200`             | `#2A1700`             | `--on-honey`                                                            |
| teal                        | `#4FDFEB`             | `#0A6E7C`             | `--text-secondary`                                                      |
| success                     | `#3DDC84`             | `#0F7A3C`             | `--text-success`                                                        |
| error text                  | `#FF7A66`             | `#C2301B`             | `--text-error`                                                          |
| error fill                  | `#D93A25`             | `#D93A25`             | `--color-error`                                                         |
| nav active bg / text        | `#4A2F06` / `#FFD36B` | `#FFD966` / `#4A2D00` | `--nav-active-bg`, `--nav-active-text`                                  |
| warning callout bg          | `#33210A`             | `#FFEAB0`             | `--warn-bg`                                                             |
| info (blue)                 | `#6AB0FF`             | `#1F5FD6`             | `--text-info`                                                           |
| berry (text / fill)         | `#FF7AB6` / `#FF5FA2` | `#B01F63` / `#E0357F` | `--text-berry`, `--berry` (`text-berry`, `bg-berry`)                    |
| badge tints                 | see below             | see below             | `--tint-primary`, `-secondary`, `-success`, `-error`, `-info`, `-berry` |

Also: `--glow` (primary button glow: `0 6px 22px` at 50% orange-gold), `--shadow-card` (card
and dialog shadow with a 1px top highlight) and `--page-glow` (a faint radial honey
glow at the top right of the page, decoration only).

### daisyUI slot mapping

| Slot                       | Dark                              | Light                             | Content colour (dark / light)        |
| -------------------------- | --------------------------------- | --------------------------------- | ------------------------------------ |
| `base-100` / `200` / `300` | `#120A03` / `#2C1C0A` / `#5C3F19` | `#FFF4CC` / `#FFFFFF` / `#EFC864` | `base-content` `#FFF3DC` / `#2A1C06` |
| `primary`                  | `#FFA81F`                         | `#FFB11F`                         | `#1F1200` / `#2A1700`                |
| `secondary`                | `#3DD9E6`                         | `#0A6E7C`                         | `#06161A` / `#FFFFFF`                |
| `accent`                   | `#FFD36B`                         | `#8A5300`                         | `#1F1200` / `#FFFBEF`                |
| `neutral`                  | `#3D2808`                         | `#4A2D00`                         | `#FFD36B` / `#FFE08A`                |
| `success`                  | `#3DDC84`                         | `#0F7A3C`                         | `#04170C` / `#FFFFFF`                |
| `warning`                  | `#FFC53D`                         | `#FFB11F`                         | `#1F1200` / `#2A1700`                |
| `error`                    | `#D93A25`                         | `#D93A25`                         | `#FFFFFF`                            |
| `info`                     | `#6AB0FF`                         | `#1F5FD6`                         | `#071428` / `#FFFFFF`                |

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

### Tinted badges

Outline and soft badges (type pills, held, patched, severity) draw a tinted fill of
their hue (`--tint-*`) with the text-safe tone on top and a hairline of the same hue.
Solid primary and warning badges keep the honey gradient. A bare `badge-outline` uses
the surface-high fill and the control border. Soft alerts for success, error and info
use the same tints. Berry is a second accent for "new" and favourites: use it sparingly,
as `text-berry` or `bg-berry`; it is not wired to any view yet.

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
| text on page / card / surface high / sidebar  | 17.85 / 14.95 / 12.55 / 18.25 | 15.04 / 16.57 / 15.87 / 14.23 |
| muted on page / card / surface high / sidebar | 9.81 / 8.22 / 6.90 / 10.03    | 6.59 / 7.26 / 6.95 / 6.23     |
| gold text on page / card / surface high       | 12.43 / 10.41 / 8.74          | 5.75 / 6.33 / 6.06            |
| on-honey on gradient top / bottom             | 12.11 / 8.63                  | 11.91 / 8.49                  |
| nav active text on nav active bg              | 8.69                          | 9.22                          |
| teal text on card                             | 10.24 (tint 8.38)             | 5.94 (tint 5.04)              |
| success text on card                          | 9.21 (tint 7.77)              | 5.43 (tint 4.68)              |
| error text on card / page                     | 6.44 (tint 5.99)              | 5.63 (tint 4.53)              |
| white on error fill                           | 4.58                          | 4.58                          |
| control border on page / card (3:1)           | 5.22 / 4.37                   | 4.26 / 4.70                   |
| gold focus ring on page / card (3:1)          | 12.43 / 10.41                 | 5.75 / 6.33                   |
| blue (info) text on card / tint               | 7.25 / 6.21                   | 5.73 / 4.68                   |
| berry text on card / tint                     | 6.82 / 6.01                   | 6.52 / 5.18                   |
| text on warning bg                            | 14.02                         | 13.93                         |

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
A running job that has printed nothing for 15 seconds can show a plain note between the
status row and the output (`role="status"`, `bg-base-300/40`, body text, no bee, no icon):
the backend reads the job's process tree and names a disk image wait (`hdiutil`, `diskutil`
or a DiskImages helper under brew), the same wait after a minute, or a `sudo` asking for a
password. It goes away when the job prints or finishes.

Progress strip (`JobProgressStrip`): a running job whose output mead understands gets one
line between the status row and the output (`role="group"` named "Job progress", text-xs,
border-b): step, package, "3 of 12", percent, speed and elapsed time joined with middle
dots, and a `progress progress-primary` bar that is indeterminate when brew printed no
percentage. Reduced motion stops the indeterminate sweep (`.progress:indeterminate`). It
hides for a step it doesn't know. The collapsed bar shows just the step name. No bee.

What went wrong (`FailExplainCard`): a failed job mead can explain shows an `alert-error
alert-soft` card (`<section>` named "What went wrong") above the output: heading with the
actions on the right (`btn-xs`, primary for the system or view link, plain for Try again),
the plain sentence, "Likely cause" and "Next step" lines, detail lines (app, wait, free
space) and a `CopyCommand` for a Terminal command, which takes the card's own text colour.
The console is `24rem` instead of `17.5rem` while it shows, and the card scrolls inside
60% of the pane. A cancelled job, or a failure the table doesn't know, has no card. The failed
toast adds the same sentence in text-xs under its message. No bee.

Queued jobs: a job that changes something waits for the one running (the Go side keeps
one queue for Homebrew and one for `mas`). It shows in the job list with a clock icon
(`ClockIcon`, label "Waiting"), in the header as an outline badge next to the running
badge ("2 waiting"), and in its status row as "Waiting for <running job>" with "Next in
line" or "N jobs ahead", then **Run next** (only when something is ahead of it in the
queue besides the running job) and **Cancel**. Its output pane says nothing has run yet.
A cancelled queued job ends as failed with "Cancelled before it started." The console's
close button stays hidden while any job waits.

Disabled buttons keep a quiet look (8% text-colour fill) with the muted text tone for the label.

Keyboard focus: every focusable control gets a 2px solid gold ring (`--focus-ring`,
the gold text tone) with a 2px offset. A zero specificity rule in `style.css` covers
buttons, links, summaries and `tabindex` elements (stat cards, health rows); `btn`,
`tab`, `toggle`, `radio`, `checkbox` and fields take the same colour (daisyUI would draw
the control's own colour, which fails 3:1 for gold on cream). Sidebar and menu items draw
it inside the item (`outline-offset: -2px`).

Motion: under `prefers-reduced-motion: reduce` all transitions and animations are cut to near zero, scroll is not smoothed and the button hover brightening is off. Spinners (`.loading`, `.animate-spin`) keep turning at 2.5s a turn so a loading state still shows.

Sizing: use `rem` for heights that hold text (the job console is `17.5rem` open (`24rem` while a failed job's card shows) and `2.5rem` collapsed) so they follow the text size setting. `checkbox-xs` stays 16px to the eye and gets a 24px hit area through a transparent border.

Command palette: the selected row uses `bg-primary/25` with a 2px primary left border, and is scrolled into view with the arrow keys.

Package icon fallback: `frontend/src/lib/monogram.ts` keeps its fixed palette of
background and letter pairs, each at 4.5:1 or better (checked by `monogram.test.ts`).

## The bee

`components/Bee.tsx` is the one mark of mead: Meadow as a still 8-bit pixel bee, the same art as the chat avatar and the app icon (there is no separate vector bee any more). It keeps the six pose names so call sites stay readable (`smirk` for empty states, `smug` when everything is up to date, `annoyed` for errors, `guard`, `buzz` for loading, `hero`), but she has three faces: `smirk`, `smug`, `guard` and `hero` are the smirk, `buzz` is the thinking look and `annoyed` is the scowl. It is a still frame (wings raised, never animated), drawn crisp at whole-number scales (`size` is rounded to a multiple of 16), and decorative by default.

- States are consistent across views: loading is `LoadingRow`, a failed load is `ErrorAlert` with Try again (never a bare red bar or an empty table), empty is `EmptyState` (no table shell when there is nothing to list). Tables hide low-priority columns with container queries on `TableShell`, so the name column always keeps its room, also with the Meadow panel open. The job console sits in the content column under the page, not over the sidebar, and toasts lift above it.
- At most one bee per view. None in tables, confirmation dialogs or the job console. Every state also has text.
- Props: `EmptyState` takes `pose` (or `false` for the icon), `ErrorAlert` and `LoadingRow` take `bee={false}` for dense places (settings rows, panels, dialogs).
- Colours: the outline uses `--bee-edge` (dark amber on light, muted cream on dark, 3:1 on every page background). Features on the gold body stay dark amber.
- `Honeycomb` is a faint, edge-faded patch that sits only behind the bee, never behind text.

### The assistant's pixel bee and the mug

`components/PixelBee.tsx` is Meadow, the chat assistant's avatar: the same bee as 16x16 pixel art (`lib/pixelBee.ts` holds the grids, one character per pixel). It is drawn as merged SVG rects with `shape-rendering: crispEdges` and scaled by whole numbers (`scale`, 3 by default), never a fractional size. Colours come from tokens in `style.css` (`--px-gold` and `--px-gold-hi` are the honey tokens, `--bee-edge` is the outline, `--px-wing` is mixed from `--color-secondary`).

- `still` draws one frame with no animation: that is how Meadow appears in the sidebar logo (scale 2, 32 px), empty states, banners and the first-run checklist. Only the chat animates her.
- Poses: `idle` (wings flap between two frames), `busy` (flaps faster and bobs one pixel while the assistant works) and `grumpy` (still, wings down, scowling: after an error or a refusal). The animations are `steps(1)`, so every frame is whole pixels.
- `prefers-reduced-motion: reduce` sets every pixel bee animation to `none`, leaving the idle frame (`pixelBee.test.ts` checks the rule, `PixelBee.stories.tsx` and the end to end run check the computed style).
- The mug of mead (`PixelMug`, `MUG` in `lib/pixelBee.ts`) is a tankard with honey-gold mead, a foam top and a handle, 10 by 10 art pixels on the same grid, outline and palette as Meadow (`f` foam, `q` mead, `a` mead in shadow, `h` the glint). It is a prop for empty states and celebrations, never a second mark.
- **One mark, and how it is exported.** The Dock and app icon is Meadow holding the mug on a honey tile (a rounded square with Apple's margins: the tile is 824 of 1024 px). The menu bar icon is the mug alone as a one-colour template image (`MUG_TEMPLATE`, 9 by 9 art pixels, 18 points high: 2x on a standard screen, 4x on Retina; the alert variant has a bang cut out of it, and macOS tints it). `scripts/icons/build.mjs` draws all of them from `lib/pixelBee.ts` with whole-number scaling only (no resampling), so nothing can drift: it writes `build/appicon.png`, `build/icons.icns` (every size from 16 to 1024) and `internal/app/menubaricon/*.png`. Run `npm run icons` in `frontend` after changing the art and commit the output; `lib/appIcons.test.ts` rebuilds them in memory and compares the pixels with the committed files. At 16 px the icon shows the mug alone, because Meadow and the mug do not fit in 14 px.
- Decorative (`aria-hidden`) unless given a `label`. The assistant's name lives in `lib/assistantName.ts` (`ASSISTANT_NAME`, a proper name that is not translated), so renaming it is one line.
- The chat panel counts as its own view: one pixel bee, large in the empty state or small in the panel header once there is a conversation, never one per message. Its errors use `ErrorAlert` with `bee={false}` because the pixel bee already scowls. The bee in the main view behind the panel is unaffected.

### The guide cursor

When Meadow points at a control (`components/GuideCursor.tsx`) the pixel bee flies from the chat panel to it, a ring pulses on the control and a tip bubble says what it is. It is a popover (top layer), so it shows over open dialogs, and `pointer-events: none` so it never gets in the way. The ring uses the focus ring colour (`--focus-ring`, 2px) with a gap ring in `--color-base-100` so it reads on any surface in both themes, and `--glow`. The tip is a `base-100` bubble with a border and 14px text, kept inside the window (below or above the control, beside the bee when it is wide). Never clicks, never takes focus; the tip is spoken through a polite live region. A click, Escape or a few seconds dismiss it. With `prefers-reduced-motion: reduce` the bee does not fly and the ring does not pulse: ring and tip only. Stories cover light, dark, reduced motion, over a dialog and the window edge.

### The project card

`components/InstallOptionsPanel.tsx` is the Options part of the install and reinstall confirm (`InstallPreviewDialog`). A `details` (`rounded-box border bg-floor`, summary "Options" with a `badge-primary badge-soft` count when something is ticked) closed unless the package has remembered options. Inside is a named `fieldset` of checkboxes: the label is the option's name plus its flag in mono, and the hint under it (linked with `aria-describedby`, outside the label so the accessible name stays short) says what it does. An option brew refuses with a ticked one is disabled and the hint says which flag it can't be used with. Options that compile (build from source, HEAD) add an `alert-warning alert-soft` note about build time and tools, and the preview above says the package has no bottle size. Ignore dependencies adds an `alert-error alert-soft` with an "I understand it may not work" checkbox that keeps Install disabled until ticked. A ghost `btn-xs` Reset forgets what was remembered. Below the disclosure, always visible, is "This will run: `brew install ...`" in mono, which is the command Go builds, so it is exactly what runs. Reinstall uses the same dialog without a preview. Stories (`InstallPreview.stories.tsx`) cover each state with axe.

`components/ProjectSetupCard.tsx` sits above the conversation in the chat panel (and opens the panel when Meadow is off). It is a `bordered` `bg-base-200` card with an `h3` title ("Set up web-app"), Another folder and Close as ghost `btn-xs`. Each tool is a row: a checkbox (only where there is something to install), the tool name, a status badge (To install, Installed, Other version, Version manager, Elsewhere, Not in Homebrew; text as well as colour), what the files want, the files it came from, then small notes. Sizes and the trust badges are the install dialog's own (`Size`, `Badge` from `InstallPreview.tsx`). Commands from a version manager are mono text with the copy button. A `details` lists the files read and the files left alone with the reason. One `btn-primary btn-sm` ("Install selected (n)") and a Brewfile checkbox that is off by default. While a folder is dragged over the panel, `.assistant-panel.file-drop-target-active` draws a dashed `--focus-ring` outline. Stories cover each state with axe.

### The chat panel

`components/AssistantPanel.tsx` is a side panel in the content area, beside `main` and above the job console, so the sidebar stays uncovered and the job console keeps its place under both. At 1100px and narrower it overlays the page instead of squeezing it. It is an `aside` named "Meadow, chat assistant", takes focus when it opens (the input, or the panel itself when there is nothing to type in) and gives it back to the button that opened it when it closes; Escape closes it. The conversation is a labelled scrollable region (`tabindex="0"`); a visually hidden `aria-live="polite"` region speaks a streaming reply in batches of at most two seconds and the rest when the turn ends, and does not read out a conversation restored from earlier. Items: the user's message is a honey bubble, replies are markdown-light text (paragraphs, code, lists, bold, never HTML or links), thoughts are a collapsed `details`, tool calls are compact rows with a status icon and a label (replaced by id), the plan is a checklist, and refused or allowed-once requests are quiet notices with a left rule. Colour is never the only signal: every status has its own shape and a text label. Above the message box a chip says in words what Meadow can see, with a switch; an item attached by an Ask Meadow button shows as a bordered line with a Remove button. Ask Meadow buttons are ghost, with the chat icon, and exist only while Meadow is on.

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

Package windows have no toolbar. Their title bar is see-through so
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
    icon unused. A deprecated or disabled package also gets a
    `DeprecationCard` (`frontend/src/components/DeprecationCard.tsx`) at the
    top of the Overview tab: an `alert-soft` in warning (deprecated) or error
    (disabled) with the reason, the dates and the replacement. Table rows use
    its one-line `DeprecationNotice` instead.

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

- **Shell**: the sidebar is `bg-sidebar` with a hairline edge and a small still pixel Meadow (`PixelBee still`, scale 2, decorative) before the gold "mead" wordmark. The current nav item takes `--nav-active-bg` and `--nav-active-text`, a hairline border and a 3px gold marker on the sidebar edge; the Updates count is a solid honey pill. Section labels are 11px uppercase with 0.09em tracking. The toolbar is on `bg-floor`. Page titles are 30/33 bold with -0.025em tracking. `TableShell` draws a `bg-base-200` card with the card shadow, a `bg-floor` header with 11px uppercase labels, and `bg-surface-hi` hover rows. Menus such as `SnoozeMenu` sit on `bg-surface-hi` with the card shadow.
- **Content width**: `App.tsx` wraps every view in `mx-auto max-w-7xl` (80rem, so it grows with the text size). A view does not set its own `max-w-*` on its page. Narrower blocks inside a page (a form field, a search box) may.
- **Page heading**: `PageTitle` is the page's `h1`, named after the nav item and the toolbar title (Adopt apps, not Adopt Existing Apps). The Dashboard follows it too: `h1` "Dashboard", then the status headline ("2 packages can be upgraded") in the hero as a `<p role="status">`. The hero has the honey glow and a faint honeycomb in the corner, Review and Upgrade all when updates exist, and the smug bee (the view's only bee) when everything is up to date. Stat cards use a large numeral, so it stays visible and is announced when it changes.
- **Cards**: one surface family, 1px `base-300` border, `bg-base-200`, `rounded-box`, 1rem padding. Use `card card-border bg-base-200 shadow-card` with `card-body` (Settings, Collections), or `rounded-box border border-base-300 bg-base-200 p-4` where the card holds its own layout (Dashboard panels, Maintenance cards, `ResultCard`). Never `border-base-300/60`. A card's title is `font-semibold` at 15px (`card-title text-[15px]`), an `h2` in Settings (`SettingCard`) and elsewhere. Cards carry `shadow-card`; the `card-sm` size is no longer used.
- **Settings**: tabs (`Tabs`), in this order: General (language, text size, menu bar), Updates (waiting before updates, vulnerability notifications, GitHub token), Privacy (Homebrew analytics, Discover, install preview, AI assistants), Meadow (chat, assistant, screen context, house rules), Data (export, import, clear) and Advanced (Homebrew options, cask app folder, mirrors and proxy). Each section is a `SettingCard`: one plain `h2`, at most one short line of help, and anything longer behind its "More info" button (`InfoDisclosure`). A warning about risk stays visible. A new section gets a guide id with its `tab` in `internal/uimap/uimap.json`, and a row in `lib/settingsSearch.ts`. Open Settings at a control with `showSetting(id)` (`context/SettingsSignal.ts`), which picks the tab and focuses the control. All tabs stay mounted, so typed values survive switching. Settings is a page of the main window on every platform, so the guide cursor and links reach it.
- **Setup checks**: `SetupCheckCard` is one finding as a card with a 4px edge in the status colour (error for a problem, warning, info), an `h3` topic title, the status in words (`Fix`, `Check`, `Note`, so colour is never the only signal), a plain explanation, the paths or names it is about as chips, and commands in `CopyCommand` (a mono `code` block and a Copy button that says Copied for two seconds). Everything that needs nothing folds into one `details` of one-line ticks. `SetupChecks` shows them in Maintenance > Doctor and `SetupChecklist` in a modal `dialog` (first launch, or from Dashboard when Homebrew isn't found). No bee: they are working views, and mead only reads there.
- **Move Homebrew to Apple Silicon** (`ArmMoveCard`) and **Version managers** (`VersionManagersCard`) sit in Maintenance > Doctor, only when there is something to show. The first is a `bg-base-200` card with a warning edge, an `h2` title, one line of what was found and a Plan the move button (`aria-expanded`, `aria-controls`) that opens four numbered `h3` steps: what the old Homebrew has (`PlanGroup` lists), install (the same plan lists as Move to a new Mac, with an `arm64 bottle` or `builds from source` note in text, never colour alone, then Show download size and an Install button that asks through the normal confirm), remove (copy-only commands in `CopyCommand`, never run by mead) and the shell lines. The second lists each installed manager in a `bg-floor` row with a status badge in words (`Not synced`, `Up to date`), each Homebrew version and its state in words, and a Sync button that asks first. No bee: both are working views.
- **Status banner and stat tiles**: `StatusBanner` is the raised `bg-surface-hi` card with a 4px edge in the state's colour (honey for idle, success, warning, error), an `h2` headline that always says the state in words, a line of text, the actions, and optionally the bee. Security uses it with the guard bee, Maintenance's Doctor tab and App Store's "install mas" notice use it too (one bee per view, none on Maintenance). `SummaryStat` is the large-numeral tile (3xl bold, tabular, toned) shown under it for counts.
- **Dialog headings**: `h3 font-bold text-lg`, named by `aria-labelledby`. The package detail dialog uses the same size as the confirm dialog.
- **Buttons, size**: three levels. Dialog footers use the default size (`btn`). Page-level buttons use `btn-sm`. Dense places (table rows, panels, toolbars, inline actions) use `btn-xs`. The same action has the same size and weight in every view: Scan, Run doctor and Upgrade all are `btn btn-sm btn-primary`. One `btn-primary` per region.
- **Buttons, destructive**: a labelled button that removes or erases things is solid `btn-error` (Uninstall, Clear all local data, Reset, Force stop, Move to trash, Clear history, Remove unused dependencies). An icon-only row action is `btn-ghost text-error` with a tooltip and an `aria-label`. The final button of a confirm dialog is `btn-error` when the action is `danger`. Do not use `btn-outline btn-error` or `btn-warning` for removal. `btn-warning` is for Upgrade.
- **Trust tab**: Security's Trust tab (`components/TrustTab.tsx`) opens with a `StatusBanner` (no bee: the view has one on the vulnerabilities tab) that names the state in words, then a "Waiting for your decision" list of installed taps Homebrew is ignoring (each with a Trust button), then a `TableShell` of what is trusted. Each row is the full name in mono, the kind as an outline badge (under the name below `@xl:`), what it lets Homebrew load in a sentence (under the name below `@3xl:`), when mead trusted it, and a ghost **Stop trusting** button whose accessible name includes the entry. Trusting and untrusting always go through `useConfirm`, and the untrust confirm is `danger` and says nothing is uninstalled.
- **Running apps in a confirm**: a confirm with open apps (`ConfirmBox`, `options.apps`) shows `RunningAppsList` between the body and the buttons: a keyboard-focusable list (it scrolls past about five apps) of the app icon, its name wrapping anywhere, and a success-soft `Open` badge with a dot (the word carries the meaning, not the colour). The buttons are Cancel, `I'll quit them myself` and `Quit them first` (primary, or error when the confirm is dangerous), and the result carries `quit`. No bee here.
- **Duplicates tab**: `components/DuplicatesTab.tsx`, one card per group (name as heading, a plain sentence on why it counts, then a `table-fixed` table of copies: name, type badge, where, version, size, and a `Keep this one` button whose accessible name adds the copy). A group mead can't judge shows its sentence and no button. No bee.
- **Scan icons**: Security's vulnerability scan is the shield, Maintenance's Duplicates tab is the copy icon, and scanning `/Applications` for Adopt is the magnifier. Download is only for install.
- **Links**: `link` (always underlined, inherits the text colour). No `link-hover` or `link-primary`. `link-error` only for a failure label such as a service exit code. An action that looks like a link is a `<button class="link">`.
- **Sentence case**: labels, tabs and headings use sentence case ("Dependency graph", "Adopt apps"). Proper nouns (Homebrew, App Store, Brewfile) and macOS names (Application Support, Move to Trash, the native menus) keep theirs. Check all 13 locales when a label changes.
- **Sidebar height**: the nav list scrolls (`min-h-0 overflow-y-auto`) with Settings pinned below it, and the active item is scrolled into view. At 820x520 with Extra Large text the list is 407px tall of 829px, so it scrolls; keyboard focus scrolls items in.
- **Narrow tables**: the content column shrinks when the Meadow panel is open (the panel takes 24rem beside it, above 1100px), so layout follows the width the table has, never the window. `TableShell` is itself an `@container`; every view hides and stacks columns with container variants on the `<col>`, `<th>` and `<td>` (`@md:` 28rem, `@xl:` 36rem, `@2xl:`, `@3xl:`, `@4xl:`, in rem so they follow the text size), not with `sm:`/`lg:`. Priority: Type goes first, then Status and Location (badges move under the name), then Version and Price (shown as a small line under the name), then wide detail columns such as Security advisories (stacked under the package name below `@4xl:`). Names wrap (`wrap-anywhere`) and never `truncate`; badges are `shrink-0 whitespace-nowrap` and wrap as whole badges. The table has `min-w-[26rem]` and scrolls sideways rather than squeezing the name column. The name column keeps at least 160px at default text size; each view has a `PanelOpen` story (440px container) that calls `expectTablesReadable` from `src/test/tableWidth.ts`.

## Voice

Neutral, simple language. Say what a thing is or does in short plain sentences.

- No emphasis words ("itself", "just", "simply", "really").
- No em-dashes.
- Don't frame a sentence against an alternative.
- Keep safety wording exact: what runs, what is sent, what can be undone.

## Accessibility patterns

Shared pieces that carry the semantics, so a new view gets them by using them:

- **Code and output boxes**: always `components/CodeBox.tsx`, never a bare `<pre class="mockup-code">`. The box scrolls, so it is `tabindex="0"` and a `role="region"` with an `aria-label` that says what the text is (axe `scrollable-region-focusable`). The label is a `codeBox.*` string.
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
- **Toasts**: one named region landmark (`role="region"`, "Notifications", so the page has no
  content outside a landmark) holds them, each with its
  own role (`status`, or `alert` for errors). The newest is on top, at most three show
  with a "+N more" count under them, and the stack sits above the job console and to
  the left of the Meadow panel when it is open. They slide in only when motion is not
  reduced. Each has a dismiss button. Errors stay until dismissed; success and
  info toasts go after 5 seconds, and hovering or focusing one holds it.
- **Icons**: every icon in `Icons.tsx` is `aria-hidden` and not focusable. Give it an
  `aria-label` to make it a named image.
- **Names**: a control with no visible label (row checkboxes, a select, a search box)
  gets an `aria-label`; a placeholder is not a name.
- **Landmarks**: the page content is the `<main>` in `App.tsx`, and the toolbar drawn
  by the app (not the macOS one) is a `<header>`. The job console is a named `<section>`
  ("Activity") and the toast stack a named region, so axe's `region` rule passes on every view.
- **Flags in prose**: Manrope draws `--` as one short dash, and a single dash is a different
  flag. Text that can name command-line flags (job titles, toasts, confirm titles and
  bodies) goes through `components/CommandText.tsx`, which sets each flag in mono.
- **Translated links**: do not name a `<Trans>` component tag after an HTML void
  element (`link`, `br`, `img`, `input`, `hr`, `meta`): React drops the children of
  those, which leaves an empty link. Use `<a1>`. `i18n/trans.test.tsx` checks every
  locale.
