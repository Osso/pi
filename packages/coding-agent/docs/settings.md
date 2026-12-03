# Settings

Pi uses JSON settings files with project settings overriding global settings.

| Location | Scope |
|----------|-------|
| `~/.config/pi/agent/settings.json` | Global (all projects) |
| `.pi/settings.json` | Project (current directory) |

Edit directly or use `/settings` for common options.

## Project Trust

On interactive startup, pi asks before trusting a project folder that contains project-local settings, resources, or project `.agents/skills` and has no saved decision for the folder or a parent folder in `~/.config/pi/agent/trust.json`. Trusting a project allows pi to load `.pi/settings.json` and `.pi` resources, install missing project packages, and execute project extensions.

Non-interactive modes (`-p`, `--mode json`, and `--mode rpc`) do not show a trust prompt. Without an applicable saved trust decision, they use `defaultProjectTrust` from global settings: `ask` (default) and `never` ignore those project resources, while `always` trusts them. Pass `--approve`/`-a` or `--no-approve`/`-na` to override project trust for one run.

If no extension or saved decision applies, `defaultProjectTrust` controls the fallback behavior. Set it to `"ask"`, `"always"`, or `"never"` in `~/.config/pi/agent/settings.json`, or change it with `/settings`.

`pi config` and package commands use the same project trust flow, except `pi update` never prompts. Pass `--approve` to trust project-local settings for one command or `--no-approve` to ignore them.

Use `/trust` in interactive mode to save a project trust decision for future sessions, including trust for the immediate parent folder. It writes `~/.config/pi/agent/trust.json` only; the current session is not reloaded, so restart pi for changes to take effect.

## All Settings

### Model & Thinking

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `defaultProvider` | string | - | Default provider (e.g., `"anthropic"`, `"openai"`) |
| `defaultModel` | string | - | Default model ID |
| `defaultThinkingLevel` | string | - | `"off"`, `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`, `"max"`, `"ultra"` (when supported by the selected model) |
| `defaultCodexFastMode` | string | `"off"` | Default `/fast` mode: `"off"`, `"priority"`, or `"ultrafast"` |
| `hideThinkingBlock` | boolean | `false` | Hide thinking blocks in output |
| `hideToolOutput` | boolean | `false` | Hide tool results in the transcript, plus Bash command text and Pyrun code. Tool names and timers remain visible; other call lines remain visible. Toggle in `/settings`. The model still receives full output; local user `!` Bash is unchanged |
| `thinkingBudgets` | object | - | Custom token budgets per token-budget thinking level |

#### thinkingBudgets

```json
{
  "thinkingBudgets": {
    "minimal": 1024,
    "low": 4096,
    "medium": 10240,
    "high": 32768
  }
}
```

`defaultProvider`, `defaultModel`, and `defaultThinkingLevel` initialize new sessions. In the main session, `/model` and `/effort` persist to the current session and also update these defaults. When a running subagent is selected, they persist only to that child session and leave these settings unchanged.

`defaultThinkingLevel` controls reasoning only; delegation mode is not a global settings value. Sessions start in proactive mode, `/multi-agent explicit` changes the current session branch to explicit mode, and the selected delegation mode is restored on reload and branch navigation.

`defaultCodexFastMode` accepts exactly `"off"`, `"priority"`, or `"ultrafast"`; omission and `"off"` disable fast mode. The merged global/project setting is only a fallback when the session branch has no valid persisted `codex-fast-mode` entry. A persisted explicit off or tier wins, and merely opening a session does not persist the configured default.

```json
{
  "defaultCodexFastMode": "priority"
}
```

