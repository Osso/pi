# Using Pi

This page collects day-to-day usage details that do not fit on the quickstart page.

## Interactive Mode

<p align="center"><img src="images/interactive-mode.png" alt="Interactive Mode" width="600"></p>

The interface has four main areas:

- **Startup header** - shortcuts, loaded context files, prompt templates, skills, and extensions
- **Messages** - user messages, assistant responses, tool calls, tool results, notifications, errors, and extension UI
- **Editor** - where you type; border color indicates the current thinking level
- **Footer** - working directory, session name, token/cache usage, cost, context usage, and current model

The editor can be replaced temporarily by built-in UI such as `/settings` or by custom extension UI.

### Editor Features

| Feature | How |
|---------|-----|
| File reference | Type `@` to fuzzy-search project files |
| Path completion | Press Tab to complete paths |
| Multi-line input | Shift+Enter, or Ctrl+Enter on Windows Terminal |
| Images | Paste with Ctrl+V, Alt+V on Windows, or drag into the terminal |
| Shell command | `!command` runs and sends output to the model |
| Hidden shell command | `!!command` runs without sending output to the model |
| External editor | Ctrl+G opens `externalEditor`, `$VISUAL`, `$EDITOR`, Notepad on Windows, or `nano` elsewhere |

See [Keybindings](keybindings.md) for all shortcuts and customization.

## Slash Commands

Type `/` in the editor to open command completion. Extensions can register custom commands, skills are available as `/skill:name`, and prompt templates expand via `/templatename`. Slash-prefixed input must name a built-in command, extension command, skill, or prompt template; otherwise pi rejects it with `Unknown slash command: /name` instead of sending it to the model.

| Command | Description |
|---------|-------------|
| `/login`, `/logout` | Manage OAuth or API-key credentials |
| `/model` | Switch models for the currently viewed live session |
| `/scoped-models` | Enable/disable models for Ctrl+P cycling |
| `/settings` | Thinking level, theme, message delivery, transport |
| `/usage [reset]` | Account quota for the current Codex provider or `claude-bridge`; reset credits are Codex-only |
| `/usage all` | Consolidated Codex provider, Claude account, and DeepSeek pool usage, regardless of the current model |
| `/usage claude` | Claude bridge accounts only, in the account table format |
| `/usage openai` | Codex provider accounts plus OpenAI API platform spend, in separate tables |
| `/usage deepseek` | DeepSeek pool provider usage: day/week/month windows, remaining credits, and US Central reset times |
| `/sandbox [<profile> <scope>]` | Select or set `read-only`, `workspace-write`, `full-access`, or session `inherit` for `session`, `project`, or `global` scope |
| `/effort [level]` | Choose a supported thinking level (`max`/`ultra` when advertised), or set one directly |
| `/multi-agent [proactive|explicit]` | Set delegation policy; defaults to proactive and persists in the session branch |
| `/debug`, `/debug off` | Enable or disable the privileged local live-process JavaScript REPL |
| `/resume` | Pick from previous sessions |
| `/archive` | Archive the current persisted session; accepts no arguments |
| `/unarchive` | Clear archive state for the current persisted session; accepts no arguments |
| `/agents` | Open agent switcher |
| `/new` | Start a new session |
| `/continue` | Continue the current transcript without adding a user message |
| `/name <name>` | Set session display name |
| `/session` | Show session file, ID, messages, tokens, and cost |
| `/tree` | Jump to any point in the session and continue from there |
| `/trust` | Save project trust decision for future sessions |
| `/fork` | Create a new session from a previous user message |
| `/clone` | Duplicate the current active branch into a new session |
| `/compact [prompt]` | Manually compact context, optionally with custom instructions |
| `/copy` | Copy last assistant message to clipboard |
| `/export [file]` | Export session to HTML or JSONL |
| `/import <file>` | Import and resume a session from a JSONL file |
| `/share` | Upload as private GitHub gist with shareable HTML link |
| `/reload` | Reload keybindings, extensions, skills, prompts, context files, and `models.json` |
| `/hotkeys` | Show all keyboard shortcuts |
| `/changelog` | Display version history |
| `/quit` | Quit pi |

