# RPC Mode

RPC mode enables headless operation of the coding agent via a JSON protocol over stdin/stdout. For persistent RPC workers managed by the host daemon, see [Pi Server](server.md). This is useful for embedding the agent in other applications, IDEs, or custom UIs.

**Note for Node.js/TypeScript users**: If you're building a Node.js application, consider using `AgentSession` directly from `@earendil-works/pi-coding-agent` instead of spawning a subprocess. See [`src/core/agent-session.ts`](../src/core/agent-session.ts) for the API. For a subprocess-based TypeScript client, see [`src/modes/rpc/rpc-client.ts`](../src/modes/rpc/rpc-client.ts).

## Starting RPC Mode

```bash
pi --mode rpc [options]
```

Common options:
- `--provider <name>`: Restrict `--model` lookup to one provider (anthropic, openai, google, etc.); requires `--model`
- `--model <pattern>`: Model pattern or ID (supports `provider/id` and optional `:<thinking>`)
- `--name <name>` / `-n <name>`: Set the session display name at startup
- `--no-session`: Disable session persistence
- `--session-dir <path>`: Custom session storage directory

### Stopping RPC mode

Closing stdin, SIGTERM, and SIGHUP start an orderly shutdown that runs `session_shutdown` handlers and disposes the session. Once a shutdown has started, a stdin EOF or a single signal does not interrupt it; a second signal exits at once. Closing stdin and sending SIGTERM together is safe. After stdin closes, open and later extension dialogs resolve as cancelled, because no reply can arrive.

### Restoring interrupted sessions

When RPC mode opens a persisted session whose JSONL ends during model thinking or with unfinished assistant tool calls, startup automatically continues that turn without requiring a new `prompt` command. RPC emits the normal agent, tool, and LLM-request events for the continued work.

A live durable Bash or Pyrun runner is reattached without executing its command again. If the recorded runner is dead or cannot be reattached, the unfinished command is executed again. Later restorations apply the same rule without a retry limit. The existing session JSONL remains the recovery authority; RPC does not persist recovery records, replay markers, execution attempts, or other recovery-specific state.

## Protocol Overview

- **Commands**: JSON objects sent to stdin, one per line
- **Responses**: JSON objects with `type: "response"` indicating command success/failure
- **Events**: Agent events streamed to stdout as JSON lines

All commands support an optional `id` field for request/response correlation. If provided, the corresponding response will include the same `id`.

### Framing

RPC mode uses strict JSONL semantics with LF (`\n`) as the only record delimiter.

This matters for clients:
- Split records on `\n` only
- Accept optional `\r\n` input by stripping a trailing `\r`
- Do not use generic line readers that treat Unicode separators as newlines

In particular, Node `readline` is not protocol-compliant for RPC mode because it also splits on `U+2028` and `U+2029`, which are valid inside JSON strings.

## Commands

### Prompting

#### prompt

Send a user prompt to the agent. The command response is emitted after the prompt is accepted, queued, or handled. Events continue streaming asynchronously after acceptance.

```json
{"id": "req-1", "type": "prompt", "message": "Hello, world!"}
```

With images:
```json
{"type": "prompt", "message": "What's in this image?", "images": [{"type": "image", "data": "base64-encoded-data", "mimeType": "image/png"}]}
```

**During streaming**: If the agent is already streaming, you must specify `streamingBehavior` to queue the message:

```json
{"type": "prompt", "message": "New instruction", "streamingBehavior": "steer"}
```

Any other `streamingBehavior` value returns an error (`Invalid streamingBehavior: <value>`).

- `"steer"`: Queue the message while the agent is running. It is delivered after the current assistant turn finishes executing its tool calls, before the next LLM call.
- `"followUp"`: Wait until the agent finishes. Message is delivered only when agent stops.

If the agent is streaming and no `streamingBehavior` is specified, the command returns an error.

**Unknown slash commands**: If the message starts with `/` but does not name a known built-in command, extension command, skill, or prompt template, `prompt` fails with `Unknown slash command: /name` before acceptance and does not send the message to the provider.

**Extension commands**: If the message is an extension command (e.g., `/mycommand`), it executes immediately even during streaming. Extension commands manage their own LLM interaction via `pi.sendMessage()`.

**Input expansion**: Skill commands (`/skill:name`) and prompt templates (`/template`) are expanded before sending/queueing.

Response:
```json
{"id": "req-1", "type": "response", "command": "prompt", "success": true}
```

`success: true` means the prompt was accepted, queued, or handled immediately. `success: false` means the prompt was rejected before acceptance. Failures after acceptance are reported through the normal event and message stream, not as a second `response` for the same request id.

The `images` field is optional. Each image uses `ImageContent` format: `{"type": "image", "data": "base64-encoded-data", "mimeType": "image/png"}`.

#### steer

Queue a steering message while the agent is running. It is delivered after the current assistant turn finishes executing its tool calls, before the next LLM call. Skill commands and prompt templates are expanded. Extension commands are not allowed (use `prompt` instead).

```json
{"type": "steer", "message": "Stop and do this instead"}
```

With images:
```json
{"type": "steer", "message": "Look at this instead", "images": [{"type": "image", "data": "base64-encoded-data", "mimeType": "image/png"}]}
```

The `images` field is optional. Each image uses `ImageContent` format (same as `prompt`).

Response:
```json
{"type": "response", "command": "steer", "success": true}
```

