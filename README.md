# mead

A native Homebrew GUI for macOS, built with Go + [Wails](https://wails.io) + Preact.

[getmead.app](https://getmead.app)

## Features

- **Manage packages:** browse Installed, Search, Discover and curated
  Collections; inspect package details and install formulae or casks.
- **Update safely:** preview upgrades, snooze or hold updates, and review
  changes before bulk actions.
- **Use formulae:** inspect installed commands and run a command once with
  **Try it** before deciding whether to keep it.
- **Maintain Homebrew:** manage taps and services, import or export Brewfiles,
  diagnose setup issues, clean up unused packages and keep local snapshots.
- **Protect the Mac:** scan for vulnerable formulae, inspect app signatures,
  review Homebrew trust and repair broken installs.
- **macOS integrations:** manage App Store apps, adopt existing apps, inspect
  leftover files, and use notifications and the menu bar item.
- **Meadow (optional):** chat with an assistant over ACP, with per-tool access
  controls and approval for Homebrew changes. It can help inspect packages
  and projects; see [the assistant guide](docs/assistant.md).
- **Set up projects:** scan common project files for missing or mismatched
  tools. The scan is local and never reads secret files.
- **Move or restore:** export and restore package snapshots, or move Homebrew
  and mead data to another Mac.
- **13 languages:** English, German, French, Spanish, Italian, Brazilian
  Portuguese, Polish, Japanese, Korean, Simplified and Traditional Chinese,
  Russian and Turkish.

## Data and network

Settings and user data live in `~/Library/Application Support/mead/store.json`.
If mead can't read it at startup, it preserves the file as
`store.json.broken-<date and time>` and starts with empty settings. mead has no
analytics or telemetry of its own.

- Discover and Search statistics come from `formulae.brew.sh` at most once a
  day. No package or user details are sent; the request includes your IP.
  Settings can turn this off.
- Install size checks send the package name and your IP to Homebrew's registry
  or the cask's download host. Settings can turn these checks off.
- Homebrew and `mas` contact the services they need, including GitHub, OSV.dev,
  taps you add, and the App Store. mead runs `brew update` every 30 minutes
  while open; it refreshes the index but never upgrades packages.
- Release notes request the package's GitHub releases. An optional token is
  stored in the macOS Keychain and sent to GitHub for release notes, or passed
  to Homebrew as `HOMEBREW_GITHUB_API_TOKEN`.
- If enabled, assistant chat sends the conversation, tool results and house
  rules to the assistant's provider. mead's MCP server talks to its assistant
  over local standard input and output.
- Copy diagnostics sends nothing. mead previews the text and copies it only
  when you choose Copy.

## Requirements

- [Homebrew](https://brew.sh) 7 or newer, already installed: mead finds it in `/opt/homebrew`, `/usr/local`, `~/homebrew` or `~/.homebrew`, or on your PATH. An account that isn't an administrator can use a Homebrew in a folder it owns, and Setup checks explains what that account can't do
- macOS 13 (Ventura) or newer, on Apple Silicon (arm64) or Intel (x86_64). Homebrew 7 moved Intel Macs to Tier 3 and stops running on them after 1 September 2027, so mead tells Intel Mac users once (a notice you can dismiss, with a Brewfile export for your next Mac). A Mac running mead through Rosetta is Apple Silicon and doesn't see it. On an Intel Mac, or an Apple Silicon Mac on macOS 15 or older (Homebrew no longer tests 14 and older, and expects Tier 1 to move past 15 in or after September 2027), Maintenance > Doctor also shows "Your Mac's outlook": which installed formulae were built from source, which have no bottle for this Mac so the next upgrade builds them from source, which have a bottle now but may stop getting new ones, and what changes on which date. It reads the bottle tags in `brew info --json=v2` and sends nothing anywhere. It follows [Homebrew 7.0.0's announcement](https://brew.sh/2026/09/13/homebrew-7.0.0/) and [Homebrew's support tiers](https://docs.brew.sh/Support-Tiers) as they stood in December 2026.

## Install

Via the [homebrew-mead](https://github.com/DaKiLloTh/homebrew-mead) tap:

```sh
brew tap DaKiLloTh/mead
brew install --cask mead
```

mead's builds are ad-hoc signed and not notarized with an Apple Developer ID.
The tap's cask handles that automatically. If you'd rather install manually,
grab the DMG or zip from the [latest release](../../releases/latest). macOS
blocks the first open of a download. Either right-click `mead.app` and choose
Open, or open System Settings > Privacy & Security, scroll down and click
Open Anyway, or run `xattr -dr com.apple.quarantine /Applications/mead.app`.

### Update

mead tells you when a newer version exists but never replaces itself. Update it
with `brew upgrade --cask mead`.

### Uninstall

Quit mead, including its menu bar item (Quit mead in its menu), then run
`brew uninstall --cask mead`. Add `--zap` to also remove
`~/Library/Application Support/mead` (your favorites, tags, notes and history)
and mead's saved window state. mead's cache in `~/Library/Caches/mead` and its
login item (`~/Library/LaunchAgents/app.mead.login.plist`, written when the menu
bar item is on) are not removed by the cask, so turn the menu bar item off in
Settings first and delete the cache folder if you want it gone. Settings you
changed in mead (keep versions, mirrors, proxy) stay in Homebrew's `brew.env`
because Homebrew and the terminal use them too.

## Development

You need Go, Node 26 and the Wails 3 command:

```sh
go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0
wails3 dev -config build/config.yml
```

Runs mead with hot reload. To use it from a regular browser tab and its
devtools, run `wails3 task serve` and open `http://localhost:8080`: it's the
same app and the same Homebrew, without the window. `serve` runs in dry run
mode: every command that would change Homebrew, the App Store, a service or the
Mac (install, upgrade, uninstall, pin, services, writing `brew.env` or a
Brewfile, moving files to the Trash) writes `dry run: would run ...` to the
job's output and reports success without running, while commands that only
read still run. Set `MEAD_DRY_RUN=0` to make real changes from the browser.
`MEAD_DRY_RUN_HOLD_MS=3000` makes each skipped job take that long, as a real
one would, so you can watch jobs queue up behind each other.
`MEAD_DRY_RUN_SCRIPT=/path/to/file.txt` makes each skipped job print the lines of
that file, spread over the hold time, instead of "dry run: would run ...", and a
last line `#exit 1` makes it fail with that exit code. The file is read each time
a job is skipped. Tests use it to play real brew output (a failure to explain, an
upgrade with progress) without running brew.
The variable only works in this server build (`-tags server`) and in tests; the
shipped app ignores it. The server build has no native file dialogs, so a script
sets `MEAD_TEST_SAVE_PATH` and `MEAD_TEST_OPEN_PATH` to the files an export saves
to and an import opens. A Move to a new Mac export is the user's own file, so it
is written even in dry run. The server build keeps the GitHub token in memory instead of the Keychain, so a browser test never touches the real one, and `MEAD_GITHUB_API=http://127.0.0.1:PORT` points release notes and Test token at a stub GitHub (also only in this build and tests).

The homepage demo is the real frontend on made-up data with a scripted Meadow
tour. `cd frontend && npm run build:demo` writes it to `frontend/dist-demo/`
(add `?interactive=1` to click around), and `npm run test:demo` drives the build
in Chromium. See [docs/demo.md](docs/demo.md).

mead also runs on Linux, but only from source for now. See
[docker/linux-build](docker/linux-build/README.md) to build and try it from a
Mac, and the [status](docs/cross-platform-architecture.md#status) for what's
left.

## Building

```sh
wails3 build
```

Builds for the host OS into `build/bin`: a `.app` bundle on macOS and a
`mead` executable on Linux. Linux builds require GTK 4 and WebKitGTK 6
development libraries; see [the Linux build guide](docker/linux-build/README.md).
The build steps are in `Taskfile.yml`; CI builds both platforms.

The app icon and the menu bar icon are Meadow and a mug of mead, drawn as 8-bit pixel art in
`frontend/src/lib/pixelBee.ts`. After changing the art, run `npm run icons` in `frontend`: it rewrites
`build/appicon.png`, `build/icons.icns` and `internal/app/menubaricon/*.png` with whole-number scaling, and a
test fails if the committed files no longer match.

## Releasing

Don't create releases by hand. Never use GitHub's "Draft a new release"
button or push a `v*` tag yourself. The release workflow only runs when the
release PR is merged, so a hand-made release ships with no builds attached,
and it also stops release-please from creating that version later.

### To cut a release

1. Open the PR titled **`chore(master): release X.Y.Z`** (from the
   `release-please--branches--master` branch). There's always one open if
   anything releasable has merged since the last release.
2. Check its version and changelog. Wait for CI to pass.
3. Squash-merge it.

That's it. `.github/workflows/release.yml` then runs automatically (about
4 minutes) and:

- creates the `vX.Y.Z` tag and GitHub Release
- builds `mead.app` for Apple Silicon (arm64) and Intel (amd64), and
  attaches a zip and a DMG for each
- adds the Gatekeeper install notes to the release body
- mirrors the files to `DaKiLloTh/homebrew-mead` and bumps the cask (needs
  the `HOMEBREW_TAP_TOKEN` secret, and skips with a warning without it)

Follow it with `gh run watch` or in the Actions tab.

### How the version is chosen

PRs are squash-merged, so each PR title becomes a commit on `master`. Titles
must be [Conventional Commits](https://www.conventionalcommits.org)
(`.github/workflows/pr-title.yml` enforces this).
[release-please](https://github.com/googleapis/release-please) reads them
and keeps the release PR up to date:

| PR title | Effect |
| --- | --- |
| `fix: ...` | patch bump (2.0.0 → 2.0.1) |
| `feat: ...` | minor bump (2.0.0 → 2.1.0) |
| `feat!: ...` or a `BREAKING CHANGE:` footer | major bump (2.0.0 → 3.0.0) |
| `docs:`, `chore:`, `refactor:`, `test:`, `ci:` | no release, and not in the changelog |

If only `refactor:`/`chore:`-type PRs have merged, there's no release PR,
and there's nothing to release.

### If a release went wrong

- **A hand-made release or tag exists for the version the release PR
  wants:** delete it with `gh release delete vX.Y.Z --cleanup-tag --yes`,
  then merge the release PR.
- **The release PR merged but the build failed for a flaky reason:** re-run
  the failed jobs from the Actions tab. The upload uses `--clobber`, so
  that's safe. A re-run builds the tag, so a code fix has to go out as the
  next release instead.

Release builds are ad-hoc signed but not notarized (no Apple Developer ID in
this project), so Gatekeeper will block a plain double-click. See the release
notes on each [release](../../releases) for the fix.

## Contributing

Bug reports, ideas, translations and PRs are welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md) for how to get set up and what a PR needs.

## License

[MIT](LICENSE)
