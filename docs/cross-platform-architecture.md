# Cross-platform architecture: what a Linux build actually needs

Design document for issue
[#105](https://github.com/DaKiLloTh/mead/issues/105): what had to change for
mead to run on Linux, and what's left. The inventory and reasoning below were
written before any of it was built.

## Status

mead builds and runs on Linux against a real Homebrew, and CI builds and
starts it on every PR. There's no Linux download yet. To run it, see
[docker/linux-build](../docker/linux-build/README.md).

Done:

- `internal/platform` reports what the OS supports. The frontend reads it
  through `useCapabilities()` and hides what doesn't apply: the App Store,
  Adopt and Applications views, the Gatekeeper tab, the snapshot checkboxes,
  the leftovers scan and the cask install folder setting.
- "Reveal in Finder" is "Open folder" and uses `xdg-open`
  (`internal/security/reveal_linux.go`).
- The language comes from `LC_ALL`, `LC_MESSAGES` or `LANG`.
- Casks work. Homebrew leaves macOS-only casks out of search on Linux by
  itself. mead's built-in collections leave theirs out too.
- Services start and stop through systemd user units, tested on XFCE.
- The vulnerability scan uses Homebrew's `curl` when the system's is too old
  (before 7.82, as on Ubuntu 22.04).

Left:

- Packaging: a `.deb`, an AppImage or a Flatpak.
- Icons for Linux casks. They show the letter tile for now.
- The menu bar item.
- Flatpak packages as a second catalogue.

## Method

Rather than restating #105's own bullet points, this is a real inventory:
every macOS-specific call, path and library the current codebase makes, found
by grepping `internal/` and `frontend/src/` for the actual
mechanisms (`osascript`, `codesign`, `tmutil`, hardcoded `/Applications` and
`~/Library` paths, the `mas` binary, Wails' `mac.Options`),
not by assumption.

## What already works today, unmodified

This is bigger than #105's text suggested, and worth stating plainly so the
scope of the actual work is clear:

- **`internal/brew/exec.go`'s `ResolveBrewPath`** already lists
  `/home/linuxbrew/.linuxbrew/bin/brew` as a candidate path, alongside the two
  macOS Homebrew prefixes. Someone anticipated this. Linuxbrew (Homebrew on
  Linux) is real, actively maintained, and speaks the same `brew info
--json=v2` / `brew search` / `brew install` / `brew outdated` surface mead
  already drives for formulae. The entire formula-management half of the
  app -- Installed, Search, Updates, Taps, Services, Maintenance's cleanup/
  doctor/autoremove, Security's vulnerability scan, Dependency graph --
  is Homebrew CLI automation with no macOS-specific assumption baked in
  beyond a hardcoded path list that already includes the Linux one.
- **`internal/store/store.go`** uses `os.UserConfigDir()`, which is already
  fully cross-platform in the Go standard library (resolves to
  `~/.config/mead` on Linux, `~/Library/Application Support/mead` on macOS,
  with no code change needed).
- **Wails' system tray** (the menu bar item, `internal/app/menubar.go`) has a
  Linux backend too. Starting at login (`internal/menubar`) uses a LaunchAgent,
  so Linux needs its own version of that.
- **Wails' `options.App` struct** has sibling `Mac`, `Windows` and `Linux`
  fields that coexist in one value; a field for a platform the binary isn't
  built for is simply inert. `main.go` doesn't need a build tag just to keep
  `Mac: &mac.Options{...}` around once a `Linux: &linux.Options{...}` is
  added alongside it.
- **The frontend is a Preact/TypeScript SPA with no macOS-specific
  framework dependency.** `.drag-region`'s `-webkit-app-region: drag` (
  `frontend/src/style.css:193`) is a standard CSS webview affordance, not a
  macOS one; it degrades harmlessly (just does nothing) in a webview that
  doesn't support it.
- **`internal/jobs`'s pty-backed `StartMas`** uses `github.com/creack/pty`
  and `syscall.SysProcAttr{Setsid, Setctty}`, which are POSIX primitives
  that exist on Linux too. This function only becomes meaningless on Linux
  because `mas` (the Mac App Store CLI it wraps) has nothing to talk to
  there, not because the pty mechanism itself is macOS-only.

## What genuinely has no Linux equivalent, file by file

Everything below needs to be hidden behind a capability check on Linux, not
reimplemented, because the underlying OS concept does not exist there.

| Concept                                                                                                                                                                                                                                                                                                                        | Files                                                                                                                                                                                                                                            | Linux story                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gatekeeper / code-signing inspection, quarantine removal                                                                                                                                                                                                                                                                       | `internal/security/security.go` (`codesign`, `spctl`, `xattr`, `pkgutil`, `hdiutil`, `ditto`); `internal/security/precheck.go` (from #50/PR #189, same tools against a fetched-but-not-installed cask)                                           | No equivalent, but not for the reason an earlier draft of this document gave (see the corrected Casks row below: casks do run on Linux). Gatekeeper/`codesign`/`spctl`/`xattr` are Apple's own OS security framework, unrelated to whether a cask exists -- a Linux cask's `appimage`/`binary` artifacts never go through anything like it, on any packaging format. This entire feature area stays macOS-only because the OS concept does, not because Linux casks don't exist.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `tmutil` local snapshots                                                                                                                                                                                                                                                                                                       | `internal/security/security.go`'s snapshot helpers                                                                                                                                                                                               | Btrfs/LVM/ZFS snapshots exist on Linux but are filesystem-specific and not a single OS-level command; out of scope for a first Linux build, not a straightforward port.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Mac App Store (`mas`)                                                                                                                                                                                                                                                                                                          | `internal/brew/mas.go`, `internal/brew/exec.go`'s `ResolveMasPath`, `internal/jobs/jobs.go`'s `StartMas`, `internal/app/app.go`'s Mas* methods, the whole App Store view/Adopt's `isAppStoreApp`/`detectAppStoreApp` in `internal/brew/adopt.go` | No equivalent; the App Store nav item disappears entirely on Linux.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| **Correction: casks are not macOS-only.** An earlier draft of this document said flatly that casks don't run on Linux at all, sourced from a years-old GitHub Discussion thread rather than checked against the Homebrew actually installed on this machine (7.0.6). Wrong, and corrected below once the maintainer caught it. |                                                                                                                                                                                                                                                  |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Casks (the macOS-only _artifact types_ within them)                                                                                                                                                                                                                                                                            | `internal/brew/types.go` (`IsCask` runs through nearly every type), `internal/security/security.go`/`precheck.go`'s Gatekeeper checks, `internal/security/leftovers.go`'s `~/Library/*` scan paths, `RevealInFinder` (`open -R`)                 | Cask itself is not macOS-only. Verified directly against this machine's installed Homebrew source (`$(brew --repository)/Library/Homebrew/cask/`): the Cask DSL has real `on_system`/`on_macos`/`on_linux` conditional blocks (`cask/dsl.rb`) so one cask file can declare different behavior per OS, and `cask/artifact/appimage.rb` and `binary.rb` are genuine, implemented Linux-native artifact types (AppImage's `install_phase` really does `chmod +x` and places the file at `config.appimagedir`; `binary` symlinks into `HOMEBREW_PREFIX/bin`) -- not stubs, not DSL-only. Shell completions (`bashcompletion.rb`/`zshcompletion.rb`/etc.) and `manpage.rb` are unix-generic too. What's genuinely macOS-only are the artifact types tied to Apple-specific OS integration: `app` (`.app` bundles), `pkg`, `prefpane`, `qlplugin`, `mdimporter`, `input_method`, `colorpicker`, `screen_saver`, `dictionary`, `internet_plugin`, plus `zap`'s trash paths, which are written against macOS `~/Library` conventions specifically. So the correct framing is per-artifact-type, not per-cask: `internal/brew/types.go`'s single `IsCask bool` needs to become artifact-type-aware (does this specific cask define anything Linux can act on) rather than a blanket "cask = macOS" assumption, and `--appdir`/Adopt's `/Applications` scan stay macOS-specific regardless (nothing maps `appimagedir`/`binarydir` to an "Adopt existing installs" flow yet). This needs its own, separate investigation before implementation -- not done here, flagged as follow-up. |
| Vulnerability alerts                                                                                                                                                                                                                                                                                                           | `internal/vulnwatch` (the check) and `internal/app/vulnwatch.go` (schedule, notification, menu bar badge). The notification goes through the same `notifier` as job notifications.                                                               | Same as job notifications.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Job notifications                                                                                                                                                                                                                                                                                                              | `internal/app/notify_darwin.go` (Wails' notification service), shown when a job finishes, or new updates are found, while another app is in front                                                                                                | `notify_other.go` does nothing. Wails' service also covers Linux over D-Bus, so it can be turned on there.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Icon extraction                                                                                                                                                                                                                                                                                                                | `internal/security/icons.go` (`plutil -convert xml1`, `.icns` via `sips`)                                                                                                                                                                        | Linux apps/packages don't carry `.icns`/`Info.plist`; icon sourcing on Linux (`.desktop` file `Icon=` keys, XDG icon theme lookup) is a different mechanism entirely, needs its own implementation.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Reveal-in-Finder                                                                                                                                                                                                                                                                                                               | `internal/security/security.go`'s `RevealInFinder` (`open -R`)                                                                                                                                                                                   | `xdg-open <containing dir>` is the closest equivalent but doesn't support "select this specific file," only "open this folder" -- a real behavior difference to decide on, not just a swapped command.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Window chrome                                                                                                                                                                                                                                                                                                                  | `titleBar()` in `internal/app/windows.go`; the native toolbar in `internal/toolbar` (`HasNativeToolbar`, with `Toolbar.tsx` drawing the header where there isn't one); `Sidebar.tsx`'s drag-region assumptions                                   | Needs a `Linux: &linux.Options{...}` block and a frontend check for whether to reserve the drag-region strip at all (Linux window managers draw their own title bar by default; Wails' Linux webview doesn't have macOS's floating traffic-light problem, so the reserved strip either becomes unnecessary or needs its own Linux-specific height).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

## Proposed shape: a capability layer, not a platform recompile

The pattern already exists in miniature (`ResolveBrewPath`'s candidate-path
list already branches on what's installed, not what's compiled). Generalize
it:

1. **`internal/platform` (new package).** One file per build target
   (`darwin.go` with `//go:build darwin`, `linux.go` with `//go:build linux`),
   exporting a single `Capabilities` struct: `HasGatekeeper`, `HasAppStore`,
   `HasTimeMachine`, `HasTouchID`, plus whatever (deliberately no
   `HasCasks` -- see the corrected Casks row above, cask itself isn't a
   per-platform on/off switch, it's per-artifact-type, so this needs its
   own design rather than one boolean)
   platform-appropriate implementations each file provides for
   notifications/reveal-in-folder/icon extraction behind a shared interface.
   `internal/app/app.go` gets one new bound method, `App.Capabilities()`,
   returning this struct to the frontend once at startup.
2. **Frontend**: a `useCapabilities()` hook (same pattern as the existing
   `*Signal.ts` caches) read once at boot; `Sidebar.tsx`'s nav list and each
   view that assumes a capability (App Store, Adopt, Security's Gatekeeper
   tab, the zap/appdir cask settings) conditionally render based on it,
   rather than assuming macOS.
3. **Build tags on the Go side already do most of the heavy lifting** for
   the pieces in the table above: `internal/security/security_darwin.go`
   (the existing file's content, renamed) plus a new
   `internal/security/security_linux.go` that implements the same function
   signatures where a Linux equivalent exists (notifications, reveal-in-
   folder) and returns "unsupported" errors for the ones that don't
   (Gatekeeper, tmutil).
4. **CI**: a second `runs-on: ubuntu-latest` job in `.github/workflows/ci.yml`
   building the Linux target once step 1-3 land, so cross-platform
   compilation is enforced continuously rather than checked by hand.

This is deliberately not a rewrite: the Homebrew-formula half of the app
(the majority of the UI) needs no platform branch at all, because it was
never macOS-specific to begin with.

## Why native Linux before WSL

WSL is Linux userspace under Windows, not a third platform to build for
directly. Once a native Linux build exists (per the milestone above), WSL
support is most of the way there already for a machine with WSLg (WSL's own
GUI-app support, which forwards Linux GUI windows to the Windows desktop):
the same Linux binary should just run. Where WSL genuinely diverges is a
machine without WSLg, or where the actual desire is a Windows-native shell
around a WSL-side Homebrew install -- that is a different engineering
problem (a Windows build execing into `wsl.exe`, not a Wails Linux build at
all) and shouldn't be conflated with "Linux support" in scope or in a single
milestone.

## Flatpak: a second, complementary Linux app-install path

Not a cask replacement (cask itself works on Linux, see the corrected table
above) -- an additional option Homebrew itself added for the large existing
world of Linux GUI apps that are packaged as Flatpaks rather than as
Homebrew casks with an `appimage`/`binary` artifact. Homebrew shipped
`flatpak` as a first-class `Brewfile` entry type, Linux-only, in **v5.0.4**
(December 2025), with the same verb set casks get on macOS: `brew bundle
dump --flatpak --flatpak-remotes`, `brew bundle install`, `brew bundle
check`, `brew bundle list --flatpak`, `brew bundle cleanup`. Sources:
[webpronews.com](https://www.webpronews.com/homebrew-5-0-4-update-adds-flatpak-support-for-cross-platform-apps/),
[Bluefin project docs](https://docs.projectbluefin.io/blog/flatpak-support-in-brewfiles/).

Using the same `Brewfile`/`brew bundle` plumbing `internal/brew` and
Maintenance's Brewfile tab already drive, a native Linux build could
implement a `flatpak` counterpart to the existing `Cask`/formula handling
(own type, own icon/name/version lookup via `flatpak info`, own install/
uninstall job) as a second catalog alongside Linux casks and formulae, not
instead of them.

Prior art worth knowing about, not competing with mead's own scope here:
[bold-brew](https://bold-brew.com/) is an existing terminal UI that already
manages Homebrew formulae, Mac App Store apps and Flatpak across macOS and
Linux -- confirms this is a validated direction, and is the closest thing
to a cross-platform "mead" that already exists today (as a TUI, not a native
GUI).

## Open questions for a real product decision, not an engineering one

- **Casks on Linux**: corrected above -- cask itself runs on Linux, for a
  real subset of artifact types (`appimage`, `binary`, shell completions,
  man pages). The open question is now which of those mead's Installed/
  Search/Adopt UI should surface for a Linux cask (probably `appimage` and
  `binary` at minimum, since those are the ones a user would actually want
  to browse/install/remove through a GUI) versus treating a Linux cask that
  only defines macOS-only artifact types as simply absent from the Linux
  catalog. Also still open: whether mead additionally adds Flatpak support
  (see below) as a second, complementary Linux app-install path alongside
  cask, given Homebrew's own `brew bundle --flatpak` now exists too.
- **Which distro/desktop environment to target first** for packaging
  (a `.deb`, a Flatpak, an AppImage) and for the tray/notification testing
  matrix (GNOME's D-Bus tray situation is notably different from KDE's).
- **Whether the menu bar item comes to Linux in the first milestone.** The app's
  own checks while its window is open may be enough for v1.