When a running subagent is selected with `/agents`, `/model`, its selector, and Ctrl+P model cycling change that child session only. The footer updates immediately with the child's model and thinking level. Model and thinking changes persist to the selected session; they never rewrite `settings.json` defaults.

`/usage` routes to the current provider: Codex models use their selected Codex provider account; `claude-bridge` delegates to the bridge through `claude-bridge:usage-request` and reports the currently selected Claude account's subscription windows and reset times without switching accounts. Other providers use the default `openai-codex` account. Claude requires the bridge usage handler; `/usage reset` is unsupported for Claude.

`/usage all` shows every Codex provider and Claude bridge account in one account table: 5-hour %, weekly %, provider, account, then US Central reset times (`America/Chicago`, automatically switching between CST and CDT) or the account's error. The reset timestamp heading remains `Central`. A separate `Resets` column shows Codex's available reset-credit count when the API reports it: `0` means a reported zero; `-` means absent/unreported or a Claude row. This count is not reset history or a timestamp. Values a provider does not report show as `-`. The active Codex provider and selected Claude account are marked (`*` for Claude); logged-out providers, unavailable data, and account errors remain visible. Claude reporting requires the bridge. A second `DeepSeek pool usage` table follows with the same rows as `/usage deepseek`. Both tables are published as one `usage-all` message. The command does not switch accounts or models; provider IDs and matching emails do not establish whether quotas are separate. See the [consolidated usage spec](../../../docs/specs/consolidated-usage-view.md).

`/usage claude` and `/usage openai` are scoped versions of the account table: `claude` reports only Claude bridge accounts and makes no Codex request, `openai` reports only Codex providers and does not request Claude accounts. They publish `usage-claude` and `usage-openai` messages. `/usage deepseek` remains the DeepSeek pool report only.

`/usage openai` and `/usage all` also add an `OpenAI API platform spend` table for every configured provider whose base URL is `https://api.openai.com/v1` and that has a stored credential. Each row shows the account email and USD spend today and month-to-date (UTC days), read from `GET /v1/organization/costs`. That endpoint needs an Admin key (`sk-admin-...`), which is separate from the project key used for models: store it in `<agent dir>/<providerId>-admin.key`, for example `~/.config/pi/agent/openai-admin.key` and `~/.config/pi/agent/openai-secondary-admin.key`. Without that file the row states the expected path and makes no costs request. The prepaid credit balance is not shown because no OpenAI API exposes it; the platform dashboard is the only source.

Codex `/usage` and `/usage reset` reports, including no-reset-credits results, show the full report immediately in a UI notification when the session is busy, including during `Waiting for tool`. The custom report is also retained for the next turn (`deliverAs: "nextTurn"`), without steering or interrupting active work. Idle sessions keep the existing custom-report display. Claude bridge reporting is unchanged.

`/usage deepseek` reports the DeepSeek pool members from each provider's own API: `opencode-go` rolling/weekly/monthly percentages, `open-grove` daily/weekly percentages, `openrouter` and `openrouter-gc` weekly key limit plus remaining credits, the official `deepseek` account balance, and `commandcode` five-hour/weekly windows, billing-period usage, and remaining monthly credits. Providers without a stored key show `not logged in`; per-provider failures stay as error rows. `/usage all` includes this table after the account table. Reset timestamps use the same US Central formatting as the account table, and values a provider does not report show as `-`. See the [consolidated usage spec](../../../docs/specs/consolidated-usage-view.md).

After enabling `/debug`, attach from another terminal:

```bash
pi debug attach <session-id>
```

Use `/session-id` to display the current session ID. Debug evaluation has Pi's full process privileges and is intended only for trusted local diagnosis.

## Message Queue

You can submit messages while the agent is still working:

- **Enter** queues a steering message, delivered after the current assistant turn finishes executing its tool calls.
- **Alt+Enter** queues a follow-up message, delivered after the agent finishes all work.
- **Escape** aborts and restores queued messages to the editor.
- **Alt+Up** retrieves queued messages back to the editor.

New-turn submissions appear in the transcript as soon as the accepted, transformed message is prepared, so slow extension processing before agent startup does not delay the visible user message. The later agent event reconciles that display without duplication.

On Windows Terminal, Alt+Enter is fullscreen by default. Remap it as described in [Terminal setup](terminal-setup.md) if you want pi to receive the shortcut.

