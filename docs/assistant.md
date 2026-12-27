# Chat with an assistant (Agent Client Protocol)

Issue #431. mead is a client of the [Agent Client Protocol](https://agentclientprotocol.com) (ACP). It starts an agent the user already has, talks to it over standard input and output, and streams the conversation to the UI. This page is the contract the chat panel is built on.

Code: `internal/assistant` (protocol and process handling), `internal/app/chat.go` (bound methods), `internal/store` (settings).

## What it does and does not do

- Off until the user turns it on (`ChatSettings.enabled`).
- mead stores no API keys and pays for no model. The agent uses the user's own account.
- The agent gets exactly one tool server: mead's own MCP server (`<mead> --mcp`, the same program as Settings > AI assistants). No other tools are offered.
- Changes still go through that server: each one asks the user to approve with Touch ID or their password, the Settings switches (per-tool, other taps, master switch) are checked on every call, and a refusal pauses further asks for two minutes. The agent is just another caller, named in the prompt (`because claude-agent-acp asked`) and in History.
- mead advertises no `fs` and no `terminal` client capability. If an agent asks anyway, mead answers with an error and shows the user what was asked (`refused` event).
- `session/request_permission` is refused (the reject option is picked, or `cancelled` if there is none) and shown, with one exception: a call to one of mead's own MCP tools (title starting `mcp__mead__`, `mead__`, `mead:` or `mead.`, and not of kind read, edit, delete, move or execute) is allowed once (`allow_once`, never `allow_always`), because mead asks the user for each change itself. The agent's own tools (shell, file edits, web) are refused.
- Dry run (`MEAD_DRY_RUN=1`, server build and tests only) holds for everything the assistant triggers: the approval step logs `dry run: would ask for approval to ...` and approves, and the job logs `dry run: would run brew install ...` instead of running it.
- What leaves the Mac: the conversation, and whatever mead's tools answer, go to the agent's provider. mead sends nothing itself.

## Agents

mead looks for these programs in `$PATH`, `~/.local/bin`, `~/.npm-global/bin`, `~/.bun/bin`, `~/.cargo/bin`, `~/.volta/bin`, `~/.claude/local`, `/opt/homebrew/bin`, `/usr/local/bin` and the folder `brew` is in (mead's PATH as a GUI app is short, so the same folders are put first on the agent's PATH, which Node adapters need to find `node`).