### UI & Display

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `theme` | string | `"dark"` | Theme name (`"dark"`, `"light"`, or custom) |
| `externalEditor` | string | `$VISUAL`, then `$EDITOR`, then Notepad on Windows or `nano` elsewhere | Command for Ctrl+G external editor; takes precedence over environment variables |
| `quietStartup` | boolean | `false` | Hide startup header |
| `hideCoordinationMessages` | boolean | `false` | Hide mailbox notices (including child-failure notices and broadcasts) and shared-channel messages in interactive chat and queued previews. Toggle **Hide coordination messages** in `/settings`; delivery, persisted messages, model context, cursors, typed prompt history, and unrelated errors remain unchanged |
| `defaultProjectTrust` | string | `"ask"` | Fallback project trust behavior: `"ask"`, `"always"`, or `"never"`. Global setting only |
| `collapseChangelog` | boolean | `false` | Show condensed changelog after updates |
| `enableInstallTelemetry` | boolean | `true` | Send an anonymous install/update version ping after first install or changelog-detected updates. This does not control update checks |
| `enableAnalytics` | boolean | `false` | Opt-in analytics data sharing. Currently only asked for during the experimental first-time setup (`PI_EXPERIMENTAL=1`) |
| `trackingId` | string | - | Analytics tracking identifier, generated when `enableAnalytics` is turned on |
| `doubleEscapeAction` | string | `"tree"` | Action for double-escape: `"tree"`, `"fork"`, or `"none"` |
| `treeFilterMode` | string | `"default"` | Default filter for `/tree`: `"default"`, `"no-tools"`, `"user-only"`, `"labeled-only"`, `"all"` |
| `editorPaddingX` | number | `0` | Horizontal padding for input editor (0-3) |
| `outputPad` | number | `1` | Horizontal padding for user messages, assistant messages, and thinking (0 or 1) |
| `autocompleteMaxVisible` | number | `5` | Max visible items in autocomplete dropdown (3-20) |
| `showHardwareCursor` | boolean | `false` | Show the terminal cursor while TUI positions it for IME support |

For VS Code, include `--wait` so pi resumes after the editor exits:

```json
{
  "externalEditor": "code --wait"
}
```

### Telemetry and update checks

`enableInstallTelemetry` only controls the anonymous install/update ping to `https://pi.dev/api/report-install`. Opting out of telemetry does not disable update checks; Pi can still fetch `https://pi.dev/api/latest-version` to look for the latest version.

Set `PI_SKIP_VERSION_CHECK=1` to disable the Pi version update check. Use `--offline` or `PI_OFFLINE=1` to disable all startup network operations described here, including update checks, package update checks, and install/update telemetry.

### Network

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `httpProxy` | string | - | HTTP proxy URL applied as `HTTP_PROXY` and `HTTPS_PROXY`. Global setting only. |

```json
{
  "httpProxy": "http://127.0.0.1:7890"
}
```

### Warnings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `warnings.anthropicExtraUsage` | boolean | `true` | Show a warning when Anthropic subscription auth may use paid extra usage |

```json
{
  "warnings": {
    "anthropicExtraUsage": false
  }
}
```

### Compaction

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `compaction.enabled` | boolean | `true` | Enable auto-compaction |
| `compaction.idle` | boolean | `true` | Compact eligible idle sessions at 90% of the provider cache TTL; requires `compaction.enabled` |
| `compaction.thresholdTokens` | number | - | Optional auto-compaction threshold as an absolute context token count, capped at 90% of the model context window; positive integer |
| `compaction.backgroundStartTokens` | number | - | Optional context token count that starts speculative background compaction; positive integer. Default: 70% of the model context window. Must be below the normal trigger to take effect |
| `compaction.reserveTokens` | number | `16384` | Summarization output token budget; also determines the default trigger when no token or model threshold is set |
| `compaction.keepRecentMessages` | number | `20` | Most recent context messages (user, assistant, tool results) kept verbatim; older ones are summarized |

```json
{
  "compaction": {
    "enabled": true,
    "reserveTokens": 16384,
    "keepRecentMessages": 20
  }
}
```

To trigger automatic compaction at 500k tokens across projects and models, add this to `~/.config/pi/agent/settings.json`:

```json
{
  "compaction": {
    "thresholdTokens": 500000
  }
}
```