Configure delivery in [Settings](settings.md) with `steeringMode` and `followUpMode`. Sandbox profiles resolve as session override, project setting, then global setting; use `/sandbox <read-only|workspace-write|full-access|inherit> <session|project|global>` for direct control, with `inherit` valid only for session scope.

## Sessions

Sessions are saved automatically to `~/.config/pi/agent/sessions/`, organized by working directory.

```bash
pi -c                  # Continue most recent session
pi -r                  # Browse and select a session
pi --no-session        # Ephemeral mode; do not save
pi --name "my task"    # Set session display name at startup
pi --session <path|id> # Use a specific session file or session ID
pi --fork <path|id>    # Fork a session into a new session file
```

Useful session commands:

- `/session` shows the current session file and ID.
- `/tree` navigates the in-file session tree and can summarize abandoned branches.
- `/fork` creates a new session from an earlier user message.
- `/clone` duplicates the current active branch into a new session file.
- `/compact` summarizes older messages to free context.
- `/continue` continues from the current transcript without adding a user message.

Session sandbox overrides are stored in the control-session database for the exact persisted session, survive restart/resume, and do not carry into new or forked sessions. Sandboxed Pyrun runners resolve symlinked commands to their canonical executable target before bwrap mounts and invokes them.

See [Sessions](sessions.md) and [Compaction](compaction.md) for details.

## Context Files

Pi searches the global agent directory and cwd ancestors for context files. It scans all those locations for AGENTS-family files first. If any AGENTS-family file loads successfully anywhere, CLAUDE-family paths are not accessed anywhere; only when none load across the hierarchy does it load every CLAUDE-family file that reads successfully.

For cwd ancestors, `docs/local/memory.md` is loaded when present after that directory's selected instruction-file sequence. It is not loaded from the global agent directory.

Use context files for project conventions, commands, safety rules, preferences, and local overrides. Disable loading with `--no-context-files` or `-nc`, including project memory.

### System Prompt Files

Replace the default system prompt with:

- `.pi/SYSTEM.md` for a project
- `~/.config/pi/agent/SYSTEM.md` globally

Append to the default prompt without replacing it with `APPEND_SYSTEM.md` in either location.

### Project Trust

On interactive startup, pi asks before trusting a project folder that contains project-local settings, resources, or project `.agents/skills` and has no saved decision for the folder or a parent folder in `~/.config/pi/agent/trust.json`. Trusting a project allows pi to load `.pi/settings.json` and `.pi` resources, install missing project packages, and execute project extensions.

Before the trust decision, pi loads only context files, user/global extensions, and CLI `-e` extensions so they can handle the `project_trust` event. Project-local extensions, project package-managed extensions, and project settings are loaded only after the project is trusted. This split also applies when switching to a session from a different cwd whose trust has not been resolved in the current process.

Non-interactive modes (`-p`, `--mode json`, and `--mode rpc`) do not show a trust prompt. Without an applicable saved trust decision, they use `defaultProjectTrust` from global settings: `ask` (default) and `never` ignore those project resources, while `always` trusts them. Pass `--approve`/`-a` or `--no-approve`/`-na` to override project trust for one run.

If no extension or saved decision applies, `defaultProjectTrust` controls the fallback behavior. Set it to `"ask"`, `"always"`, or `"never"` in `~/.config/pi/agent/settings.json`, or change it with `/settings`.

`pi config` and package commands use the same project trust flow, except `pi update` never prompts. Pass `--approve` to trust project-local settings for one command or `--no-approve` to ignore them.

Use `/trust` in interactive mode to save a project trust decision for future sessions, including trust for the immediate parent folder. It writes `~/.config/pi/agent/trust.json` only; the current session is not reloaded, so restart pi for changes to take effect.


## Exporting and Sharing Sessions

Use `/export [file]` to write a session to HTML.

Use `/share` to upload a private GitHub gist with a shareable HTML link.