| ID | Name | Program | Arguments | Source |
|---|---|---|---|---|
| `claude` | Claude Code | `claude-agent-acp` (or the older `claude-code-acp`) | none | [zed-industries/claude-agent-acp](https://github.com/zed-industries/claude-agent-acp), npm `@agentclientprotocol/claude-agent-acp` |
| `gemini` | Gemini CLI | `gemini` | `--acp` | [geminicli.com/docs/cli/acp-mode](https://geminicli.com/docs/cli/acp-mode/) |
| `codex` | Codex | `codex-acp` | none | [agentclientprotocol/codex-acp](https://github.com/agentclientprotocol/codex-acp), npm `@agentclientprotocol/codex-acp` |
| `opencode` | OpenCode | `opencode` | `acp` | [opencode.ai/docs/cli/acp](https://opencode.ai/docs/cli/acp/) |
| `copilot` | GitHub Copilot CLI | `copilot` | `--acp --stdio` (public preview) | [GitHub docs](https://docs.github.com/en/copilot/reference/copilot-cli-reference/acp-server) |
| `auggie` | Augment Code | `auggie` | `--acp` | [docs.augmentcode.com/cli/acp](https://docs.augmentcode.com/cli/acp) |
| `kimi` | Kimi CLI | `kimi` | `acp` | [Kimi docs](https://moonshotai.github.io/kimi-code/en/reference/kimi-acp.html) |
| `kiro` | Kiro CLI | `kiro-cli` | `acp` | [kiro.dev/docs/cli/acp](https://kiro.dev/docs/cli/acp/) |
| `vibe` | Mistral Vibe | `vibe-acp` | none | [Mistral docs](https://docs.mistral.ai/vibe/code/use-vibe-in-other-ides) |
| `qoder` | Qoder CLI | `qoder` | `--acp` | [docs.qoder.com/cli/acp](https://docs.qoder.com/cli/acp) |
| `junie` | Junie | `junie` | `--acp true` | [junie.jetbrains.com](https://junie.jetbrains.com/docs/junie-cli-acp.html) |

Checked December 2026 against the [ACP agent list](https://agentclientprotocol.com/overview/agents) (61 agents listed). Claude Code itself does not speak ACP; it needs the adapter above (`claude` alone is not detected). The adapter needs Node.js 22 or newer and a Claude Code login, and Codex's adapter needs a ChatGPT login or API key. Agents the list gives no launch command for (Cursor, Goose, Cline, Qwen Code and others) are not detected yet. None of these were launched while building this: tests use a fake agent.

An agent that needs a sign-in answers `session/new` with `auth_required`. mead does not sign in for the user; it says to run the agent once in a terminal.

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

| Method | Returns | Notes |
|---|---|---|
| `ChatSettings()` | `{enabled: boolean, agent: string}` | Default `{false, ""}`. Stored in `store.json` settings (`assistantOn`, `assistantAgent`). |
| `SetChatSettings({enabled, agent})` | error | Turning it off stops the agent. |
| `AssistantAgents()` | `Agent[]` (`{id, name, path}`) | Installed agents, never null. Empty means none found. |
| `AssistantStart(agent)` | error | Blank `agent` uses the saved one. Fails if the chat is off, the ID isn't installed, or the agent can't start (the message is for the user: sign in, program missing, stderr line). Returns when `ready`. Replaces a running agent and clears the conversation. |
| `AssistantSend(text)` | error | Fails if not `ready`, empty, or off. The reply arrives as events. |
| `AssistantCancel()` | | Ends the current turn. |
| `AssistantStop()` | | Ends the agent and everything it started. |
| `AssistantChat()` | `Chat` | The whole conversation (last 500 events), for a panel opened after it began. |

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

| type | Meaning | Render |
|---|---|---|
| `user` | What the user sent (also recorded, so a reloaded panel shows it). | A user bubble. |
| `message` | A chunk of the reply. | Append `text` to the reply in progress (a new reply starts after a `user` or `done`). |
| `thought` | A chunk of reasoning, if the agent shares it. | Optional, collapsed. |
| `tool` | A tool call starting or changing. `tool` holds the whole state; a later event with the same `tool.id` replaces the earlier one. | A row with the title and a status icon. |
| `plan` | The plan. Replaces any earlier plan. | A checklist. |
| `permission` | The agent asked to use a tool. `decision` says what mead answered; `text` says what for. | A quiet note: "Refused: Asked to use Run rm -rf /". |
| `refused` | A file or command request, refused. `method` and `text` say what ("Asked to read /etc/hosts"). | A note. |
| `done` | The turn ended; `stopReason` says why. | Stop the busy state. Cancelled turns have `cancelled`. |
| `error` | Something failed. `text` is for the user. | An error row. A failed prompt has no `done`. |
| `state` | The chat's state changed. | Enable or disable the input. |

Events arrive in order. After `AssistantStart` resolves, `state` is `ready`.

## The panel

Frontend: `context/AssistantChatSignal.ts` (settings, open state and the conversation as signals; follows `assistant:event` and reloads with `AssistantChat()` when it is opened later or an event went missing), `lib/assistantChat.ts` (the reducer that folds events into items, and the markdown-light parser), `components/AssistantPanel.tsx`, `ChatSetting.tsx` (Settings, off by default, says what leaves the Mac, lists `AssistantAgents()` and explains how to get an agent when there is none), `ChatButton.tsx` and a command in the palette. The avatar is `PixelBee.tsx`; see docs/design-language.md. The panel starts the agent (`AssistantStart`) the first time it is opened while the chat is `off`, using the saved agent or the first one found. Closing the panel leaves the agent running; turning the chat off in Settings stops it. Settings is its own window on macOS, so the main window re-reads the settings when it gets focus.

## Tests

- `internal/assistant`: unit tests with a fake agent (`testdata/fakeagent`, built by the tests), including refusal of fs, terminal and permission, cancel, crashes, sign-in and process-group cleanup.
- `internal/app/chat_test.go`: App plus the fake agent plus mead's real MCP server and bridge in dry run. The fake agent calls `search` and `install` over MCP; install reaches the approval prompt and the job logs `dry run: would run brew install wget`. Also: declined approval, switches off, refusals.
- Frontend: `lib/assistantChat.test.ts` (reducer and markdown), `context/AssistantChatSignal.test.ts`, component tests and Storybook stories (`AssistantPanel`, `ChatSetting`, `PixelBee`) with axe checks.
- End to end: the server build (`-tags server`) with `MEAD_DRY_RUN=1` and the fake agent named `claude-agent-acp` first on PATH, driving the bound methods from the browser console.

The fake agent's script is chosen by the first word of the user's message: `hello`, `search NAME`, `install NAME`, `plan`, `permission`, `mcpperm`, `fs`, `terminal`, `slow`, `stubborn`, `fail`, `crash`, `child`. Never run a real agent in a test: it spends the user's account and could act on their Mac.
