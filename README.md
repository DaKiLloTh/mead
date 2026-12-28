# mead

A native Homebrew GUI for macOS, built with Go + [Wails](https://wails.io) + Preact.

[getmead.app](https://getmead.app)

## Features

- **Dashboard**: what can be upgraded, with a button for each package or all of them, package search, a health summary (vulnerable/deprecated/disabled/pinned packages and failed services) and recent activity
- **Installed**: browse formulae + casks, filter by type/outdated/favorites, bulk multi-select actions, per-row pin (formulae and casks)/upgrade/uninstall, and the other versions Homebrew keeps of a package, such as `node@22`, and installing an older version of a formula, such as `jq@1.7` (`brew version-install`, built from source; mead fetches Homebrew's formula history, about 1 GB, for it and removes it again afterwards)
- **Deprecated and disabled packages**: package details show Homebrew's reason in plain words (in every language mead speaks), the day it was deprecated, the day it is or will be disabled and the replacement it names. Installed and Updates rows carry a one-line notice, and the Dashboard's Deprecated and Disabled counts open the filtered list. "Switch to" asks first, installs the replacement like any install, then offers to uninstall the old package. Assistants get the same facts from `package_info`
- **Leftover app files** (macOS): for any cask, find the settings, caches and support files its app keeps around the Mac (`brew generate-zap`) and move the ones you pick to the Trash
- **Search**: live `brew search` across formulae and casks, install inline, and find which package provides a command (`convert` comes from `imagemagick`)
- **Commands of a formula**: package details for an installed formula list the programs it put in its `bin` and `sbin` (read from the folder `brew --prefix` names, never run), each with Copy, **Type in Terminal** and Try it. Type in Terminal opens Terminal with the command typed at the prompt and not run, so you press Return yourself (zsh; with another shell mead copies the command and says so). The app works out the line to type itself and only accepts a command the formula installed. A keg-only formula's commands show their full path and a note that they aren't on your PATH, and a formula that runs as a service points to Services instead of offering Terminal or Try it. In dry run it only logs "would open Terminal".
- **Try it**: run one command from a formula once and see what it prints, before deciding to keep it. "Try it" is on formula search results and in package details. It opens a panel that shows the exact `brew exec` command. The command is filled in with the program the formula provides (`rg` for ripgrep, read from the installed formula's `bin` folder, with a list to pick from when there are several, and a built-in list of well-known ones for a formula that isn't installed yet, marked as a guess when unknown), and the arguments start as `--help` and runs it only when you press Run, with the arguments passed one by one and never through a shell. `brew exec` installs a formula that isn't installed, and what it is missing, with `brew install`, and leaves it installed. The panel says so before you run it, and offers to uninstall it afterwards. The command itself runs in Homebrew's sandbox (writes only to a temporary folder that is deleted afterwards, and no network unless you tick the box). It stops after 60 seconds (15 minutes when it has to install first), after 256 KB of output, or when you close the panel. Formulae only. An assistant can suggest a try with `propose_try`, which returns the command and never runs it. In dry run (`MEAD_DRY_RUN=1`) it only logs "would run brew exec ..."
- **Install preview**: before anything is installed, a dialog shows what it would do: the packages that come along (only the dependencies you're missing), the download and on-disk size of each, whether it builds from source, which tap it's from and whether Homebrew trusts that tap (`brew trust`), whether the bottle has a published build attestation, whether an app asks for your password (a `.pkg` installer), and known vulnerabilities, open and patched. It uses `brew install --dry-run` for the plan. Anything it can't find out says "Unknown", with the reason on hover, and totals say "at least" when some sizes are missing. Package details show the same sizes, and an assistant gets them through `plan_install` and `package_info`. A switch in Settings turns off mead's own size lookups
- **Install options**: the install confirm (and the Reinstall button in package details) has an Options disclosure, closed unless you used options on that package before. For a formula it offers build from source, the latest development version (`--HEAD`, only when `brew info` says the formula has one and its tap is trusted), use the bottle, don't link it, only its dependencies, ignore dependencies (unsupported, behind an extra confirm), keep the build files, overwrite existing files, force and verbose output. For an app it offers force, adopt the existing app, skip the app's dependencies and verbose output. Only flags from a fixed list for that command are ever passed to brew, each as its own argument, and a line under the options shows the exact command that will run. A build says it has no bottle size and warns that it compiles on your Mac. What you chose is remembered per package, with a Reset button. An assistant's `install` tool takes `options` limited to `build_from_source` and `head` (formulae from Homebrew's own taps only for `head`), and the approval prompt names them. `--debug` is left out because it waits for a terminal, and `--no-quarantine` no longer exists in Homebrew 7.
- **Discover**: the most installed formulae and casks of the last 30 days, and the ones whose installs are growing fastest compared with the 60 days before, from Homebrew's public install statistics. Install inline. Search can also be sorted by most installed. It downloads those statistics from formulae.brew.sh at most once a day (cached, and the last copy is used when you're offline), and a switch in Settings turns that off
- **Collections**: curated package bundles (Web Dev, DevOps, Data Science, …) installable in one click
- **Updates**: per-item or bulk upgrade, a preview of everything Upgrade all would change, snooze updates for a day/week/month (Upgrade all skips them), see what's new in each update (the release notes from the package's GitHub releases, with a link out when there are none), optionally hold each new version back for 1 to 14 days before it counts as ready (Settings, off by default; updates that fix a known vulnerability don't wait, and held updates stay listed with the days left and can still be upgraded by hand), and two saved switches to include apps that update themselves (`--greedy-auto-updates`) and apps whose version is `latest` (`--greedy-latest`)
- **Taps** / **Services**: add (from GitHub or any git address), remove and trust taps (single formulae, casks and commands too: see Security > Trust), start (at login, or only for now), stop, restart and force stop (kill, after a confirm) `brew services`, with their exit codes, logs and the service file, and edit a service's environment variables (saved where Homebrew reads them, with a restart offered)
- **Adopt apps**: scans `/Applications` for apps that match a cask and adopts them via `brew install --cask --adopt`
- **App Store**: Mac App Store apps via the `mas` CLI, with a one-click `brew install mas` when it's missing. Search the App Store, install free apps (or apps you've bought before), update installed ones (one or all) and remove them, each behind a confirm. Installing needs you to be signed in to the App Store app, and install and remove ask for administrator access (Touch ID or password)
- **Security**: CVE scanning for installed formulae via Homebrew's `brew vulns` (OSV.dev data, with severity and patch-aware results), upgrading the vulnerable ones from the results, verifying that formulae were really built by Homebrew (`brew verify`, using its signed build attestations), duplicate-install detection, and per-cask Gatekeeper/code-signing inspection with quarantine-flag removal. The **Trust** tab shows everything Homebrew has been told to trust (`brew trust --json=v1`): whole taps, single formulae, casks and external commands, each with its kind, what it lets Homebrew load in plain words (a tap lets in everything in it, including what is added later; a single formula, cask or command lets in only that one), and when mead trusted it (Homebrew doesn't date its list, so one trusted from a terminal says "Not recorded"). Installed taps Homebrew is ignoring are listed above it with a Trust button. **Stop trusting** runs `brew untrust` after a confirm that says nothing is uninstalled (and that untrusting a tap also drops what you trusted one by one from it). When a job or package details fail with Homebrew's "Refusing to load ... from untrusted tap", mead says which formula, cask or command it refused and offers to trust just that item or its whole tap, each behind a confirm that names it and its tap. Trusting lets code written by the tap's owner run on your Mac, so only you can do it: assistants can read the list (`trust_list`) but no tool trusts or untrusts anything
- **Maintenance**: find packages broken by a missing library (`brew linkage`) and reinstall them, find casks whose app was deleted by hand or left half updated (Repair tab and a count on the Dashboard: for each installed cask it compares Homebrew's Caskroom record with the disk, read only and without opening any app, and lists a missing app, an installer package with no receipt, a Caskroom folder with no installed version, or an app at another version than Homebrew installed, which is shown but not counted for apps that update themselves; Reinstall and Remove entry both ask first, Remove entry runs `brew uninstall --cask` after showing the cask's own uninstall steps and only adds `--force` if you tick the box, and Skip remembers an app on a drive that isn't plugged in), `brew doctor` with each warning explained in plain words (in every language mead speaks) and a Fix button, behind a confirm, where the fix is one safe command (linking an unlinked package, cleaning up broken links), repairs for a broken Homebrew (it checks for your own changes before a reset), cleanup suggestions from real use (packages whose programs haven't run since they were installed or for six months, apps not opened in a year, and formulae only there for something you removed, each with its reason, when it was installed and last used, and its size; pinned packages, ones something needs, your kept Brewfile, favorites and running services are never suggested, and nothing is removed until you pick packages and confirm, through the normal uninstall approval), cleanup (with dry-run + cache size), orphaned-dependency removal (`brew autoremove`) with a Keep button for the ones you want, Brewfile export (choose what goes in) and import (with or without upgrading), **Move to a new Mac** (one zip with your Brewfile and mead's own data: favorites, tags, notes, held updates, pins, running services and portable settings; on the new Mac mead shows what it will install, what is already there, what it skips such as Intel-only or unavailable packages, and what data it merges, then asks once; the bundle's Brewfile is only accepted if every line is a plain package line), a Brewfile you keep up to date (`~/.Brewfile` or the one brew's `--global` picks, or any file you choose: see how it differs from this Mac, add or remove packages from Installed and package details with comments and order kept, install what's missing after you confirm, and check it with `brew vulns --brewfile`; a file mead can't read with certainty is left alone rather than edited), raw `brew config`
- **Snapshots**: dated copies of what is installed, in Maintenance > Snapshots. A snapshot is a Brewfile from `brew bundle dump` (taps, formulae, casks, App Store apps and editor extensions) with the version of every installed package beside it. mead saves one by itself just before a job that changes packages (install, upgrade, uninstall, reinstall, cleanup, autoremove, untap or a Brewfile install, so also before a restore), at most one an hour, and always before Upgrade all (unless one was saved in the last minute); "Take snapshot" saves one by hand, and a switch turns the automatic ones off. The list shows each snapshot's date, why it was taken, how many of each kind it lists and a short label of what changed since the one before (added, removed, updated). It keeps the newest 30 (change it to 5, 10, 60 or 100, or any number from 1 to 365; the oldest are deleted, and the folder is capped at 64 MB). **Compare** shows how this Mac differs from a snapshot now, in plain words: added since (installed now, not in the snapshot), removed since (in the snapshot, not installed now) and a different version now, for taps, formulae, casks, App Store apps and editor extensions. **Restore** shows the same preview as Move to a new Mac (what would be installed, what is already here, what can't be installed on this Mac and why, taps and App Store apps that brew handles) and installs only what is missing, as one `brew bundle install --no-upgrade` job in the job queue after a confirm. It never removes anything and leaves installed packages at their versions. What was added since the snapshot is listed apart with nothing ticked, and removing the ones you tick is a separate step with its own confirm. **Export** saves a snapshot as a plain Brewfile wherever you choose, and Delete removes one. Snapshots are plain files in `~/Library/Application Support/mead/snapshots/` (a `.Brewfile` and a `.json` per snapshot, readable only by you), kept on this Mac only: mead never sends them anywhere, and before a restore the Brewfile is checked as strictly as one from another Mac (only package lines, so a file edited to run something is refused). Meadow can read them with two tools that only look, `list_snapshots` and `diff_snapshot` ("what did I have last Tuesday?", and the "What broke?" prompt compares the newest snapshot from before the problem). Restoring is never a Meadow tool: it is yours to do in mead, or by passing packages to `install`, which asks you to approve
- **Setup checks**: on first launch, and any time in Maintenance > Doctor (below the doctor), mead looks at how Homebrew is set up on this Mac and explains what will go wrong in plain words, with commands to copy and run yourself in Terminal. It checks that Homebrew is found (in `/opt/homebrew`, `/usr/local`, `~/homebrew`, `~/.homebrew` or on your PATH); that your account is an administrator (casks that use an installer package ask for an administrator's password, which mead can't type, and a standard account can't use Homebrew's normal installer); that you can write to Homebrew's folders; whether the prefix is the standard one for your Mac (`/opt/homebrew` on Apple Silicon, `/usr/local` on Intel; a Homebrew in `/usr/local` on an Apple Silicon Mac runs through Rosetta 2); whether there is more than one Homebrew and which one your shell reaches first; whether your shell's startup files set Homebrew up (`brew shellenv`), with the exact line to add and a copy button; whether a folder earlier on your PATH hides a program Homebrew installed (pyenv, asdf, nvm, rbenv, conda, MacPorts, macOS's own tools and another Homebrew, with which programs and which formula they hide); and which installed casks use an installer package. The first-run checklist opens once, only if something needs a look, and Dashboard offers it if Homebrew isn't found. It only reads: mead never runs sudo, never edits a shell file (it only reads them), and never changes anything because of these checks. To see your PATH it runs your login shell once (`$SHELL -l -c`, which reads `.zprofile` but not the interactive `.zshrc`; folders a profile adds for pyenv, asdf, nvm and similar are found by reading the files) and sends nothing anywhere
- **History**: a local activity log of everything mead has done. For a formula mead upgraded (one at a time, with Upgrade all, or at an assistant's request), History and the package details offer to install the version it came from, as its own package (`jq@1.7`) next to the current one, after a confirm that says the `jq` command still runs the current version and how to run the old one (`$(brew --prefix jq@1.7)/bin/jq`). You can pin the current version in the same confirm. Homebrew can't relink an older copy it still keeps (`brew link` always picks the newest), and can't roll back a cask at all, so casks have no previous version to install
- **Why a job is waiting**: when an upgrade or install prints nothing for 15 seconds, mead looks at the processes it started (a read-only `ps`, never `diskutil`, which hangs when macOS's disk service does) and says so in the job console if brew is waiting for macOS to open a disk image (there may be a license or security window to answer), if that has gone on for a minute (macOS may not be answering about its disks: cancel, restart the Mac and try again, the finished download is reused) or if a `sudo` is waiting for a password. A quiet download or build is not called stuck. Cancelling a job now stops everything brew started, such as the waiting `hdiutil`. Meadow's job log tool includes the same reason. Linux never shows the disk image messages.
- **Homebrew settings**: keep old versions, how long downloads are kept, and whether upgrades quit running apps, saved in Homebrew's own `brew.env` so the terminal follows them too
- **Mirrors and proxy**: pick a download mirror (Tsinghua or USTC, or your own https address) and an HTTPS or SOCKS proxy, saved in the same `brew.env` so mead and the terminal agree. A mirror is trusted to serve what you install
- Favorites, tags, and private notes per package, all persisted locally
- **A queue for changes**: jobs that change something (install, upgrade, upgrade all, uninstall, reinstall, cleanup, autoremove, tap, untap, link, pin, Brewfile install, services start and stop) run one at a time, in the order you asked, so two of them never fight over Homebrew's lock. A job that has to wait shows as "Waiting for Install foo" in the job console, with how many jobs are ahead of it, **Cancel** (takes it out of the queue) and **Run next** (moves it to the front). Reading (info, search, outdated, doctor) never waits. App Store changes through `mas` queue among themselves, apart from Homebrew. A job that fails doesn't stop the ones behind it. Each job keeps its own confirm and password prompts. A queued job isn't remembered after mead quits: it is dropped and History says so ("Didn't run: mead quit while it was waiting"). Meadow's job log shows `queued` jobs with their place and what they wait for. In dry run, each queued job logs "would run" when its turn comes.
- A live streaming console for every brew command, with cancel support
- **Mac menus**: every page and main command in the menu bar with a shortcut, and a right-click menu on installed packages
- **Renamed packages**: when Homebrew has renamed a package but it's still installed under the old name, the Dashboard lists it with a "Move to new name" button that asks first and then runs `brew migrate`
- **Links** (macOS): `mead://` links open mead from Shortcuts, Raycast, a script or a browser: `mead://updates`, `mead://search?q=wget`, `mead://package/wget` (add `?type=cask` for a cask) and `mead://install/firefox?type=cask`. They only take you to a page. `mead://install/<name>` opens the package's details, and nothing is installed until you press Install. Links only open packages from Homebrew's own taps or taps you've already added. A name with a slash (`user/tap/name`) is ignored, because Homebrew would add that tap and run its code. Anything else, and any package name Homebrew wouldn't accept, is ignored. Try one with `open "mead://updates"`
- **Separate windows** (macOS): Settings opens in its own window, and so can any package
- **Notifications** (macOS): tells you when an upgrade or other job finishes while you're in another app
- **New vulnerability alerts** (macOS, off by default): turn on "Tell me about new vulnerabilities" in Settings, under Privacy and connections, and mead checks in the background (daily by default, or every 6 or 12 hours or weekly) whether an advisory it hasn't seen before affects a formula you have installed. It sends a notification with the package and its severity, and clicking it opens Security on that package. If the menu bar item is on, it shows a badge and a "New vulnerabilities" entry until you look at Security. Each advisory is mentioned once, the first check after you turn it on only notes what is already known, and it waits until you are in another app. macOS notification and Focus settings decide whether it shows. mead only tells you and never upgrades anything
- **Dock icon**: shows how many updates are waiting, leaving out snoozed and held ones
- **Menu bar item** (macOS): shows how many updates are waiting, with Upgrade all and Open mead. It starts when you log in, and stays when you close mead's window or press ⌘Q. To quit it too, use Quit mead in its own menu. On by default, switchable in Settings
- **AI assistants**: mead is an MCP server, so Claude and other assistants can ask it what's installed (marking outdated packages with the version an upgrade would install), what needs updating (leaving out snoozed ones, and saying how many days are left on ones you're holding back), about vulnerabilities, verification and broken packages, casks whose app was deleted or left half updated (`check_casks`, read only), what Homebrew trusts (`trust_list`, read only; granting or revoking trust is never an assistant action), the commands an installed formula put in its `bin` (in `package_info`), what Homebrew's Intel and older-macOS plans mean for this Mac's packages ("what happens to my packages next year?"), how Homebrew is set up on this Mac (`check_setup`: administrator account, prefix, PATH order and shell, for "why does brew say permission denied?" or "why does the wrong python run?"; it only reads and its commands are for you to run), and read your notes and tags. They can also check which tools a project needs, and install the missing ones with one approval that names every package (the "Set up this project" prompt does it all). They can make a Brewfile of what you installed (or only what has one of your tags), check a Brewfile against this Mac and install what's missing, and list the snapshots mead keeps and compare one with now (`list_snapshots`, `diff_snapshot`: what was added, removed and updated, read only), describe a Move to a new Mac bundle file (`describe_move_bundle`: what it holds, never your notes or tags; it reads a file they name, so it's off until you turn on the private tools), and read a project folder (`scan_project`, also off until you turn on the private tools: see **Set up a project folder** below), and list mead's collections. They can read what's new in an update (release notes from GitHub), and plan an upgrade before doing it (every version that would change, vulnerable packages first, and what's left out because it's snoozed, pinned or on hold), check who signed an app and whether Apple notarized it before installing (downloading one to check needs your approval), and explain your setup: why a package is installed, what's using disk space and what cleanup would free, which folders in your Library look left behind by apps that are gone (only you can delete them, in mead), and which packages look unused (cleanup suggestions: last run or opened, size, and why; they only look, and removing goes through your approval). When something stops working, they can see recent changes from mead's History and Homebrew (including ones made in a terminal, and the days before a date), your services and `brew doctor`'s warnings (each matched to its Homebrew check, with the fix mead offers), and the "What broke?" prompt puts those together. If you turn it on, they can read the output of the last few jobs mead ran (kept in memory while mead is open, only the last lines of each, with escape codes removed and URL passwords and common tokens hidden, and marked as untrusted text), so they can explain why an install or upgrade failed. The "Audit my Mac" prompt runs the vulnerability scan, broken packages, broken casks, `brew doctor`, disk use, verification and (if allowed) leftovers, and writes one report without changing anything. An upgrade plan can be applied with one approval: the assistant passes the planned packages (up to 10 at a time) to upgrade, and the prompt names every one. If you allow it, they can reinstall broken packages and restart services to fix it, install an older version of a formula (built from source, the same way as mead's own button), and add notes and tags to packages or snooze updates for you, which mead shows straight away. If Homebrew's own `brew mcp-server` is also set up in an assistant's config (Claude Code, Claude Desktop, Cursor, Windsurf, Gemini CLI, Codex, opencode or Zed), Settings warns you, because it can change things without asking you and mead's switches don't apply to it (mead only reads those files). Settings shows the line to add it to Claude Code (`claude mcp add mead -- /Applications/mead.app/Contents/MacOS/mead --mcp`) and the JSON for Claude Desktop, Cursor and VS Code. You choose what assistants can use, one switch per tool: looking is on (apart from leftover app files and cleanup suggestions, which say which apps you've had and when you last used them, and job output, which can include paths and text from packages) and changing is off to begin with, sharing your notes and tags has its own switch, and packages from other taps (which make Homebrew add the tap) are blocked unless you allow them. One switch turns assistants off altogether. Assistants never change anything themselves: `mead --mcp` asks the running mead app over a socket only you can open, mead checks it's talking to its own MCP server, and then asks you to approve each change to Homebrew, and each snooze, with Touch ID or your password (notes and tags, which only change mead's own data, don't ask), naming the assistant that asked and any tap a package comes from. mead looks each package up first, so a short name from another tap is blocked like a full one. After you refuse, assistants can't ask again for two minutes. Approved changes run in mead's console and show in History as asked by that assistant
- **Set up a project folder**: choose a folder (the **Set up a project...** button in the Meadow panel, the command palette, or drop a folder on the panel) and mead reads its well-known files (`package.json` engines, `.nvmrc`, `.python-version`, `pyproject.toml`, `Gemfile`, `go.mod`, `Cargo.toml`, `.tool-versions`, `mise.toml`, Dockerfiles, a Makefile, a Brewfile, the README's install lines, at the top level and one folder down) and shows what the project needs: what to install with versions (`node@22`, `python@3.12`), what you already have, version mismatches, and asdf, mise or nvm users are told so rather than fought. Each tool has its size and trust badges from the install preview. One Install button runs one job for what is ticked; a Brewfile is written into the project only if you tick it. It never opens `.env` files, keys, files over 256 KB or links, lists exactly what it read and left alone, and works without Meadow turned on because the scan is local. With Meadow on, the assistant can call `scan_project` (a private tool, off until you turn it on) and explain the plan.
- **Chat with Meadow** (off by default): mead can be a client of the [Agent Client Protocol](https://agentclientprotocol.com), so you can ask in mead itself, such as "what do I need to work with PDFs?" or "is anything I have vulnerable?". Turn it on in Settings, under Privacy and connections, and pick the assistant to use. A chat button then appears in the toolbar (in the sidebar on macOS, where the window's own toolbar has no room) and in the command palette, and opens a panel beside the page that works together with the job console. Meadow, a small pixel-art bee, is the avatar: she flaps her wings, bobs while she works, and scowls after an error or a refusal (and holds still with `prefers-reduced-motion`). Replies stream in as markdown (headings, tables, nested lists, code and links to http and https addresses, which open in your browser; never HTML), tool calls show as one-line status rows, the plan as a checklist, and anything the assistant asked for that mead refused (a file, a command, one of its own tools) as a quiet notice saying what it was. Enter sends, Shift+Enter makes a new line, Stop ends the answer and Escape closes the panel (closing it while the assistant is answering stops the answer). mead starts an assistant you already have (Claude Code through its ACP adapter `claude-agent-acp`, Gemini CLI, Codex through its adapter and others found on your PATH, in `~/.local/bin` or in Homebrew's bin folder, and the copies Zed has downloaded, marked "from Zed"). Any other program that speaks the protocol can be added in Settings with **Add an assistant**: choose the program (or type its name), add arguments and environment variables if it needs them, and mead starts it, does the protocol handshake and says plainly whether it works (not found, can't be run, not an assistant, needs signing in, no answer in time) before it saves anything. You can edit and remove the ones you added. If none is found, Settings offers to install Gemini CLI or OpenCode from Homebrew after you confirm, like any install and gives it only mead's own MCP tools, so every change still asks you to approve it with Touch ID or your password and still follows the Settings switches. The assistant gets no access to your files or a terminal through mead, and if it asks for either, mead refuses and shows what it asked. mead stores no API keys and pays for no model: the assistant uses your own account. What leaves your Mac: the conversation, and whatever mead's tools answer, go to that assistant's provider (Anthropic, Google, OpenAI or whoever runs it). mead sends nothing itself. Meadow sees your screen: with each message mead can send a short description of what is showing (the view, the open package or dialog, filters and any visible error text, nothing off screen), and a chip above the message box says what Meadow can see and has a switch, also in Settings. Meadow can also show you where things are: she knows every main control in mead and can fly a pointer there with a tip (it never clicks), through three read-only tools, `ui_map`, `ui_open_view` and `ui_point`. Failed jobs, doctor warnings, service errors, vulnerabilities and outdated rows have an Ask Meadow button that opens the chat with that item attached. See [docs/assistant.md](docs/assistant.md).
- **13 languages**: English, German, French, Spanish, Italian, Brazilian Portuguese, Polish, Japanese, Korean, Simplified and Traditional Chinese, Russian and Turkish

Favorites, tags, notes, snoozes, history, and when mead first saw each pending update (for the wait) are stored locally in
`~/Library/Application Support/mead/store.json`. If mead can't read that file when it starts, it moves it to `store.json.broken-<date and time>`, starts with empty settings and tells you once, so nothing is overwritten. mead has no analytics or
telemetry of its own. mead makes three kinds of request itself. The first is for Discover (and
sorting Search by most installed): a plain GET of up to four public files from
`https://formulae.brew.sh/api/analytics/` (`install-on-request/30d.json`,
`install-on-request/90d.json`, `cask-install/30d.json` and
`cask-install/90d.json`), made only when you open Discover or sort by most
installed, and at most once a day because they're cached under
`~/Library/Caches/mead/discover`. Nothing about you or your packages is sent,
and Settings has a switch to turn it off. The rest of the network traffic
comes from the tools it runs for you:
`brew` (Homebrew, GitHub and the host of any tap you add from another git
address, with Homebrew's analytics turned off for mead's commands), `brew vulns` (OSV.dev, and in the background for the formulae the update hold is holding back while it's turned on, and for everything installed on the schedule you choose while "Tell me about new vulnerabilities" is on), `brew verify` (it fetches Homebrew's build attestations from GitHub), `mas` (the App Store), and
`brew gist-logs` when you choose to share logs from a failed install. While mead is open it runs `brew update` every 30 minutes to refresh Homebrew's package index, and mead's other commands don't update Homebrew on their own. That only refreshes the index and never upgrades anything. Installing an older version of a formula fetches Homebrew's formula history from GitHub (about 1 GB) and removes it again afterwards.
The second is the release notes: when you open the release notes of an update (or an assistant asks for them), it asks `api.github.com` for the releases of that one GitHub repository, with no token and no cookies, and remembers the answer for an hour. It sends the repository's owner and name and, as any request does, your IP address, and only for packages whose homepage or source is on github.com.
The third is the install preview: to size a formula's bottle it asks `ghcr.io` (Homebrew's registry, with Homebrew's own anonymous token) for the bottle's manifest and, if that fails, sends a `HEAD` request for the bottle itself, and to size a cask it sends a `HEAD` request (or, if refused, a request for its first byte) to the cask's own download address, wherever that is hosted. Each request names the package and carries your IP address, as any request does, with no cookies or account. Answers are remembered while mead runs (a cask's for an hour). A switch in Settings, under Privacy, turns these off. Brew's own plan (`brew install --dry-run`, `brew trust --json=v1`) and the vulnerability check (`brew vulns`, OSV.dev) are run by Homebrew and are unaffected by it.
If you turn on the chat with an assistant, mead starts that assistant on your Mac, and the conversation goes to its provider. mead makes no request for it itself.
`mead --mcp` only talks to the assistant that started it, over standard input
and output on your Mac. What it answers goes to that assistant, and on to
whoever runs its AI model. Paths in your home folder are sent as `~`, so your
username isn't. Settings lists what assistants asked (the last 500 requests,
with which assistant and whether it worked, but not mead's answers), and you
can clear it.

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
The variable only works in this server build (`-tags server`) and in tests; the
shipped app ignores it. The server build has no native file dialogs, so a script
sets `MEAD_TEST_SAVE_PATH` and `MEAD_TEST_OPEN_PATH` to the files an export saves
to and an import opens. A Move to a new Mac export is the user's own file, so it
is written even in dry run.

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

Produces `build/bin/mead.app`. The steps are in `Taskfile.yml`. See `.github/workflows/ci.yml` for the same
build running in CI on every push.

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
