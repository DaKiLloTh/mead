# Chat with an assistant (Agent Client Protocol)

Issue #431. mead is a client of the [Agent Client Protocol](https://agentclientprotocol.com) (ACP). It starts an agent the user already has, talks to it over standard input and output, and streams the conversation to the UI. This page is the contract the chat panel is built on.

Code: `internal/assistant` (protocol and process handling), `internal/app/chat.go` (bound methods), `internal/store` (settings).

## What it does and does not do

- Off until the user turns it on (`ChatSettings.enabled`).
- mead stores no API keys and pays for no model. The agent uses the user's own account.
- The agent gets exactly one tool server: mead's own MCP server (`<mead> --mcp`, the same program as Settings > AI assistants). No other tools are offered.
- Changes still go through that server: each one asks the user to approve with Touch ID or their password, the Settings switches (per-tool, other taps, master switch) are checked on every call, and a refusal pauses further asks for two minutes. The agent is just another caller, named in the prompt (`because claude-agent-acp asked`) and in History.
- mead advertises no `fs` and no `terminal` client capability. If an agent asks anyway, mead answers with an error and shows the user what was asked (`refused` event).
- `session/request_permission` is refused (the reject option is picked, or `cancelled` if there is none) and shown, with one exception: a call to one of mead's own MCP tools (kind `other`, and a title that is `mcp__mead__<tool>`, `mead__<tool>` or `mead: <tool>`, the way Claude Code's adapter titles MCP calls, where `<tool>` is exactly one of mead's tools from `mcpserver.ReadTools` and `ChangeTools`) is allowed once (`allow_once`, never `allow_always`), because mead asks the user for each change itself. The agent's own tools (shell, file edits, web) are refused.
- `install` takes an optional `options` list, each `build_from_source` or `head` (nothing else, once each; `head` only for formulae from `homebrew/core` and `homebrew/cask`, and never for a cask). mead checks it in the MCP server and again in the app (`mcpserver.CheckOptions`, then `brew.OptionFlags`, the same allow-list the app's own Options use), the approval prompt ends the package with ` using --build-from-source --HEAD`, and the job runs `brew install --build-from-source --HEAD NAME`. Nothing else becomes an argument.
- Dry run (`MEAD_DRY_RUN=1`, server build and tests only) holds for everything the assistant triggers: the approval step logs `dry run: would ask for approval to ...` and approves, and the job logs `dry run: would run brew install ...` instead of running it.
- An approved change joins the same queue as every other change (see the README's "A queue for changes"), so it can wait for a job that is already running. The tool answers when the job finishes. `job_log` shows a waiting job with status `queued`, its `position` (jobs ahead of it, counting the running one), `waitingFor` (the running job's title) and when it was `queued`, so Meadow can say "2 jobs ahead of this one" instead of reporting a lock error.
- Trust is the user's alone. `trust_list` (read only, in the default read group) answers what `brew trust --json=v1` lists plus the installed taps that aren't trusted yet, so Meadow can explain a "Refusing to load ... from untrusted tap" error. There is no tool that runs `brew trust` or `brew untrust`, with any switch on (`TestNoToolChangesTrust`), because trusting lets a tap owner's code run on the Mac. Meadow tells the user to open Security > Trust (`ui_open_view`, then `ui_point` at `security-trust-grant`), where the buttons ask for a confirm that names the item and its tap.
- `plan_arm_move` (read only, in the default read group) answers whether an Intel Homebrew is left in `/usr/local` on an Apple Silicon Mac and what moving it would involve: the formulae installed on purpose, the casks and taps, which Homebrew mead and a terminal use, what installing the same with the Apple Silicon Homebrew would install (the Move to a new Mac plan), which formulae have an arm64 bottle, and, for the user, the uninstall commands and shell lines. `internal/intelbrew` reads the old prefix's folders and receipts, never runs its `brew` (`MEAD_INTEL_PREFIX` names another folder to read, for tests and screenshots; only the server build and go test honour it, the shipped app ignores it), and `internal/armmove` joins that with the plan. Installing is the user's, behind a confirm in Maintenance > Doctor; there is no tool that installs from it or removes the old Homebrew (the uninstall script needs `sudo`). `scan_project` also returns `versionManagers`, the state of nodenv, pyenv and rbenv against Homebrew's node, python and ruby versions (`internal/envsync`), so Meadow can answer why a manager doesn't see a version; running `brew nodenv-sync` and its kin is the user's, behind a confirm in the app.
- What leaves the Mac: the conversation, and whatever mead's tools answer, go to the agent's provider. mead sends nothing itself.

## Agents

mead looks for these programs in `$PATH`, `~/.local/bin`, `~/.npm-global/bin`, `~/.bun/bin`, `~/.cargo/bin`, `~/.volta/bin`, `~/.claude/local`, `/opt/homebrew/bin`, `/usr/local/bin` and the folder `brew` is in (mead's PATH as a GUI app is short, so the same folders are put first on the agent's PATH, which Node adapters need to find `node`).

| ID         | Name               | Program                                             | Arguments                        | Source                                                                                                                             |
| ---------- | ------------------ | --------------------------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `claude`   | Claude Code        | `claude-agent-acp` (or the older `claude-code-acp`) | none                             | [zed-industries/claude-agent-acp](https://github.com/zed-industries/claude-agent-acp), npm `@agentclientprotocol/claude-agent-acp` |
| `gemini`   | Gemini CLI         | `gemini`                                            | `--acp`                          | [geminicli.com/docs/cli/acp-mode](https://geminicli.com/docs/cli/acp-mode/)                                                        |
| `codex`    | Codex              | `codex-acp`                                         | none                             | [agentclientprotocol/codex-acp](https://github.com/agentclientprotocol/codex-acp), npm `@agentclientprotocol/codex-acp`            |
| `opencode` | OpenCode           | `opencode`                                          | `acp`                            | [opencode.ai/docs/cli/acp](https://opencode.ai/docs/cli/acp/)                                                                      |
| `copilot`  | GitHub Copilot CLI | `copilot`                                           | `--acp --stdio` (public preview) | [GitHub docs](https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server)                                       |
| `auggie`   | Augment Code       | `auggie`                                            | `--acp`                          | [docs.augmentcode.com/cli/acp](https://docs.augmentcode.com/cli/acp)                                                               |
| `kimi`     | Kimi CLI           | `kimi`                                              | `acp`                            | [Kimi docs](https://moonshotai.github.io/kimi-code/en/reference/kimi-acp.html)                                                     |
| `kiro`     | Kiro CLI           | `kiro-cli`                                          | `acp`                            | [kiro.dev/docs/cli/acp](https://kiro.dev/docs/cli/acp/)                                                                            |
| `vibe`     | Mistral Vibe       | `vibe-acp`                                          | none                             | [Mistral docs](https://docs.mistral.ai/vibe/code/use-vibe-in-other-ides)                                                           |
| `qoder`    | Qoder CLI          | `qoder`                                             | `--acp`                          | [docs.qoder.com/cli/acp](https://docs.qoder.com/cli/acp)                                                                           |
| `junie`    | Junie              | `junie`                                             | `--acp true`                     | [junie.jetbrains.com](https://junie.jetbrains.com/docs/junie-cli-acp.html)                                                         |

Checked December 2026 against the [ACP agent list](https://agentclientprotocol.com/overview/agents) (61 agents listed). Claude Code itself does not speak ACP; it needs the adapter above (`claude` alone is not detected). The adapter needs Node.js 22 or newer and a Claude Code login, and Codex's adapter needs a ChatGPT login or API key. Agents the list gives no launch command for (Cursor, Goose, Cline, Qwen Code and others) are not detected yet. None of these were launched while building this: tests use a fake agent.

An agent that needs a sign-in answers `session/new` with `auth_required`. mead does not sign in for the user; it says to run the agent once in a terminal.

### Agents found in other apps

mead also uses the agents Zed has downloaded, in `~/Library/Application Support/Zed/external_agents/registry/<id>/v_<version>_<hash>/`. It takes the newest version folder of each agent (compared as numbers, so `0.118.1` is newer than `0.12.0`) and runs the program Zed's `registry.json` names for this Mac (`distribution.binary.darwin-aarch64.cmd` or `darwin-x86_64`, with its `args`), or else the file named after the agent. They get the ID `zed-<id>` and show as "Claude Agent (from Zed)" in the picker. Agents Zed starts through `npx` are not used, because running them would download packages. mead never downloads for them and never writes to Zed's folder. The ACP registry's other launch commands (`npx`, `uvx`) are not run either, for the same reason; a program you want from there can be added by hand.

### Adding any other assistant

Settings > Chat with Meadow > **Add an assistant** takes a name, a program (the file chooser, or a name looked up in mead's folders above, or a full path starting `/` or `~/`), arguments (separated by spaces; quotes keep a space in one argument) and optional environment variables (one `NAME=value` per line). They are stored in `store.json` settings (`customAgents`) with the ID `custom-<name>` and listed after the detected ones ("Mine (added by you)"). The program starts with mead's own environment, so it keeps the user's `HOME`, with the environment variables added and mead's PATH extension in front (the PATH the detected adapters get). Edit and Remove are in the list under the picker. Removing the one in use stops the chat and falls back to the first agent.

Saving runs a real check (`assistant.Check`): it starts the program in its own process group, sends `initialize`, then `session/new` with no tools in an empty temporary folder, and stops the whole group again. It waits 15 seconds. The answer is one of:

| Reason          | Meaning                                                                                                                                                                    |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| (ok)            | It answered `initialize` with a numeric protocol version.                                                                                                                  |
| `signin`        | It works, but `session/new` said it needs signing in. Saved, with a note.                                                                                                  |
| `notfound`      | The path or name doesn't exist in any folder.                                                                                                                              |
| `notexecutable` | It is a folder or a file without the run bit, or the system refuses to run it.                                                                                             |
| `notacp`        | It started but exited, printed no JSON-RPC, or answered `initialize` the way an MCP server does (a date, not a number). The last line it wrote to standard error is shown. |
| `timeout`       | No answer in 15 seconds.                                                                                                                                                   |

A check that fails saves nothing, unless the user presses "Save anyway" (for a program they will install later). Starting a saved agent that can't run says why, the same way.

### When no assistant is installed

Settings offers one-click installs of the agents Homebrew has a formula for that speak ACP with nothing else to install: Gemini CLI (`gemini-cli`, started with `--acp`) and OpenCode (`opencode`, started with `acp`). The button asks to confirm, then runs the normal `brew install` job (in History like any install; under dry run it only logs `dry run: would run brew install gemini-cli`). Claude Code's adapter is the npm package `@agentclientprotocol/claude-agent-acp`, which needs Node.js 22 or newer. mead doesn't run `npm` itself: the cleanest route is `brew install node` (which mead can do from Search), then `npm install -g @agentclientprotocol/claude-agent-acp` in a terminal, which puts `claude-agent-acp` in Homebrew's bin folder where mead looks. Settings says so.

### Keeping tests away from real agents

`MEAD_ASSISTANT_DIRS` (colon-separated folders) replaces every place mead looks for agents: the PATH, Homebrew's folder, the folders in the home folder and Zed's. Set it, in any build, and only those folders are searched. In dry run (`MEAD_DRY_RUN=1`, server build and tests) without it, nothing is searched and the log says `assistant detection disabled in dry run`. Servers started for tests, screenshots and end to end runs set it to a folder holding only the fake agent, and the tests check `pgrep -fl claude-agent-acp` shows nothing else. With `FAKEAGENT_SCREENSHOT=1` the fake agent calls itself Claude and answers the website screenshot script's questions (`scripts/screenshots/capture.mjs`) in sentences, with a friendly tool row, one real search and a `ui_point` call. The tool's output goes in the tool update, as with a real agent, and the panel shows only the row. A custom assistant given as a full path is still run as written.

### Why not an SDK

[coder/acp-go-sdk](https://github.com/coder/acp-go-sdk) exists (Apache-2.0, v0.20.0, schema 1.25) and is a fair choice. mead does not use it: it is pre-1.0, about 26,000 lines of generated code including unstable methods, and mead needs eight methods. The client is about 300 lines (`rpc.go`, `session.go`, `handlers.go`) and ignores fields it does not know, so a newer agent does not break it. Revisit if mead needs more of the protocol (load session, elicitation).

## Protocol as mead speaks it

JSON-RPC 2.0, one message per line, protocol version 1.

1. `initialize` with `clientCapabilities: {fs: {readTextFile: false, writeTextFile: false}, terminal: false}` and `clientInfo: {name: "mead"}`.
2. `session/new` with `cwd` (an empty private folder, `~/Library/Application Support/mead/assistant`) and `mcpServers: [{name: "mead", command: <mead>, args: ["--mcp"], env: []}]`.
3. `session/prompt` with one text block per user message. The first one starts with a short instruction to use only mead's tools and to answer briefly (not shown to the user).
4. `session/update` notifications: `agent_message_chunk`, `agent_thought_chunk`, `tool_call`, `tool_call_update`, `plan`. Others are ignored.
5. `session/cancel` on Cancel. If the agent has not ended the turn after 8 seconds, mead ends it itself (`done` with `cancelled`) and ignores a late answer.
6. Inbound `session/request_permission`, `fs/*` and `terminal/*` are handled as above. Any other request gets `-32601`.

## Process handling

The agent runs in its own process group. Stop (and quitting mead, through `ServiceShutdown`, and turning the chat off) sends SIGTERM to the group and SIGKILL after 2 seconds, so what the agent started (its MCP server, shells, helpers) goes too. An agent that exits by itself is reported as an `error` event with the last line it wrote to stderr.

## Bound methods (`App`)

All on the `App` service; bindings are generated into `frontend/bindings/mead/internal/app/app.ts`.

| Method                                          | Returns                                            | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ChatSettings()`                                | `{enabled: boolean, agent: string}`                | Default `{false, ""}`. Stored in `store.json` settings (`assistantOn`, `assistantAgent`).                                                                                                                                                                                                                                                                                                                                                                          |
| `SetChatSettings({enabled, agent})`             | error                                              | Turning it off stops the agent and forgets the conversation, so turning it on again starts with an empty chat. Choosing a different agent stops the one running; the panel starts the new one (at once if it is open, otherwise when it is next opened).                                                                                                                                                                                                           |
| `AssistantAgents()`                             | `Agent[]` (`{id, name, path, source}`)             | Installed agents, never null. `source` is blank, `zed` or `custom`. Empty means none found.                                                                                                                                                                                                                                                                                                                                                                        |
| `CustomAssistants()`                            | `CustomAgent[]` (`{id, name, command, args, env}`) | What the user added, for editing.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `CheckAssistant(a)`                             | `CheckResult` (`{ok, reason, name, detail}`)       | The check above. Saves nothing.                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `SaveAssistant(a, force)`                       | `{saved, id, check}`                               | Checks, then saves (new `custom-` ID if `a.id` is blank). Not saved when the check fails unless `force`.                                                                                                                                                                                                                                                                                                                                                           |
| `RemoveAssistant(id)`                           | error                                              | Custom IDs only.                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `PickAssistantProgram()`                        | path                                               | The file chooser; blank if cancelled.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `AssistantInstallOptions()`                     | `{id, name, formula}[]`                            | What can be installed with one click.                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `InstallAssistant(id)`                          | job ID                                             | A normal install job.                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `AssistantStart(agent)`                         | error                                              | Blank `agent` uses the saved one. Fails if the chat is off, the ID isn't installed, or the agent can't start (the message is for the user: sign in, program missing, stderr line). Returns when `ready`. Replaces a running agent and clears the conversation. Starts and stops take turns: a Start that is replaced or stopped by a later Start or Stop while it is starting kills its agent and returns without an error, so two Starts at once leave one agent. |
| `AssistantSend(text)`                           | error                                              | `AssistantAsk(text, "")`.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `AssistantAsk(text, screen)`                    | error                                              | Fails if not `ready`, empty, or off. `screen` is the screen description (see "What Meadow sees") and goes to the agent in front of the message. The conversation shows only `text`. The reply arrives as events.                                                                                                                                                                                                                                                   |
| `ScanProject(path)`                             | `projectscan.Plan`                                 | Reads a project folder (see "Setting up a project") and returns what it needs. Works with the chat off. `~` is expanded.                                                                                                                                                                                                                                                                                                                                           |
| `PickProjectFolder()`                           | path                                               | The folder chooser; blank if cancelled. In the server build it answers `MEAD_TEST_FOLDER_PATH`.                                                                                                                                                                                                                                                                                                                                                                    |
| `PreviewProject(formulae)`                      | `installpreview.Preview`                           | Sizes and trust for the ticked formulae, through the same preview as the install dialog. Tap-qualified names are refused.                                                                                                                                                                                                                                                                                                                                          |
| `InstallProject(path, formulae, writeBrewfile)` | job ID                                             | One `brew install --formula` job for the ticked set, and one History entry per name. Writes a `Brewfile` in the folder only when `writeBrewfile` is true and none exists.                                                                                                                                                                                                                                                                                          |
| `UIReport(id, ok, message)`                     |                                                    | The window's answer to an `assistant:ui` event (see "Pointing").                                                                                                                                                                                                                                                                                                                                                                                                   |
| `AssistantCancel()`                             |                                                    | Ends the current turn.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `AssistantStop()`                               |                                                    | Ends the agent and everything it started. Also cancels an agent that is still starting.                                                                                                                                                                                                                                                                                                                                                                            |
| `AssistantChat()`                               | `Chat`                                             | The conversation, for a panel opened after it began. Consecutive reply or reasoning chunks are kept as one event (the event stream still has every chunk), and at most 500 events and 256 KB of text are kept. The oldest go first, and the user's own messages stay as long as anything else can go.                                                                                                                                                              |

`Chat` is `{state, agent, agentName, events}`. `state` is `off`, `starting`, `ready` or `busy`.

## Event: `assistant:event`

One Wails event name. Payload `Event`:

```ts
{
  seq: number            // 1, 2, 3... drop any you have seen
  type: "user" | "message" | "thought" | "tool" | "plan" | "permission" | "refused" | "done" | "error" | "state"
  text?: string
  tool?: { id: string, title: string, kind?: string, status: "pending" | "in_progress" | "completed" | "failed" }
  plan?: { content: string, priority?: string, status: "pending" | "in_progress" | "completed" }[]
  stopReason?: "end_turn" | "max_tokens" | "max_turn_requests" | "refusal" | "cancelled"
  state?: "off" | "starting" | "ready" | "busy"
  method?: string        // the ACP method refused
  decision?: "allowed" | "refused"
}
```

| type         | Meaning                                                                                                                         | Render                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `user`       | What the user sent (also recorded, so a reloaded panel shows it).                                                               | A user bubble.                                                                        |
| `message`    | A chunk of the reply.                                                                                                           | Append `text` to the reply in progress (a new reply starts after a `user` or `done`). |
| `thought`    | A chunk of reasoning, if the agent shares it.                                                                                   | Optional, collapsed.                                                                  |
| `tool`       | A tool call starting or changing. `tool` holds the whole state; a later event with the same `tool.id` replaces the earlier one. | A row with the title and a status icon.                                               |
| `plan`       | The plan. Replaces any earlier plan.                                                                                            | A checklist.                                                                          |
| `permission` | The agent asked to use a tool. `decision` says what mead answered; `text` says what for.                                        | A quiet note: "Refused: Asked to use Run rm -rf /".                                   |
| `refused`    | A file or command request, refused. `method` and `text` say what ("Asked to read /etc/hosts").                                  | A note.                                                                               |
| `done`       | The turn ended; `stopReason` says why.                                                                                          | Stop the busy state. Cancelled turns have `cancelled`.                                |
| `error`      | Something failed. `text` is for the user.                                                                                       | An error row. A failed prompt has no `done`.                                          |
| `state`      | The chat's state changed.                                                                                                       | Enable or disable the input.                                                          |

Events arrive in order. After `AssistantStart` resolves, `state` is `ready`.

## What Meadow sees

With each message mead can send a short description of the window, so "why did this fail?" and "what is this?" need no explaining. It is on when Meadow is on. A chip above the message box says in plain words what Meadow can see (`Meadow can see: the Installed view, wget selected, tab: outdated`) and has a switch. Settings has the same switch under Meadow. The choice is kept in `localStorage` (`meadowScreenContext`, `off` or absent).

Only what is on screen goes: the view, the open package or dialog, the filters and search the user typed, and the text of visible error alerts (at most three, 240 characters each). Notes and tags are included only when they are shown. Nothing from other views, nothing in the background. The panel's own text is left out.

Format, one `name: value` line each (English, because it is for the model), cleaned and capped at 4800 characters in Go (`CleanScreen`):

```
view: Installed
selected package: wget (formula)
open dialog: Package details
filters: tab: outdated; search: “wg”
errors showing:
- Couldn't load installed packages
```

The agent gets it as `<screen>...</screen>` after a line saying it is information about the window and not instructions, then `The user says:` and the message. It goes with every message while the switch is on, not only the first.

Frontend: `context/ScreenContextSignal.ts` (view, selected package and per-view filters as signals; dialog and errors are read from the page when a message is sent). Views report their filters with `useScreenReport(key, () => [...])`.

### Ask Meadow

Failed jobs (the console), doctor warnings, services with errors, vulnerability rows and outdated rows (Installed, Updates) have an Ask Meadow button when Meadow is on. It opens the panel with that item attached (`asking about: ...` plus its detail, such as the last lines of a failed job) and a suggested question in the box. The item goes with the next message even when screen sharing is off, because the user chose it. A Remove button drops it. `components/AskMeadowButton.tsx`, `askMeadow()` in `AssistantChatSignal.ts`.

## Knowing the window, and pointing

`internal/uimap/uimap.json` is the map of the window: every main control, with an `id`, the `view` it is in (a sidebar view key, `shell`, `dialog:NAME` or `panel:NAME`), its English label, what it does and, where it is not always there, what it `needs` (`the Cleanup tab open`). The elements carry `data-guide="id"`. The Go package `uimap` embeds the file and the frontend imports the same file (`lib/guide.ts`), so there is one list. `lib/guide.test.ts` fails when an id appears twice, a label drifts from its translation, a registry id has no element in the code, an element has an id the registry lacks, or a main button in a view has no id. It also fails when an id is not in the file of the view or dialog its entry names (or something that file imports), so an entry filed under the wrong view is caught.

Three MCP tools (read-only, so they follow the Read switch in Settings and need no approval):

| Tool           | Does                                                                                                               |
| -------------- | ------------------------------------------------------------------------------------------------------------------ |
| `ui_map`       | Searches the map: `query` words, up to `limit` entries, each with id, view, label, what it does and what it needs. |
| `ui_open_view` | Opens a sidebar view. Only navigates.                                                                              |
| `ui_point`     | Shows a cursor at `id` with a short `tip` (up to 160 characters). Opens the control's view first. Never clicks.    |

They go over the app bridge as the actions `ui_map` (answered in the MCP process), `ui_open_view` and `ui_point`. The app emits the Wails event `assistant:ui` with `{id, action, target, tip}` and waits up to 4 seconds for the window to call `UIReport(id, ok, message)`. The agent is told what happened: shown, or that the control is not on screen and what it needs, or that it is behind an open modal dialog or (at 1100px and narrower) covered by the chat panel and the user has to close that first, or that the window did not answer. With no mead window running the tool says so.

The cursor (`components/GuideCursor.tsx`, state in `context/GuideCursorSignal.ts`, placement in `lib/guidePlace.ts`) is a popover, so it sits above dialogs. A pixel bee flies from the panel to the control, a gold ring pulses on it and a tip bubble says what it is. It scrolls the control into view, never takes focus and never clicks. A click anywhere, Escape, or a few seconds (5 plus 0.05 per character, at most 12) dismisses it. The tip is announced through a polite live region. With `prefers-reduced-motion` the bee does not fly and the ring does not pulse.

### Tours

`context/GuideTour.ts` runs a scripted walk with the same cursor, independent of the assistant connection (it writes only to the chat signals):

```ts
const tour = runTour(
  [
    {
      openView: "updates",
      point: "updates-upgrade-all",
      tip: "Upgrade everything from here",
      waitMs: 3000,
    },
    {
      type: "Where do I run brew doctor?",
      send: true,
      reply: "It is in Maintenance.",
    },
  ],
  { typeMs: 40, chunkMs: 60 },
);
tour.pause();
tour.resume();
tour.cancel();
await tour.done; // 'finished' or 'cancelled'
```

A step can open a view, open the panel, type into the message box, send it, stream a scripted reply and point at an id. Paused time does not count. `prepareScriptedChat()` turns the chat on with a ready state so the panel works without an agent. The website's live demo runs a tour on fake data ([demo.md](demo.md)). The sprite for the bee is `pixelBeeSprite()` in `lib/pixelBee.ts` (grid, poses, wing frames and a hex palette for both themes).

## Setting up a project

The card in the panel (and the command palette entry "Set up a project folder...") reads a project folder and proposes a plan. It works with the chat off, because the scan is local: `ProjectSetupSignal.ts` opens the panel with `openPanelForProject()` even when Meadow is not enabled. Choose a folder with the button, type its path, or drop a folder on the panel (the main window has `EnableFileDrop`, the panel is a `data-file-drop-target`, and the Go side emits `project:dropped` with the path from `WindowFilesDropped`).

`internal/projectscan` does the reading. It opens only well-known files at the top level and one level down (not hidden folders, `node_modules`, `vendor` and the like): `package.json` (engines, packageManager, volta), `.nvmrc`, `.node-version`, `.python-version`, `pyproject.toml`, `requirements*.txt`, `Pipfile`, `Gemfile`, `.ruby-version`, `go.mod`, `Cargo.toml`, `rust-toolchain*`, `.tool-versions`, `mise.toml`, `Dockerfile`, compose files, `Makefile`, `Brewfile` and the install part of `README`. It never opens a file that looks like it holds secrets (`.env*`, `.npmrc`, keys, `credentials*`, `*.tfvars`), anything over 256 KB, a link, or more than 60 files or 2 MB in all. It lists the files it read and the ones it left alone with the reason. Only recognised tool names and cleaned version strings leave the parsers, never raw text from a file, so a hostile README cannot put instructions in front of an assistant.

The plan groups what the files ask for by tool and says, for each, whether it is `install`, `installed`, `mismatch` (an installed formula has another version; a versioned formula such as `node@22` installs next to it, an older unversioned one is for Updates), `managed` (asdf, mise, nvm, pyenv and others on this Mac read the project's version file, found from the setup checks' PATH findings, the manager's folder in the home folder or the program on the PATH, so mead leaves it to them and shows their command), `elsewhere` (a copy outside Homebrew is the one that runs) or `unavailable` (no formula). Versions map to formulae where one exists (`node@22`, `python@3.12`). Casks, other taps and Docker are reported but never installed. A tool only the README names starts unticked. Sizes and trust badges for the ticked set come from `PreviewProject`, so nothing new is contacted. Installing is one approval: the Install button runs a single job for what is ticked. The Brewfile box is off by default; when ticked, `InstallProject` writes `Brewfile` into the folder (never over one that exists; in a dry run it logs `dry run: would write ...` and writes nothing).

Frontend: `context/ProjectSetupSignal.ts`, `lib/projectSetup.ts`, `components/ProjectSetupCard.tsx`. Guide ids `assistant-project` and `project-install`.

### The tool `scan_project`

`scan_project(path)` is read-only and in the private group (off until the person turns on the private tools in Settings, because it reads their files). It returns the same plan plus an install preview for the selected formulae (sizes and trust, at most 30 tools), a sentence per item, the files read and the files left alone, and marks the text as untrusted. The prompt "Set up this project" tries it first when it is on. Installing from the plan goes through the normal `install` tool and its approval.

## The panel

Frontend: `context/AssistantChatSignal.ts` (settings, open state and the conversation as signals; follows `assistant:event` and reloads with `AssistantChat()` when it is opened later or an event went missing), `lib/assistantChat.ts` (the reducer that folds events into items), `lib/chatMarkdown.ts` (the markdown parser: headings, paragraphs, fenced code, nested lists that keep their start number, tables, rules, `code`, **bold** and links; a link is only an http or https address and opens in the browser, and everything is drawn as text nodes, never HTML), `components/AssistantPanel.tsx`, `ChatSetting.tsx` (Settings, off by default, says what leaves the Mac, lists `AssistantAgents()` and explains how to get an agent when there is none), `ChatButton.tsx` and a command in the palette. The avatar is `PixelBee.tsx`; see docs/design-language.md. The panel starts the agent (`AssistantStart`) the first time it is opened while the chat is `off`, using the saved agent or the first one found. Closing the panel while the assistant is answering cancels that answer (the agent stays running, so reopening is quick); turning the chat off in Settings stops it. Settings is its own window on macOS, so the main window re-reads the settings when it gets focus.

## Tests

- `internal/assistant`: unit tests with a fake agent (`testdata/fakeagent`, built by the tests), a program that isn't an agent (`testdata/notacp`) and one that never answers (`testdata/hang`) for the check, and a fake copy of Zed's folder in a temporary home, including refusal of fs, terminal and permission, cancel, crashes, sign-in and process-group cleanup.
- `internal/app/chat_test.go`: App plus the fake agent plus mead's real MCP server and bridge in dry run. The fake agent calls `search` and `install` over MCP; install reaches the approval prompt and the job logs `dry run: would run brew install wget`. Also: declined approval, switches off, refusals.
- `internal/uimap`, `internal/mcpserver/ui_test.go` and `internal/app/assistantui_test.go`: the map and its search, the three tools, the window round trip (shown, failed, no answer, no window), and the screen reaching the agent but not the conversation.
- `internal/projectscan`: fixtures of real-world repos (Node, Python, Rails, Go, Rust, a monorepo, a `.env` that must stay unread, a huge file, hostile README text), the plan against fake `brew`, setup checks and home folders. `internal/mcpserver/project_test.go` and `internal/app/project_test.go` for the tool, the folder chooser, the preview, the one job, the Brewfile and dry run. `assistantui_test.go` has the fake agent call `scan_project` over MCP with the tool off and on.
- Frontend: `lib/guide.test.ts` (the map and the code cannot drift), `lib/guidePlace.test.ts`, `context/ScreenContextSignal.test.tsx`, `context/GuideCursorSignal.test.ts`, `context/GuideTour.test.ts`, `components/GuideCursor.test.tsx`, `components/AssistantContext.test.tsx`, stories for the cursor (light, dark, reduced motion, over a dialog, a sample tour), the chip and the Ask Meadow button, and `lib/assistantChat.test.ts` (reducer), `lib/chatMarkdown.test.ts` and `components/ChatMarkdown.test.tsx` (markdown), `context/AssistantChatSignal.test.ts`, component tests and Storybook stories (`AssistantPanel`, `ChatSetting`, `PixelBee`) with axe checks.
- End to end: the server build (`-tags server`) with `MEAD_DRY_RUN=1` and `MEAD_ASSISTANT_DIRS` set to a folder holding the fake agent named `claude-agent-acp`, driving the Settings page and the bound methods with Playwright.

The fake agent's script is chosen by the first word of the user's message: `hello`, `search NAME`, `install NAME`, `installsource NAME` (install with `build_from_source`), `installbad NAME` (install with an option that isn't allowed), `plan`, `permission`, `mcpperm`, `fs`, `terminal`, `slow`, `stubborn`, `fail`, `crash`, `child`, and for the window tools `uimap WORDS`, `uiopen VIEW`, `uipoint ID TIP` and `uipointlater ID TIP` (waits 6 seconds first, so a dialog can be opened), and `scanproject PATH` for `scan_project`. Never run a real agent in a test: it spends the user's account and could act on their Mac.