Trusted project settings can override this global value. The configured count triggers at or above `min(thresholdTokens, contextWindow * 0.9)`, taking precedence over the model's `autoCompactionThreshold`, so smaller windows compact at 90%. The `reserveTokens`-based trigger still applies to very small windows. Omit it to retain existing defaults. `reserveTokens` still controls summarization output budgets; `keepRecentMessages` is unchanged. See [compaction.md](compaction.md#when-it-triggers) for trigger details.

Idle compaction requires at least 100,000 context tokens in the latest assistant request on the current model, with no later compaction. It schedules at request start + 54 minutes for Claude models (1-hour cache), + 10.8 hours for `openai-codex-responses` (12-hour cache), or + 4.5 minutes for other providers (5-minute default). The Claude and Codex lifetimes are assumptions, not verified backend retention. Set `"compaction": { "idle": false }` to disable only this trigger; `enabled: false` also disables it. See [idle compaction](compaction.md#idle-compaction) for lifecycle and TTL details.

### Branch Summary

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `branchSummary.reserveTokens` | number | `16384` | Tokens reserved when selecting branch history; summary output is capped at 4096 tokens |
| `branchSummary.skipPrompt` | boolean | `false` | Skip "Summarize branch?" prompt on `/tree` navigation (defaults to no summary) |

### Retry

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `retry.enabled` | boolean | `true` | Enable automatic agent-level retry on transient errors |
| `retry.maxRetries` | number | `30` | Maximum agent-level retries after the initial request |
| `retry.baseDelayMs` | number | `30000` | Initial exponential backoff delay in milliseconds (30s) |
| `retry.maxBackoffMs` | number | `300000` | Maximum agent-level backoff in milliseconds (5min) |
| `retry.provider.timeoutMs` | number | SDK default | Provider/SDK request timeout in milliseconds |
| `retry.provider.maxRetries` | number | `0` | Provider/SDK retry attempts |
| `retry.provider.maxRetryDelayMs` | number | `60000` | Max server-requested delay before failing (60s) |

Main and child Pi sessions share this agent-level policy through `AgentSession`. Each retry doubles the nominal delay from `retry.baseDelayMs`, caps it at `retry.maxBackoffMs`, applies ±20% random jitter, then clamps the sampled wait to `retry.maxBackoffMs`. Default nominal delays before jitter are 30s, 60s, 120s, 240s, 300s, 300s, … . Jitter has no configuration setting.

The five-minute cap limits the exponential backoff, not the provider-requested delay, the 30 retries after the initial request, or total wall-clock time. Provider request latency and any provider-level retry waits add to elapsed time. Existing custom `baseDelayMs` values now set the initial exponential base, not a fixed gap. Success resets the retry sequence; cancellation still stops the wait, and the interactive retry spinner continues into the resumed request.

Provider `Retry-After` handling is split across layers. Providers parse `retry-after-ms`/`retry-after` from a failed response or supported error-message durations such as "try again in …" and "reset after 3h17m42s", and record the delay on the assistant message; provider-internal retries may still wait within `retry.provider.maxRetryDelayMs`. The agent-level policy stops instead of retrying when the recorded delay exceeds `retry.provider.maxRetryDelayMs`. For delays within the cap, the agent waits for the greater of the jittered exponential backoff and the provider-requested delay.

When a provider requests a retry delay longer than `retry.provider.maxRetryDelayMs` (e.g., an OpenAI token-per-minute 429 that resets in 144h, or Google's "quota will reset after 5h"), the turn ends after the first failure with the provider error instead of retrying silently. Set to `0` to disable the cap.

Keep `retry.provider.maxRetries` at `0` unless provider-level retries are explicitly needed. Setting it above `0` can make SDK/provider retries handle out-of-usage-limit errors before Pi sees them, which may block the agent until the provider quota resets in some circumstances.

A terminal OpenAI or Codex quota, usage-limit, or billing-exhaustion error ends the turn on the selected provider. `AgentSession` does not switch providers.

```json
{
  "retry": {
    "enabled": true,
    "maxRetries": 30,
    "baseDelayMs": 30000,
    "maxBackoffMs": 300000,
    "provider": {
      "timeoutMs": 3600000,
      "maxRetries": 0,
      "maxRetryDelayMs": 60000
    }
  }
}
```

### Message Delivery

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `steeringMode` | string | `"all"` | How steering messages are sent: `"all"` or `"one-at-a-time"` |
| `followUpMode` | string | `"one-at-a-time"` | How follow-up messages are sent: `"all"` or `"one-at-a-time"` |
| `transport` | string | `"auto"` | Preferred transport for providers that support multiple transports: `"sse"`, `"websocket"`, `"websocket-cached"`, or `"auto"` |
| `httpIdleTimeoutMs` | number | `300000` | HTTP header/body idle timeout in milliseconds, also used by providers with explicit stream idle timeouts. Set to `0` to disable. |
| `websocketConnectTimeoutMs` | number | `15000` | WebSocket connect/open handshake timeout in milliseconds for providers that support WebSocket transports. Set to `0` to disable. |

### Terminal & Images

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `terminal.showImages` | boolean | `true` | Show images in terminal (if supported) |
| `terminal.imageWidthCells` | number | `60` | Preferred inline image width in terminal cells |
| `terminal.clearOnShrink` | boolean | `false` | Clear empty rows when content shrinks (can cause flicker) |
| `images.autoResize` | boolean | `true` | Resize images to 2000x2000 max |
| `images.blockImages` | boolean | `false` | Block all images from being sent to LLM |

### Shell

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `shellPath` | string | - | Custom shell path (e.g., for Cygwin on Windows) |
| `shellCommandPrefix` | string | - | Prefix for every bash command (e.g., `"shopt -s expand_aliases"`) |
| `npmCommand` | string[] | - | Command argv used for npm package lookup/install operations (e.g., `["mise", "exec", "node@20", "--", "npm"]`) |

```json
{
  "npmCommand": ["mise", "exec", "node@20", "--", "npm"]
}
```

`npmCommand` is used for all npm package-manager operations, including installs, uninstalls, and dependency installs inside git packages. User-scoped npm packages install under `~/.config/pi/agent/npm/`; project-scoped npm packages install under `.pi/npm/`. Use argv-style entries exactly as the process should be launched. When `npmCommand` is configured, git package dependency installs use plain `install` to avoid npm-specific flags in wrappers or alternate package managers.

### Sandbox

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `sandboxProfile` | string | - | Explicit profile for global or project settings: `read-only`, `workspace-write`, or `full-access` |

Sandbox profiles resolve by precedence: session override, project setting, then global setting. A missing explicit profile is unsandboxed; `read-only` and `workspace-write` require bubblewrap, while `full-access` bypasses it.

See [Skills](skills.md#locations) for access to registered user skill files from a sandbox.

### Server

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `server.hub` | string | - | SSH destination of the `pi server` hub; see [Hub](server.md#hub) |
| `server.hubCommand` | string[] | `ssh ... <hub> ~/.local/bin/pi server --link` | Command that opens the link to the hub |
| `server.allowRemoteExecution` | boolean | `true` | `false` refuses remote tool calls and `spawn_agent` children that other machines start through the hub; see [Refusing remote execution](server.md#refusing-remote-execution) |
| `server.workerExecutables` | object | `{}` | Global only. Maps exact saved session IDs to absolute [worker executable](server.md#worker-executables) paths. |

### Supervisor

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `supervisor.sessionId` | string | - | Session ID of the interactive Supervisor. Required for typed Supervisor requests. |
| `supervisor.host` | string | - | Host of the Supervisor session when it runs remotely; requests and replies use the relay. |
| `supervisor.tasksUrl` | string | - | llm-tasks server whose due tasks (reminders) the Supervisor session delivers; token from `~/.config/llm-tasks/token`. Read only in the Supervisor session. |
| `supervisorModel` | string | - | Global `provider/modelId` for the separate stateless instruction-veto evaluator. When unset, it uses `gpt-6.1-sol` on authenticated Codex providers. This does not select the interactive Supervisor session's model. |

```json
{
  "supervisor": {
    "sessionId": "your-supervisor-session-id",
    "host": "agent-server"
  }
}
```

Omit `host` for a local Supervisor. Without `sessionId`, typed requests fail with `no Supervisor session is configured; set supervisor.sessionId`. The Supervisor uses the model and effort selected in its session.

Use `/sandbox <read-only|workspace-write|full-access|inherit> <session|project|global>` for direct control, or `/sandbox` to open the selector. `inherit` is valid only for session scope and removes the session override, falling back to project/global settings. Session overrides are stored in the host control-session database, not session JSONL, for the exact persisted session and survive restart/resume; new sessions, forks, and imported/exported session files do not inherit them.

### Sessions

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `sessionDir` | string | - | Directory where session files are stored. Accepts absolute or relative paths, plus `~`. |

```json
{ "sessionDir": ".pi/sessions" }
```

When multiple sources specify a session directory, precedence is `--session-dir`, `PI_CODING_AGENT_SESSION_DIR`, then `sessionDir` in settings.json.

### Model Cycling

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `enabledModels` | string[] | - | Model patterns for Ctrl+P cycling (same format as `--models` CLI flag) |

```json
{
  "enabledModels": ["claude-*", "gpt-4o", "gemini-2*"]
}
```

### Markdown

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `markdown.codeBlockIndent` | string | `"  "` | Indentation for code blocks |

### Resources

These settings define where to load extensions, skills, prompts, and themes from.

Paths in `~/.config/pi/agent/settings.json` resolve relative to `~/.config/pi/agent`. Paths in `.pi/settings.json` resolve relative to `.pi`. Absolute paths and `~` are supported.

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `packages` | array | `[]` | npm/git packages to load resources from |
| `extensions` | string[] | `[]` | Local extension file paths or directories |
| `disabledExtensions` | string[] | `[]` | Extension names or paths to skip, e.g. `["pyrun"]` |
| `skills` | string[] | `[]` | Local skill file paths or directories |
| `prompts` | string[] | `[]` | Local prompt template paths or directories |
| `themes` | string[] | `[]` | Local theme file paths or directories |
| `enableSkillCommands` | boolean | `true` | Register skills as `/skill:name` commands |

Arrays support glob patterns and exclusions. Use `!pattern` to exclude. Use `+path` to force-include an exact path and `-path` to force-exclude an exact path.

`disabledExtensions` applies after extension discovery and first-party extension registration. First-party extensions can be disabled by their inventory name:

```json
{
  "disabledExtensions": ["pyrun"]
}
```

Local extensions can be disabled by configured path, resolved absolute path, or file basename.

#### packages

String form loads all resources from a package:

```json
{
  "packages": ["pi-skills", "@org/my-extension"]
}
```

Object form filters which resources to load:

```json
{
  "packages": [
    {
      "source": "pi-skills",
      "skills": ["brave-search", "transcribe"],
      "extensions": []
    }
  ]
}
```

See [packages.md](packages.md) for package management details.

## Example

```json
{
  "defaultProvider": "anthropic",
  "defaultModel": "claude-sonnet-4-20250514",
  "defaultThinkingLevel": "medium",
  "theme": "dark",
  "compaction": {
    "enabled": true,
    "reserveTokens": 16384,
    "keepRecentMessages": 20
  },
  "retry": {
    "enabled": true,
    "maxRetries": 30,
    "baseDelayMs": 30000,
    "maxBackoffMs": 300000
  },
  "enabledModels": ["claude-*", "gpt-4o"],
  "warnings": {
    "anthropicExtraUsage": true
  },
  "packages": ["pi-skills"]
}
```

## Project Overrides

Project settings (`.pi/settings.json`) override global settings. Nested objects are merged at every depth (for example `agents.explore` or `retry.provider`); arrays and other values are replaced:

```json
// ~/.config/pi/agent/settings.json (global)
{
  "theme": "dark",
  "compaction": { "enabled": true, "reserveTokens": 16384 }
}

// .pi/settings.json (project)
{
  "compaction": { "reserveTokens": 8192 }
}

// Result
{
  "theme": "dark",
  "compaction": { "enabled": true, "reserveTokens": 8192 }
}
```