If you use pi for open source work and want to publish sessions for model, prompt, tool, and evaluation research, see [`badlogic/pi-share-hf`](https://github.com/badlogic/pi-share-hf). It publishes sessions to Hugging Face datasets.

## CLI Reference

```bash
pi [options] [@files...] [messages...]
```

### Argument Parsing

If a built-in option that requires a value is the last argument (for example, `pi --provider`), Pi reports a missing value instead of treating it as an extension flag. Options that already accept values starting with `-`, such as `--system-prompt`, still accept them; `--mode` does not.

Optional values, such as the search for `--list-models`, are unchanged. When Pi reads `--` as the end of options, it treats subsequent arguments as messages or `@` files.

### Package Commands

```bash
pi install <source> [-l]     # Install package, -l for project-local
pi remove <source> [-l]      # Remove package
pi uninstall <source> [-l]   # Alias for remove
pi update [source|self|pi]   # Update pi only, or one package source
pi update --all              # Update pi and packages; reconcile pinned git refs
pi update --extensions       # Update packages only; reconcile pinned git refs
pi update --self             # Update pi only
pi update --extension <src>  # Update one package
pi list                      # List installed packages
pi config                    # Enable/disable package resources
```

These commands manage pi packages and `pi update` can update the pi CLI installation. To uninstall pi itself, see [Quickstart](quickstart.md#uninstall). `pi config` and project package commands accept `--approve`/`--no-approve` to trust or ignore project-local settings for one command. `pi update` never prompts for project trust.

See [Pi Packages](packages.md) for package sources and security notes.

### Modes

| Flag | Description |
|------|-------------|
| default | Interactive mode |
| `-p`, `--print` | Print response and exit |
| `--mode json` | Output all events as JSON lines; see [JSON mode](json.md) |
| `--mode rpc` | RPC mode over stdin/stdout; see [RPC mode](rpc.md) |
| `--export <in> [out]` | Export a session to HTML |

In print mode, pi also reads piped stdin and merges it into the initial prompt:

```bash
cat README.md | pi -p "Summarize this text"
```

### Model Options

| Option | Description |
|--------|-------------|
| `--provider <name>` | Restricts `--model` lookup to a provider, such as `anthropic`, `openai`, or `google`; requires `--model` |
| `--model <pattern>` | Model pattern or ID; supports `provider/id` and optional `:<thinking>` |
| `--api-key <key>` | API key, overriding environment variables |
| `--thinking <level>` | `off`, `minimal`, `low`, `medium`, `high`, `xhigh`, `max`, `ultra` (model-dependent) |
| `--models <patterns>` | Comma-separated patterns for Ctrl+P cycling |
| `--list-models [search]` | List available models |

### Session Options

| Option | Description |
|--------|-------------|
| `-c`, `--continue` | Continue the most recent session |
| `-r`, `--resume` | Browse and select a session (needs an interactive terminal on stdin) |
| `--session <path\|id>` | Use a specific session file or partial UUID |
| `--fork <path\|id>` | Fork a session file or partial UUID into a new session |
| `--session-dir <dir>` | Custom session storage directory |
| `--no-session` | Ephemeral mode; do not save; does not disable Supervisor |
| `--no-supervisor` | Standalone worker; requires `--no-session`. See [worker contract](../../../docs/specs/standalone-worker.md) |
| `--name <name>`, `-n <name>` | Set session display name at startup |

### Tool Options

| Option | Description |
|--------|-------------|
| `--tools <list>`, `-t <list>` | Allowlist specific built-in, extension, and custom tools |
| `--exclude-tools <list>`, `-xt <list>` | Disable specific built-in, extension, and custom tools |
| `--no-builtin-tools`, `-nbt` | Disable built-in tools but keep extension/custom tools enabled |
| `--no-tools`, `-nt` | Disable all tools |

Built-in tools: `read`, `bash`, `edit`, `write`, `grep`, `find`, `ls`, `outline`, `symbol`, `references`, `change_working_directory`, `resume_session`, `search_current_session_history`, `list_sessions`, `channel_post`, `ask_questions`, `ask_supervisor`, `answer_user_question`.

`change_working_directory` changes the session's working directory without switching sessions. When used during an active agent turn, Pi continues that turn after the change without requiring another user prompt.

### Asking questions

In interactive TUI sessions, agents must use `ask_questions` for all user questions, never chat. Every call requires `blocking`: `true` waits for answers; `false` queues a panel and lets independent authorized work continue. Nonblocking requests require a persisted session and control database. Panels run serially; answers and cancellation arrive through the runtime inbox with `requestId` equal to the originating `toolCallId`.

Omit `options` for free-text input; otherwise provide 2–4 choices and let Pi add Other. Existing choice, multi-select and tab navigation remain available. Pending questions are process-local and are not recovered after restart; only submitted results use the durable mailbox. See the [question contract](../../../docs/specs/ask-questions-tool.md).

```json
{"blocking": false, "questions": [{"question": "What should the project be named?"}]}
```

### Resource Options

| Option | Description |
|--------|-------------|
| `-e`, `--extension <source>` | Load an extension from path, npm, or git; repeatable |
| `--no-extensions` | Disable extension discovery |
| `--skill <path>` | Load a skill; repeatable |
| `--no-skills` | Disable skill discovery |
| `--prompt-template <path>` | Load a prompt template; repeatable |
| `--no-prompt-templates` | Disable prompt template discovery |
| `--theme <path>` | Load a theme; repeatable |
| `--no-themes` | Disable theme discovery |
| `--no-context-files`, `-nc` | Disable `AGENTS.md`, `AGENTS.local.md`, `CLAUDE.md`, `CLAUDE.local.md`, and project `docs/local/memory.md` context-file discovery |

Combine `--no-*` with explicit flags to load exactly what you need, ignoring settings. Example:

```bash
pi --no-extensions -e ./my-extension.ts
```

### Other Options

| Option | Description |
|--------|-------------|
| `--system-prompt <text>` | Replace default prompt; context files and skills are still appended |
| `--append-system-prompt <text>` | Append to system prompt |
| `--verbose` | Force verbose startup |
| `-a`, `--approve` | Trust project-local files for this run |
| `-na`, `--no-approve` | Ignore project-local files for this run |
| `-h`, `--help` | Show help |
| `-v`, `--version` | Show version |

### File Arguments

Prefix files with `@` to include them in the message:

```bash
pi @prompt.md "Answer this"
pi -p @screenshot.png "What's in this image?"
pi @code.ts @test.ts "Review these files"
```

### Examples

```bash
# Interactive with initial prompt
pi "List all .ts files in src/"

# Non-interactive
pi -p "Summarize this codebase"

# Non-interactive with piped stdin
cat README.md | pi -p "Summarize this text"

# Named one-shot session
pi --name "release audit" -p "Audit this repository"

# Different model
pi --provider openai --model gpt-4o "Help me refactor"

# Model with provider prefix
pi --model openai/gpt-4o "Help me refactor"

# Model with thinking level shorthand
pi --model sonnet:high "Solve this complex problem"

# Limit model cycling
pi --models "claude-*,gpt-4o"

# Read-only mode
pi --tools read,grep,find,ls -p "Review the code"

# Disable one extension or built-in tool while keeping the rest available
pi --exclude-tools ask_questions
```

### Environment Variables

| Variable | Description |
|----------|-------------|
| `PI_CODING_AGENT_DIR` | Override config directory; default is `~/.config/pi/agent` |
| `PI_CODING_AGENT_SESSION_DIR` | Override session storage directory; overridden by `--session-dir` |
| `PI_PACKAGE_DIR` | Override package directory, useful for Nix/Guix store paths |
| `PI_OFFLINE` | Disable startup network operations, including update checks, package update checks, and install/update telemetry |
| `PI_SKIP_VERSION_CHECK` | Skip the Pi version update check at startup. This prevents the `pi.dev` latest-version request |
| `PI_TELEMETRY` | Override install/update telemetry and provider attribution headers: `1`/`true`/`yes` or `0`/`false`/`no`. This does not disable update checks |
| `PI_CACHE_RETENTION` | Set to `long` for extended prompt cache where supported |
| `VISUAL`, `EDITOR` | Fallback external editor for Ctrl+G when `externalEditor` is unset; defaults to Notepad on Windows and `nano` elsewhere |

## Design Principles

Pi keeps the core small and pushes workflow-specific behavior into extensions, skills, prompt templates, and packages.

It intentionally does not include built-in MCP, sub-agents, permission popups, plan mode, to-dos, or background bash. You can build or install those workflows as extensions or packages, or use external tools such as containers and tmux.

For the full rationale, read the [blog post](https://mariozechner.at/posts/2025-11-30-pi-coding-agent/).