See [set_steering_mode](#set_steering_mode) for controlling how steering messages are processed.

#### follow_up

Queue a follow-up message to be processed after the agent finishes. Delivered only when agent has no more tool calls or steering messages. Skill commands and prompt templates are expanded. Extension commands are not allowed (use `prompt` instead).

```json
{"type": "follow_up", "message": "After you're done, also do this"}
```

With images:
```json
{"type": "follow_up", "message": "Also check this image", "images": [{"type": "image", "data": "base64-encoded-data", "mimeType": "image/png"}]}
```

The `images` field is optional. Each image uses `ImageContent` format (same as `prompt`).

Response:
```json
{"type": "response", "command": "follow_up", "success": true}
```

See [set_follow_up_mode](#set_follow_up_mode) for controlling how follow-up messages are processed.

#### clear_queue

Remove the pending steering and follow-up messages and return them, e.g. to restore them to the client's editor (the TUI's Alt+Up). A `queue_update` event follows.

```json
{"type": "clear_queue"}
```

Response:
```json
{"type": "response", "command": "clear_queue", "success": true, "data": {"steering": [], "followUp": ["then summarize"]}}
```

#### abort

Abort the current agent operation.

```json
{"type": "abort"}
```

Response:
```json
{"type": "response", "command": "abort", "success": true}
```

#### interrupt

Abort the current agent operation and immediately resubmit queued steering and follow-up messages as the replacement prompt. This is the headless/RPC equivalent of pressing Escape while the interactive UI is streaming. If a background turn starts after the abort becomes idle, the preserved input queues as steering instead of being lost.

```json
{"type": "interrupt"}
```

Response acknowledges that the interrupt operation started; the replacement model turn continues asynchronously through the normal event stream.

```json
{"type": "response", "command": "interrupt", "success": true}
```

#### new_session

Start a fresh session. Can be cancelled by a `session_before_switch` extension event handler.

```json
{"type": "new_session"}
```

With optional parent session tracking:
```json
{"type": "new_session", "parentSession": "/path/to/parent-session.jsonl"}
```

Response:
```json
{"type": "response", "command": "new_session", "success": true, "data": {"cancelled": false}}
```

If an extension cancelled:
```json
{"type": "response", "command": "new_session", "success": true, "data": {"cancelled": true}}
```

### State

#### get_state

Get current session state.

```json
{"type": "get_state"}
```

Response:
```json
{
  "type": "response",
  "command": "get_state",
  "success": true,
  "data": {
    "model": {...},
    "thinkingLevel": "medium",
    "isStreaming": false,
    "isCompacting": false,
    "steeringMode": "all",
    "followUpMode": "one-at-a-time",
    "sessionFile": "/path/to/session.jsonl",
    "sessionId": "abc123",
    "sessionName": "my-feature-work",
    "autoCompactionEnabled": true,
    "messageCount": 5,
    "pendingMessageCount": 0,
    "extensionStatuses": {"goal": "Goal: fix the footer", "bwrap": "bwrap: workspace"}
  }
}
```

The `model` field is a full [Model](#model) object, or absent when the session has no model. Then `modelError` says why, for example `"Could not restore model openai/gpt-4o: it is not in the model registry. Select a model."` for a resumed session whose model is not available (the worker starts anyway, where print and JSON modes exit). Until `set_model` (or `cycle_model`) selects a model, `prompt` fails with the same message. The `sessionName` field is the display name set via `set_session_name`, or omitted if not set. `extensionStatuses` holds the current footer statuses extensions set with `setStatus` (goal, mission, bwrap, ...), so a client that connects after they were set can show them; later changes arrive as `setStatus` requests. In a git repository the `pull-request` status is the branch's pull request as plain text, `<url> <state> ✓ <passed> ○ <running> ✗ <failed>` (state `open`, `closed` or `merged`); it is absent when the branch has none or `github` cannot read it.

#### get_messages

Get all completed messages in the conversation.

```json
{"type": "get_messages"}
```

Response:
```json
{
  "type": "response",
  "command": "get_messages",
  "success": true,
  "data": {"messages": [...], "toolCallStarts": {"toolu_01...": 1795800739079}}
}
```

Messages are `AgentMessage` objects (see [Message Types](#message-types)). `toolCallStarts` maps each tool call ID on the current branch to when the call started (Unix ms): the time its assistant message was saved. An assistant message's own `timestamp` is when it began streaming; with the tool result's `timestamp`, `toolCallStarts` gives a call's duration.

Send `{"type":"get_messages","includeStreaming":true}` to also read the current partial [AssistantMessage](#assistantmessage) with the history. When present, it is in `data.streamingMessage`, not in `data.messages`. The field is absent when no assistant message is streaming or when `includeStreaming` is not `true`.

### Model

#### set_model

Switch to a specific model.

```json
{"type": "set_model", "provider": "anthropic", "modelId": "claude-sonnet-4-20250514"}
```

Response contains the full [Model](#model) object:
```json
{
  "type": "response",
  "command": "set_model",
  "success": true,
  "data": {...}
}
```

#### cycle_model

Cycle to the next available model. Returns `null` data if only one model available.

```json
{"type": "cycle_model"}
```

Response:
```json
{
  "type": "response",
  "command": "cycle_model",
  "success": true,
  "data": {
    "model": {...},
    "thinkingLevel": "medium",
    "isScoped": false
  }
}
```

The `model` field is a full [Model](#model) object.

#### get_available_models

List all configured models.

```json
{"type": "get_available_models"}
```

Response contains an array of full [Model](#model) objects:
```json
{
  "type": "response",
  "command": "get_available_models",
  "success": true,
  "data": {
    "models": [...]
  }
}
```

### Thinking

#### set_thinking_level

Set the reasoning/thinking level for models that support it.

```json
{"type": "set_thinking_level", "level": "high"}
```

Levels: `"off"`, `"minimal"`, `"low"`, `"medium"`, `"high"`, `"xhigh"`, `"max"`, `"ultra"` when advertised by the selected model.

Note: `"max"` and `"ultra"` are model-dependent. For GPT-5.6 Sol, both use provider maximum reasoning effort; coding-agent's `"ultra"` also enables proactive delegation.

Response:
```json
{"type": "response", "command": "set_thinking_level", "success": true}
```

An unknown level returns an error and leaves the current level unchanged:
```json
{"type": "response", "command": "set_thinking_level", "success": false, "error": "Invalid thinking level: hgh"}
```

#### cycle_thinking_level

Cycle through available thinking levels. Returns `null` data if model doesn't support thinking.

```json
{"type": "cycle_thinking_level"}
```

Response:
```json
{
  "type": "response",
  "command": "cycle_thinking_level",
  "success": true,
  "data": {"level": "high"}
}
```

### Queue Modes

#### set_steering_mode

Control how steering messages (from `steer`) are delivered.

```json
{"type": "set_steering_mode", "mode": "one-at-a-time"}
```

Modes:
- `"all"`: Deliver all steering messages after the current assistant turn finishes executing its tool calls (default)
- `"one-at-a-time"`: Deliver one steering message per completed assistant turn

Response:
```json
{"type": "response", "command": "set_steering_mode", "success": true}
```

Any other mode returns an error and leaves the current mode unchanged:
```json
{"type": "response", "command": "set_steering_mode", "success": false, "error": "Invalid steering mode: bad"}
```

#### set_follow_up_mode

Control how follow-up messages (from `follow_up`) are delivered.

```json
{"type": "set_follow_up_mode", "mode": "one-at-a-time"}
```

Modes:
- `"all"`: Deliver all follow-up messages when agent finishes
- `"one-at-a-time"`: Deliver one follow-up message per agent completion (default)

Response:
```json
{"type": "response", "command": "set_follow_up_mode", "success": true}
```

Any other mode returns an error and leaves the current mode unchanged:
```json
{"type": "response", "command": "set_follow_up_mode", "success": false, "error": "Invalid follow-up mode: bad"}
```

### Compaction

#### compact

Manually compact conversation context to reduce token usage.

```json
{"type": "compact"}
```

With custom instructions:
```json
{"type": "compact", "customInstructions": "Focus on code changes"}
```

Response:
```json
{
  "type": "response",
  "command": "compact",
  "success": true,
  "data": {
    "summary": "Summary of conversation...",
    "firstKeptEntryId": "abc123",
    "tokensBefore": 150000,
    "estimatedTokensAfter": 32000,
    "details": {}
  }
}
```

`estimatedTokensAfter` is a heuristic estimate over the rebuilt message context immediately after compaction, not a provider-exact token count.

#### set_auto_compaction

Enable or disable automatic compaction when context is nearly full.

```json
{"type": "set_auto_compaction", "enabled": true}
```

Response:
```json
{"type": "response", "command": "set_auto_compaction", "success": true}
```

A non-boolean `enabled` returns an error (`enabled must be a boolean`).

### Retry

#### set_auto_retry

Enable or disable automatic retry on transient errors (overloaded, rate limit, 5xx).

```json
{"type": "set_auto_retry", "enabled": true}
```

Response:
```json
{"type": "response", "command": "set_auto_retry", "success": true}
```

A non-boolean `enabled` returns an error (`enabled must be a boolean`).

#### abort_retry

Abort an in-progress retry (cancel the delay and stop retrying).

```json
{"type": "abort_retry"}
```

Response:
```json
{"type": "response", "command": "abort_retry", "success": true}
```

### Bash

#### bash

Execute a shell command and add output to conversation context.

```json
{"type": "bash", "command": "ls -la"}
```

A missing or non-string `command` is rejected with `command must be a string`; nothing runs.

The command goes through the extension `user_bash` event like `!` commands in interactive mode: a handler can supply custom `operations` or a complete `result`. If a handler throws or returns an invalid result, the request fails with that error and the command does not run.

Response:
```json
{
  "type": "response",
  "command": "bash",
  "success": true,
  "data": {
    "output": "total 48\ndrwxr-xr-x ...",
    "exitCode": 0,
    "cancelled": false,
    "truncated": false
  }
}
```

If output was truncated, includes `fullOutputPath`:
```json
{
  "type": "response",
  "command": "bash",
  "success": true,
  "data": {
    "output": "truncated output...",
    "exitCode": 0,
    "cancelled": false,
    "truncated": true,
    "fullOutputPath": "/tmp/pi-bash-abc123.log"
  }
}
```

**How bash results reach the LLM:**

The `bash` command executes immediately and returns a `BashResult`. Internally, a `BashExecutionMessage` is created and stored in the agent's message state. Idle commands emit `bash_messages_committed` immediately after storage; commands run while the session is streaming are deferred and emit the same event when they enter session state.

When the next `prompt` command is sent, all messages (including `BashExecutionMessage`) are transformed before being sent to the LLM. The `BashExecutionMessage` is converted to a `UserMessage` with this format:

````
Ran `ls -la`
```
total 48
drwxr-xr-x ...
```
````

This means:
1. Bash output is included in the LLM context on the **next prompt**, not immediately
2. Multiple bash commands can be executed before a prompt; all outputs will be included
3. Bash messages emit `bash_messages_committed` after they enter session state

#### abort_bash

Abort a running bash command.

```json
{"type": "abort_bash"}
```

Response:
```json
{"type": "response", "command": "abort_bash", "success": true}
```

#### detach_running_tool

Move the running tool call to a background job. The response reports whether a tool call was detached; it returns `false` when no detachable tool is running.

```json
{"type": "detach_running_tool"}
```

Response:
```json
{"type": "response", "command": "detach_running_tool", "success": true, "data": {"detached": true}}
```

### Session

#### get_session_stats

Get token usage, cost statistics, and current context window usage.

```json
{"type": "get_session_stats"}
```

Response:
```json
{
  "type": "response",
  "command": "get_session_stats",
  "success": true,
  "data": {
    "sessionFile": "/path/to/session.jsonl",
    "sessionId": "abc123",
    "userMessages": 5,
    "assistantMessages": 5,
    "toolCalls": 12,
    "toolResults": 12,
    "totalMessages": 22,
    "tokens": {
      "input": 50000,
      "output": 10000,
      "cacheRead": 40000,
      "cacheWrite": 5000,
      "total": 105000
    },
    "cost": 0.45,
    "contextUsage": {
      "tokens": 60000,
      "contextWindow": 200000,
      "percent": 30
    }
  }
}
```

`tokens` contains assistant usage totals for the current session state. `contextUsage` contains the actual current context-window estimate used for compaction and footer display.

`contextUsage` is omitted when no model or context window is available. `contextUsage.tokens` and `contextUsage.percent` are `null` immediately after compaction until a fresh post-compaction assistant response provides valid usage data.

#### export_html

Export session to an HTML file.

```json
{"type": "export_html"}
```

With custom path:
```json
{"type": "export_html", "outputPath": "/tmp/session.html"}
```

Response:
```json
{
  "type": "response",
  "command": "export_html",
  "success": true,
  "data": {"path": "/tmp/session.html"}
}
```

#### switch_session

Load a different session file. Can be cancelled by a `session_before_switch` extension event handler.

```json
{"type": "switch_session", "sessionPath": "/path/to/session.jsonl"}
```

The session file (or its archived `.zst` form) must exist; otherwise the command fails with `Session not found: <path>` and the current session stays active.

After the switch, the loaded session continues on its own when its last run was interrupted or an extension called `requestResumeContinuation()`, as on startup.

Response:
```json
{"type": "response", "command": "switch_session", "success": true, "data": {"cancelled": false}}
```

If an extension cancelled the switch:
```json
{"type": "response", "command": "switch_session", "success": true, "data": {"cancelled": true}}
```

#### fork

Create a new fork from a previous user message on the active branch. Can be cancelled by a `session_before_fork` extension event handler. Returns the text of the message being forked from.

```json
{"type": "fork", "entryId": "abc123"}
```

Response:
```json
{
  "type": "response",
  "command": "fork",
  "success": true,
  "data": {"text": "The original prompt text...", "cancelled": false}
}
```

If an extension cancelled the fork:
```json
{
  "type": "response",
  "command": "fork",
  "success": true,
  "data": {"text": "The original prompt text...", "cancelled": true}
}
```

#### clone

Duplicate the current active branch into a new session at the current position. Can be cancelled by a `session_before_fork` extension event handler.

```json
{"type": "clone"}
```

Response:
```json
{
  "type": "response",
  "command": "clone",
  "success": true,
  "data": {"cancelled": false}
}
```

If an extension cancelled the clone:
```json
{
  "type": "response",
  "command": "clone",
  "success": true,
  "data": {"cancelled": true}
}
```

#### list_sessions

List sessions for a resume picker, as the TUI's `/resume`: this project's sessions (`scope: "cwd"`, the default) or all projects' (`scope: "all"`), newest first. Archived sessions are not included. Load one with `switch_session`.

```json
{"type": "list_sessions", "scope": "all"}
```

Response:
```json
{
  "type": "response",
  "command": "list_sessions",
  "success": true,
  "data": {
    "sessions": [
      {"path": "/path/to/session.jsonl", "id": "abc123", "cwd": "/home/user/project", "name": "my-feature-work", "modified": "2026-11-26T10:00:00.000Z", "messageCount": 12, "firstMessage": "Fix the tests"}
    ]
  }
}
```

`name` is omitted for unnamed sessions. `cwd` is empty for old sessions.

#### get_fork_messages

Get user messages available for forking.

```json
{"type": "get_fork_messages"}
```

Response:
```json
{
  "type": "response",
  "command": "get_fork_messages",
  "success": true,
  "data": {
    "messages": [
      {"entryId": "abc123", "text": "First prompt..."},
      {"entryId": "def456", "text": "Second prompt..."}
    ]
  }
}
```

#### get_entries

Get all session entries in append order (excluding the session header). The session is an append-only tree of entries with stable ids, so an entry id works as a durable cursor: pass the last entry id you have seen as `since` to get only entries strictly after it, even across client restarts. Unlike `get_messages`, this includes pre-compaction history and abandoned branches.

```json
{"type": "get_entries"}
```

With a cursor:
```json
{"type": "get_entries", "since": "abc123"}
```

Only the custom entries of one type (for example the Supervisor status lines the TUI shows as `[Supervisor]`), after the optional cursor:
```json
{"type": "get_entries", "customType": "supervisor-status"}
```

Response:
```json
{
  "type": "response",
  "command": "get_entries",
  "success": true,
  "data": {
    "entries": [
      {"type": "message", "id": "def456", "parentId": "abc123", "timestamp": "...", "message": {"role": "user", "...": "..."}}
    ],
    "leafId": "def456"
  }
}
```

`leafId` is the id of the current leaf entry (`null` for an empty session), so a client can tell in one round trip whether the active branch moved. If `since` does not match any entry id, the response is `success: false`.

#### get_tree

Get the session as a tree of entries. Each node is `{entry, children, label?, labelTimestamp?}`. A well-formed session has a single root; orphaned entries (broken parent chain) also appear as roots.

```json
{"type": "get_tree"}
```

Response:
```json
{
  "type": "response",
  "command": "get_tree",
  "success": true,
  "data": {
    "tree": [
      {
        "entry": {"type": "message", "id": "abc123", "parentId": null, "...": "..."},
        "children": [
          {"entry": {"type": "message", "id": "def456", "parentId": "abc123", "...": "..."}, "children": []}
        ]
      }
    ],
    "leafId": "def456",
    "branchSummarySkipPrompt": false
  }
}
```

`branchSummarySkipPrompt` is the `branchSummary.skipPrompt` setting: when `true`, the TUI navigates without asking whether to summarize the abandoned branch.

#### navigate_tree

Move the session leaf to an entry in the tree, as the TUI's `/tree` does. The abandoned branch stays in the session file. If the agent is streaming, the response is aborted first; queued messages are discarded, so send `clear_queue` before this command to keep them.

```json
{"type": "navigate_tree", "entryId": "abc123", "summarize": true, "customInstructions": "Focus on decisions"}
```

`summarize` (default `false`) adds a summary of the abandoned branch at the new position; `customInstructions` steers that summary. Send `abort_branch_summary` to stop a running summary.

Response:
```json
{
  "type": "response",
  "command": "navigate_tree",
  "success": true,
  "data": {"cancelled": false, "aborted": false, "editorText": "Original prompt text"}
}
```

When the target is a user message, the new leaf is its parent and `editorText` is that message's text, for the client to put back in its editor. `aborted` is `true` when `abort_branch_summary` stopped the summary; the leaf did not move. `cancelled` is `true` when an extension cancelled the navigation.

#### abort_branch_summary

Stop the branch summary of a running `navigate_tree`.

```json
{"type": "abort_branch_summary"}
```

#### get_last_assistant_text

Get the text content of the last assistant reply. Assistant messages without text are skipped when they were aborted, failed, or only called tools (such as `end_turn`).

```json
{"type": "get_last_assistant_text"}
```

Response:
```json
{
  "type": "response",
  "command": "get_last_assistant_text",
  "success": true,
  "data": {"text": "The assistant's response..."}
}
```

Returns `{"text": null}` if no assistant messages exist.

#### set_session_name

Set a display name for the current session. The name appears in session listings and helps identify sessions.

```json
{"type": "set_session_name", "name": "my-feature-work"}
```

Response:
```json
{
  "type": "response",
  "command": "set_session_name",
  "success": true
}
```

The current session name is available via `get_state` in the `sessionName` field. To set the initial name when starting RPC mode, pass `--name <name>` or `-n <name>` to the `pi --mode rpc` process.

### Commands

#### get_commands

Get available commands (extension commands, prompt templates, and skills). These can be invoked via the `prompt` command by prefixing with `/`.

```json
{"type": "get_commands"}
```

Response:
```json
{
  "type": "response",
  "command": "get_commands",
  "success": true,
  "data": {
    "commands": [
      {"name": "session-name", "description": "Set or clear session name", "source": "extension", "path": "/home/user/.pi/agent/extensions/session.ts"},
      {"name": "fix-tests", "description": "Fix failing tests", "source": "prompt", "location": "project", "path": "/home/user/myproject/.pi/agent/prompts/fix-tests.md"},
      {"name": "skill:brave-search", "description": "Web search via Brave API", "source": "skill", "location": "user", "path": "/home/user/.pi/agent/skills/brave-search/SKILL.md"}
    ]
  }
}
```

Each command has:
- `name`: Command name (invoke with `/name`)
- `description`: Human-readable description (optional for extension commands)
- `source`: What kind of command:
  - `"extension"`: Registered via `pi.registerCommand()` in an extension
  - `"prompt"`: Loaded from a prompt template `.md` file
  - `"skill"`: Loaded from a skill directory (name is prefixed with `skill:`)
- `location`: Where it was loaded from (optional, not present for extensions):
  - `"user"`: User-level (`~/.config/pi/agent/`)
  - `"project"`: Project-level (`./.pi/agent/`)
  - `"path"`: Explicit path via CLI or settings
- `path`: Absolute file path to the command source (optional)

**Note**: Built-in TUI commands (`/settings`, `/hotkeys`, etc.) are not included. They are handled only in interactive mode and would not execute if sent via `prompt`.

#### TUI information commands

`get_scoped_models` returns the current cycle scope; `set_scoped_models` accepts `{ models: string[] }` of provider/model patterns and updates that scope. `get_keybindings` returns effective keybindings and extension shortcuts. `get_tools` returns active tools as `{ name, description }` objects. `get_extensions` returns loaded extension paths and load errors. `get_changelog` returns the same rendered changelog Markdown as `/changelog`. `share_session` creates a secret gist and returns its viewer `{ url }`. `clear_session_name` clears the current session name. `continue` resumes the current transcript. If the session is streaming, it aborts the turn and resubmits queued input, matching `/continue`; it fails while compacting. Like `prompt`, it responds once the resumed run starts (or immediately when nothing runs), not when the turn ends; a failure before the run starts is an error response. `reload` reloads resources and fails while streaming or compacting. `import_session` imports the JSONL file at `path`. `set_cwd` relocates the session to `cwd`. `get_project_trust` reads the nearest saved trust decision; `set_project_trust` saves a boolean decision for the current project cwd.

```json
{"type":"get_tools"}
{"type":"get_extensions"}
{"type":"get_changelog"}
```

Each response uses its command name and returns `data.tools`, `data.extensions` plus `data.errors`, or `data.changelog` respectively. `import_session` returns `{ cancelled }`, `set_cwd` returns `{ cwd }`, and project-trust responses return `{ cwd, decision, path }`. The remaining commands return a success response without data.

## Events

Events are streamed to stdout as JSON lines during agent operation. Events do NOT include an `id` field (only responses do).

### Event Types

| Event | Description |
|-------|-------------|
| `agent_start` | Agent begins processing |
| `agent_end` | An agent run ends (includes generated messages); session work may continue |
| `agent_settled` | An accepted model dispatch settles after continuations and cleanup |
| `turn_start` | New turn begins |
| `turn_end` | Turn completes (includes assistant message and tool results) |
| `message_start` | Message begins |
| `message_update` | Streaming update (text/thinking/toolcall deltas) |
| `message_end` | Message completes |
| `tool_execution_start` | Tool begins execution; includes `startedAt` |
| `tool_execution_update` | Tool execution progress (streaming output) |
| `tool_execution_end` | Tool completes; includes `startedAt` and `finishedAt` |
| `queue_update` | Pending steering/follow-up queue changed |
| `bash_messages_committed` | Idle or deferred bash messages appended to session state |
| `compaction_start` | Compaction begins |
| `compaction_end` | Compaction completes |
| `auto_retry_start` | Auto-retry begins (after transient error) |
| `auto_retry_end` | Auto-retry completes (success or final failure) |
| `extension_error` | Extension threw an error |
| `working_status` | Working message changed; `message` is omitted when cleared |

### working_status

Emitted when an extension sets or clears the working message used by the TUI status display. This includes Supervisor wait and working messages.

```json
{"type":"working_status","message":"Waiting for Supervisor"}
```

A clear event is `{"type":"working_status"}`.

### agent_start

Emitted when the agent begins processing a prompt.

```json
{"type": "agent_start"}
```

### agent_end

Emitted when an agent run ends. Contains all messages generated during that run. Retry, compaction, or queued continuation may follow, so this is not the final dispatch-completion signal. The `agent_end` extension hook remains unchanged.

```json
{
  "type": "agent_end",
  "messages": [...]
}
```

### agent_settled

```json
{"type": "agent_settled", "aborted": false}
```

Emitted when an accepted model dispatch has finished its retries, compaction, queued continuations, and cleanup. `aborted` reports whether the dispatch was aborted; it does not report whether the dispatch succeeded. Command-only prompts need not emit this event. Later independent activity can still start after settlement.

T3 Code's Pi provider requires Pi version 0.80.5 or later and uses this event together with the existing `get_entries` command. Version 1.0.0 satisfies the minimum version check.

### turn_start / turn_end

A turn consists of one assistant response plus any resulting tool calls and results.

```json
{"type": "turn_start"}
```

```json
{
  "type": "turn_end",
  "message": {...},
  "toolResults": [...]
}
```

### message_start / message_end

Emitted when a message begins and completes. The `message` field contains an `AgentMessage`.

```json
{"type": "message_start", "message": {...}}
{"type": "message_end", "message": {...}}
```

### message_update (Streaming)

Emitted during streaming of assistant messages. Contains both the partial message and a streaming delta event.

```json
{
  "type": "message_update",
  "message": {...},
  "assistantMessageEvent": {
    "type": "text_delta",
    "contentIndex": 0,
    "delta": "Hello ",
    "partial": {...}
  }
}
```

The `assistantMessageEvent` field contains one of these delta types:

| Type | Description |
|------|-------------|
| `start` | Message generation started |
| `text_start` | Text content block started |
| `text_delta` | Text content chunk |
| `text_end` | Text content block ended |
| `thinking_start` | Thinking block started |
| `thinking_delta` | Thinking content chunk |
| `thinking_end` | Thinking block ended |
| `toolcall_start` | Tool call started |
| `toolcall_delta` | Tool call arguments chunk |
| `toolcall_end` | Tool call ended (includes full `toolCall` object) |
| `done` | Message complete (reason: `"stop"`, `"length"`, `"toolUse"`) |
| `error` | Error occurred (reason: `"aborted"`, `"error"`) |

Example streaming a text response:
```json
{"type":"message_update","message":{...},"assistantMessageEvent":{"type":"text_start","contentIndex":0,"partial":{...}}}
{"type":"message_update","message":{...},"assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":"Hello","partial":{...}}}
{"type":"message_update","message":{...},"assistantMessageEvent":{"type":"text_delta","contentIndex":0,"delta":" world","partial":{...}}}
{"type":"message_update","message":{...},"assistantMessageEvent":{"type":"text_end","contentIndex":0,"content":"Hello world","partial":{...}}}
```

### tool_execution_start / tool_execution_update / tool_execution_end

Emitted when a tool begins, streams progress, and completes execution.

```json
{
  "type": "tool_execution_start",
  "toolCallId": "call_abc123",
  "toolName": "bash",
  "args": {"command": "ls -la"},
  "startedAt": 1710000000000
}
```

During execution, `tool_execution_update` events stream partial results (e.g., bash output as it arrives):

```json
{
  "type": "tool_execution_update",
  "toolCallId": "call_abc123",
  "toolName": "bash",
  "args": {"command": "ls -la"},
  "partialResult": {
    "content": [{"type": "text", "text": "partial output so far..."}],
    "details": {"truncation": null, "fullOutputPath": null}
  }
}
```

When complete:

```json
{
  "type": "tool_execution_end",
  "toolCallId": "call_abc123",
  "toolName": "bash",
  "result": {
    "content": [{"type": "text", "text": "total 48\n..."}],
    "details": {...}
  },
  "isError": false,
  "startedAt": 1710000000000,
  "finishedAt": 1710000000125
}
```

`startedAt` and `finishedAt` are Unix epoch timestamps in milliseconds. The matching start and end events share `startedAt`; subtract `startedAt` from `finishedAt` to calculate elapsed tool time.

Use `toolCallId` to correlate events. The `partialResult` in `tool_execution_update` contains the accumulated output so far (not just the delta), allowing clients to simply replace their display on each update.

### queue_update

Emitted whenever the pending steering or follow-up queue changes.

```json
{
  "type": "queue_update",
  "steering": ["Focus on error handling"],
  "followUp": ["After that, summarize the result"]
}
```

### bash_messages_committed

Emitted after idle or deferred bash execution messages are appended to agent state and session storage.

```json
{
  "type": "bash_messages_committed",
  "messages": [{
    "role": "bashExecution",
    "command": "ls -la",
    "output": "total 48\\n...",
    "exitCode": 0,
    "cancelled": false,
    "truncated": false,
    "timestamp": 1710000000000
  }]
}
```

### compaction_start / compaction_end

Emitted when compaction runs, whether manual or automatic.

```json
{"type": "compaction_start", "reason": "threshold"}
```

The `reason` field is `"manual"`, `"threshold"`, or `"overflow"`.

```json
{
  "type": "compaction_end",
  "reason": "threshold",
  "result": {
    "summary": "Summary of conversation...",
    "firstKeptEntryId": "abc123",
    "tokensBefore": 150000,
    "estimatedTokensAfter": 32000,
    "details": {}
  },
  "aborted": false,
  "willRetry": false
}
```

If `reason` was `"overflow"` and compaction succeeds, `willRetry` is `true` and the agent will automatically retry the prompt.

If compaction was aborted, `result` is `null` and `aborted` is `true`.

If compaction failed (e.g., API quota exceeded), `result` is `null`, `aborted` is `false`, and `errorMessage` contains the error description.

### auto_retry_start / auto_retry_end

Emitted when automatic retry is triggered after a transient error (overloaded, rate limit, 5xx). `attempt` counts retries after the initial request; `maxAttempts` is the configured retry budget (default 30). `delayMs` reports the actual sampled wait after exponential backoff, ±20% jitter, and the final delay-cap clamp, not the nominal base. See [retry settings](settings.md#retry). `abort_retry` still cancels the wait and stops retrying.

```json
{
  "type": "auto_retry_start",
  "attempt": 1,
  "maxAttempts": 30,
  "delayMs": 32400,
  "errorMessage": "529 {\"type\":\"error\",\"error\":{\"type\":\"overloaded_error\",\"message\":\"Overloaded\"}}"
}
```

```json
{
  "type": "auto_retry_end",
  "success": true,
  "attempt": 2
}
```

On final failure (max retries exceeded):
```json
{
  "type": "auto_retry_end",
  "success": false,
  "attempt": 30,
  "finalError": "529 overloaded_error: Overloaded"
}
```

### extension_error

Emitted when an extension throws an error.

```json
{
  "type": "extension_error",
  "extensionPath": "/path/to/extension.ts",
  "event": "tool_call",
  "error": "Error message..."
}
```

## Agents

Sessions started with a Supervisor (the default; not `--no-supervisor`) expose the multi-agent store. Without it these commands fail with `success: false`.

### get_agents

```json
{"type": "get_agents"}
```

Response `data.agents` is an array of agent snapshots: `id`, `parentId`, `displayName`, `agentType`, `lifecycle` (`running`, `waiting_for_input`, `steering_pending`, `cancelling`, `completed`, `failed`, `aborted`), `revision`, `createdAt`, `updatedAt`, `cwd`, optional `model`, `currentActivity`, `lastActivity`, `result`, `error`, `transcript`. See `AgentNode` in `src/core/multi-agent-types.ts`.

### get_agent_messages

```json
{"type": "get_agent_messages", "agentId": "agent_1"}
```

Response `data.messages` holds the agent's transcript messages, in the same shape as `get_messages`; empty until the agent's transcript file exists. Clients refresh it on `agent_updated` for that agent.

### steer_agent

```json
{"type": "steer_agent", "agentId": "agent_1", "message": "Also check the tests"}
```

Delivers the message to an active agent before its next model call, as text the user typed into that agent: the agent's transcript records a user message with `inputSource: "interactive"` and the message text only, as when the user types into a selected agent in the TUI. Fails for an unknown or finished agent.

### agent_updated (event)

```json
{"type": "agent_updated", "agent": {"id": "agent_1", "displayName": "helper", "lifecycle": "running", "...": "..."}}
```

Emitted on every change to an agent in the store (spawn, activity, lifecycle, result).

## Extension UI Protocol

Extensions can request user interaction via `ctx.ui.select()`, `ctx.ui.confirm()`, etc. In RPC mode, these are translated into a request/response sub-protocol on top of the base command/event flow.

There are two categories of extension UI methods:

- **Dialog methods** (`select`, `confirm`, `input`, `editor`, `questions`): emit an `extension_ui_request` on stdout and block until the client sends back an `extension_ui_response` on stdin with the matching `id`.
- **Fire-and-forget methods** (`notify`, `setStatus`, `setWidget`, `setTitle`, `set_editor_text`): emit an `extension_ui_request` on stdout but do not expect a response. The client can display the information or ignore it.

If a dialog method includes a `timeout` field, the agent-side will auto-resolve with a default value when the timeout expires. The client does not need to track timeouts.

When pi withdraws a pending `select`, `confirm`, `input` or `questions` dialog (its timeout expired, the turn was aborted, or another answer won, such as a Supervisor answer to `questions`), it emits `extension_ui_dismiss` with the dialog's `id`. The client closes that dialog; a response sent afterwards is ignored.

```json
{"type": "extension_ui_dismiss", "id": "uuid-1"}
```

When the Supervisor escalates the questions of a pending `questions` dialog to the user, pi emits `extension_ui_update` with the dialog's `id` and its new `review`. The dialog stays open and is answered as before.

```json
{"type": "extension_ui_update", "id": "uuid-1", "review": "escalated"}
```

The `/approvals` and `/sandbox` commands (sent as `prompt`) open their selectors as two `select` dialogs: the save scope (`global`, `project`, and for `/sandbox` also `session`), then the preset or profile, with the current one suffixed ` (current)`. The result arrives as a `notify`.

Some `ExtensionUIContext` methods are not supported or degraded in RPC mode because they require direct TUI access:
- `requestRender()` is a no-op; RPC clients do not own a TUI render loop
- `custom()` returns `undefined`
- `setWorkingMessage()`, `setWorkingIndicator()`, `setFooter()`, `setHeader()`, `setEditorComponent()`, `setToolsExpanded()` are no-ops
- `getEditorText()` returns `""`
- `getToolsExpanded()` returns `false`
- `pasteToEditor()` delegates to `setEditorText()` (no paste/collapse handling)
- `getAllThemes()` returns `[]`
- `getTheme()` returns `undefined`
- `setTheme()` returns `{ success: false, error: "..." }`

Note: `ctx.mode` is `"rpc"` and `ctx.hasUI` is `true` in RPC mode because the dialog and fire-and-forget methods are functional via the extension UI sub-protocol. Use `ctx.mode === "tui"` to guard TUI-specific features like `custom()` that require a real terminal.

### Extension UI Requests (stdout)

All requests have `type: "extension_ui_request"`, a unique `id`, and a `method` field.

#### select

Prompt the user to choose from a list. Dialog methods with a `timeout` field include the timeout in milliseconds; the agent auto-resolves with `undefined` if the client doesn't respond in time.

```json
{
  "type": "extension_ui_request",
  "id": "uuid-1",
  "method": "select",
  "title": "Allow dangerous command?",
  "options": ["Allow", "Block"],
  "timeout": 10000
}
```

Expected response: `extension_ui_response` with `value` (the selected option string) or `cancelled: true`.

#### confirm

Prompt the user for yes/no confirmation.

```json
{
  "type": "extension_ui_request",
  "id": "uuid-2",
  "method": "confirm",
  "title": "Clear session?",
  "message": "All messages will be lost.",
  "timeout": 5000
}
```

Expected response: `extension_ui_response` with `confirmed: true/false` or `cancelled: true`.

#### input

Prompt the user for free-form text.

```json
{
  "type": "extension_ui_request",
  "id": "uuid-3",
  "method": "input",
  "title": "Enter a value",
  "placeholder": "type something..."
}
```

Expected response: `extension_ui_response` with `value` (the entered text) or `cancelled: true`.

`secret: true` is present only for secret entry (for example `ask_secret`). The client must mask the entry, and must not log, store, or keep the value after it sends the response.

#### editor

Open a multi-line text editor with optional prefilled content.

```json
{
  "type": "extension_ui_request",
  "id": "uuid-4",
  "method": "editor",
  "title": "Edit some text",
  "prefill": "Line 1\nLine 2\nLine 3"
}
```

Expected response: `extension_ui_response` with `value` (the edited text) or `cancelled: true`.

#### questions

The `ask_questions` tool asks the user 1-4 questions. A question with `options` is multiple choice (2-4 options, plus a free-text "Other" answer the client offers itself); without `options` it is free text. `multiSelect: true` allows several options.

```json
{
  "type": "extension_ui_request",
  "id": "uuid-10",
  "method": "questions",
  "questions": [
    {
      "question": "Which test runner should this project use?",
      "header": "Runner",
      "options": [{"label": "vitest", "description": "Fast"}, {"label": "jest"}]
    },
    {"question": "What should the binary be called?"}
  ]
}
```

The request also carries `blocking` and `toolCallId` (the `ask_questions` call), and `review: "supervisor"` when the questions were also posted to the configured Supervisor for review. If the Supervisor escalates them to the user, pi sends `extension_ui_update` with `review: "escalated"` for this `id`. A `pi server` question list shows the dialog with its current review; clients hide review `supervisor`.

Expected response: `extension_ui_response` with `answers` or `cancelled: true`. When a Supervisor is configured it receives the same questions; if it answers first, pi sends `extension_ui_dismiss` for this `id`.

#### notify

Display a notification. Fire-and-forget, no response expected.

```json
{
  "type": "extension_ui_request",
  "id": "uuid-5",
  "method": "notify",
  "message": "Command blocked by user",
  "notifyType": "warning"
}
```

The `notifyType` field is `"info"`, `"warning"`, or `"error"`. Defaults to `"info"` if omitted.

#### setStatus

Set or clear a status entry in the footer/status bar. Fire-and-forget.

```json
{
  "type": "extension_ui_request",
  "id": "uuid-6",
  "method": "setStatus",
  "statusKey": "my-ext",
  "statusText": "Turn 3 running..."
}
```

Send `statusText: undefined` (or omit it) to clear the status entry for that key.

#### setWidget

Set or clear a widget (block of text lines) displayed above or below the editor. Fire-and-forget.

```json
{
  "type": "extension_ui_request",
  "id": "uuid-7",
  "method": "setWidget",
  "widgetKey": "my-ext",
  "widgetLines": ["--- My Widget ---", "Line 1", "Line 2"],
  "widgetPlacement": "aboveEditor"
}
```

Send `widgetLines: undefined` (or omit it) to clear the widget. The `widgetPlacement` field is `"aboveEditor"` (default) or `"belowEditor"`. Only string arrays are supported in RPC mode; component factories are ignored.

#### setTitle

Set the terminal window/tab title. Fire-and-forget.

```json
{
  "type": "extension_ui_request",
  "id": "uuid-8",
  "method": "setTitle",
  "title": "pi - my project"
}
```

#### set_editor_text

Set the text in the input editor. Fire-and-forget.

```json
{
  "type": "extension_ui_request",
  "id": "uuid-9",
  "method": "set_editor_text",
  "text": "prefilled text for the user"
}
```

### Extension UI Responses (stdin)

Responses are sent for dialog methods only (`select`, `confirm`, `input`, `editor`, `questions`). The `id` must match the request. These messages have no RPC acknowledgement.

The typed Node client provides `await agent.respondToExtensionUiRequest(response)`. It sends the typed `extension_ui_response` verbatim and returns `Promise<void>`; completion does not acknowledge that the dialog was handled.

#### Value response (select, input, editor)

```json
{"type": "extension_ui_response", "id": "uuid-1", "value": "Allow"}
```

#### Confirmation response (confirm)

```json
{"type": "extension_ui_response", "id": "uuid-2", "confirmed": true}
```

#### Answers response (questions)

Keys are the exact question texts. The answer is the chosen option label or the free text; multi-select answers join the chosen labels with `", "`.

```json
{"type": "extension_ui_response", "id": "uuid-10", "answers": {"Which test runner should this project use?": "vitest", "What should the binary be called?": "pi-desktop"}}
```

#### Cancellation response (any dialog)

Dismiss any dialog method. The extension receives `undefined` (for select/input/editor), `false` (for confirm), or a cancelled result (for questions).

```json
{"type": "extension_ui_response", "id": "uuid-3", "cancelled": true}
```

## Error Handling

Failed commands return a response with `success: false`:

```json
{
  "type": "response",
  "command": "set_model",
  "success": false,
  "error": "Model not found: invalid/model"
}
```

Parse errors:

```json
{
  "type": "response",
  "command": "parse",
  "success": false,
  "error": "Failed to parse command: Unexpected token..."
}
```

## Types

Source files:
- [`packages/ai/src/types.ts`](../../ai/src/types.ts) - `Model`, `UserMessage`, `AssistantMessage`, `ToolResultMessage`
- [`packages/agent-core/src/types.ts`](../../agent-core/src/types.ts) - `AgentMessage`, `AgentEvent`
- [`src/core/messages.ts`](../src/core/messages.ts) - `BashExecutionMessage`
- [`src/modes/rpc/rpc-types.ts`](../src/modes/rpc/rpc-types.ts) - RPC command/response types, extension UI request/response types

### Model

```json
{
  "id": "claude-sonnet-4-20250514",
  "name": "Claude Sonnet 4",
  "api": "anthropic-messages",
  "provider": "anthropic",
  "baseUrl": "https://api.anthropic.com",
  "reasoning": true,
  "input": ["text", "image"],
  "contextWindow": 200000,
  "maxTokens": 16384,
  "cost": {
    "input": 3.0,
    "output": 15.0,
    "cacheRead": 0.3,
    "cacheWrite": 3.75
  }
}
```

### UserMessage

```json
{
  "role": "user",
  "content": "Hello!",
  "timestamp": 1733234567890,
  "attachments": []
}
```

The `content` field can be a string or an array of `TextContent`/`ImageContent` blocks.

### AssistantMessage

```json
{
  "role": "assistant",
  "content": [
    {"type": "text", "text": "Hello! How can I help?"},
    {"type": "thinking", "thinking": "User is greeting me..."},
    {"type": "toolCall", "id": "call_123", "name": "bash", "arguments": {"command": "ls"}}
  ],
  "api": "anthropic-messages",
  "provider": "anthropic",
  "model": "claude-sonnet-4-20250514",
  "usage": {
    "input": 100,
    "output": 50,
    "cacheRead": 0,
    "cacheWrite": 0,
    "cost": {"input": 0.0003, "output": 0.00075, "cacheRead": 0, "cacheWrite": 0, "total": 0.00105}
  },
  "stopReason": "stop",
  "timestamp": 1733234567890
}
```

Stop reasons: `"stop"`, `"length"`, `"toolUse"`, `"error"`, `"aborted"`

### ToolResultMessage

```json
{
  "role": "toolResult",
  "toolCallId": "call_123",
  "toolName": "bash",
  "content": [{"type": "text", "text": "total 48\ndrwxr-xr-x ..."}],
  "isError": false,
  "timestamp": 1733234567890
}
```

### BashExecutionMessage

Created by the `bash` RPC command (not by LLM tool calls):

```json
{
  "role": "bashExecution",
  "command": "ls -la",
  "output": "total 48\ndrwxr-xr-x ...",
  "exitCode": 0,
  "cancelled": false,
  "truncated": false,
  "fullOutputPath": null,
  "timestamp": 1733234567890
}
```

### Attachment

```json
{
  "id": "img1",
  "type": "image",
  "fileName": "photo.jpg",
  "mimeType": "image/jpeg",
  "size": 102400,
  "content": "base64-encoded-data...",
  "extractedText": null,
  "preview": null
}
```

## Typed Node.js client

`RpcClient` starts a child Pi process and provides typed helpers for the RPC protocol. `promptAndWait()` starts collecting events before it sends the prompt. If the prompt fails, it reports the prompt error even if event collection timed out while awaiting the response. If the prompt succeeds but collection times out, it reports the collection timeout.

Use `send()` when a test or integration needs a raw typed command instead of a convenience method:

```typescript
import { RpcClient } from "@earendil-works/pi-coding-agent";

const agent = new RpcClient({ cwd: process.cwd() });
await agent.start();
await agent.send({ type: "prompt", message: "Inspect the repository" });
await agent.stop();
```

`stop()` rejects pending commands, sends `SIGTERM`, escalates to `SIGKILL` after one second, and resolves only after the child exits. It rejects if the child remains alive after forced termination.

`RpcClientOptions.executablePath` selects the runtime executable and defaults to `"node"`. Set `executablePath: "bun"` to launch the actual CLI under Bun. `cliPath` selects the CLI entry point.

`RpcClientOptions.nodeArgs` inserts arguments before the CLI entry point for the selected runtime. Supply runtime-compatible flags: Node uses `--import` for preloads; Bun uses `--preload`. This supports runtime instrumentation without changing the RPC protocol:

```typescript
const agent = new RpcClient({
  nodeArgs: ["--import", "/absolute/path/to/preload.mjs"],
});
```

## Example: Basic Client (Python)

```python
import subprocess
import json

proc = subprocess.Popen(
    ["pi", "--mode", "rpc", "--no-session"],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    text=True
)

def send(cmd):
    proc.stdin.write(json.dumps(cmd) + "\n")
    proc.stdin.flush()

def read_events():
    for line in proc.stdout:
        yield json.loads(line)

# Send prompt
send({"type": "prompt", "message": "Hello!"})

# Process events
for event in read_events():
    if event.get("type") == "message_update":
        delta = event.get("assistantMessageEvent", {})
        if delta.get("type") == "text_delta":
            print(delta["delta"], end="", flush=True)
    
    if event.get("type") == "agent_settled":
        print()
        break
```

## Example: Interactive Client (Node.js)

See [`test/rpc-example.ts`](../test/rpc-example.ts) for a complete interactive example, or [`src/modes/rpc/rpc-client.ts`](../src/modes/rpc/rpc-client.ts) for a typed client implementation.

For a complete example of handling the extension UI protocol, see [`examples/rpc-extension-ui.ts`](../examples/rpc-extension-ui.ts) which pairs with the [`examples/extensions/rpc-demo.ts`](../examples/extensions/rpc-demo.ts) extension.

```javascript
const { spawn } = require("child_process");
const { StringDecoder } = require("string_decoder");

const agent = spawn("pi", ["--mode", "rpc", "--no-session"]);

function attachJsonlReader(stream, onLine) {
    const decoder = new StringDecoder("utf8");
    let buffer = "";

    stream.on("data", (chunk) => {
        buffer += typeof chunk === "string" ? chunk : decoder.write(chunk);

        while (true) {
            const newlineIndex = buffer.indexOf("\n");
            if (newlineIndex === -1) break;

            let line = buffer.slice(0, newlineIndex);
            buffer = buffer.slice(newlineIndex + 1);
            if (line.endsWith("\r")) line = line.slice(0, -1);
            onLine(line);
        }
    });

    stream.on("end", () => {
        buffer += decoder.end();
        if (buffer.length > 0) {
            onLine(buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer);
        }
    });
}

attachJsonlReader(agent.stdout, (line) => {
    const event = JSON.parse(line);

    if (event.type === "message_update") {
        const { assistantMessageEvent } = event;
        if (assistantMessageEvent.type === "text_delta") {
            process.stdout.write(assistantMessageEvent.delta);
        }
    }
});

// Send prompt
agent.stdin.write(JSON.stringify({ type: "prompt", message: "Hello" }) + "\n");

// Abort on Ctrl+C
process.on("SIGINT", () => {
    agent.stdin.write(JSON.stringify({ type: "abort" }) + "\n");
});
```
