# Changelog

## [Unreleased]

### Breaking Changes

- Cross-host messages, channel posts, Supervisor requests and session inspection now travel over the `pi server` hub link. `pi relay serve`, `pi relay connect`, the relay autostart and the `relay` setting are removed; remove `relay` from settings.json. `pi relay serve` and `pi relay connect` now exit with an error instead of starting a session.
- `FileOperations` (compaction and branch-summary `preparation.fileOps`) replaces `written` and `edited` with one `modified` set in least-to-most-recent use order; extensions that read or add modified paths must use `fileOps.modified`.
- Renamed the sub-agent rules folder from `rules/child/` to `rules/sub-agent/`; move any files from `rules/child/`. The configured Supervisor session now also loads `rules/supervisor/*.md` after `rules/main/*.md`. The unused `rules/architect/` scope is removed; the disabled Architect loads shared rules only.
- Removed the `reminders` tool, `/reminders` command, control-DB `reminders` table (dropped on startup) and `reminders.deliverySessionId` setting. Reminders are tasks with a due time in the shared llm-tasks tracker (`lt create --due`, `lt due`); the Supervisor session delivers due ones when `supervisor.tasksUrl` is set, polling `GET /tasks/due` and acknowledging each with `POST /tasks/{id}/delivered`.

- Removed the session-level OpenAI/Codex quota fallback. A directly selected `openai`, `openai-secondary`, `openai-codex`, `openai-codex-gc` or `openai-codex-team` model no longer switches to another account on quota or credit exhaustion; the turn ends with the provider error. Select a `pool/<name>` model for ordered account rotation. Removed the `model_select` event source `"fallback"`, which only that path emitted. The Supervisor's Codex provider rotation is unchanged.

- Removed the built-in `broadcast` tool. Direct messaging and `channel_post` remain available.

- Successful child completion requires a current public report or successful `contact_parent` send. Reportless `end_turn` calls return an error and keep the child active; other reportless terminal returns become `failed`, not `completed`. Private thinking, blank text, failed sends, and earlier reports do not qualify. Spawned and attached children share this rule; main-session completion, provider errors, and cancellation are unchanged. Public narration is included in parent result summaries. Report presence is checked, not semantic quality.

- Replaced the `compaction.keepRecentTokens` setting with `compaction.keepRecentMessages` (default 20): compaction keeps that many newest context messages (user, assistant, tool results) verbatim and summarizes everything older. Removed the 20,000-byte cap on kept messages when rebuilding context. `keepRecentTokens` is no longer read.

- `ask_questions` now requires an explicit `blocking` boolean: `true` awaits answers; `false` queues serial TUI panels and delivers answers/cancellation through the runtime inbox, correlated by `requestId` equal to `toolCallId`. SDK/tool callers must supply the field. Nonblocking calls require a persisted session and control database; pending panels remain process-local and are not recovered after restart.

- Changed `--mode json` to a lean wire stream without a compatibility mode: message starts contain metadata only; updates omit accumulated messages and partial/completed block bodies; full completed messages remain unchanged at `message_end`; turn and agent end events omit repeated messages while retaining retry/continuation metadata. Tool completion keeps metadata-only `result` without `content`/`details`; progress updates and `bash_messages_committed` bodies remain unchanged. SDK/internal/TUI/RPC payloads are unchanged. See [JSON migration](docs/json.md#migration-breaking-change).

- Model-facing `send_agent_message` and `contact_parent` now require nonblank `body: string`, sent verbatim without reading assistant narration, reasoning, or history. Removed implicit assistant-text selection and `textIndex` without compatibility or fallback; old `message` and unknown top-level arguments remain rejected. Calls work without assistant text and can send distinct bodies within one turn, including through `pi.tools.call`. Routing, identity, `fileRefs`, and `threadId` are unchanged. Internal transports and programmatic `pi.messages.send`/`enqueue` retain their separate explicit `message` field; `spawn_agent.prompt` is unchanged.

- Replaced fixed `ask_secret` browser username/password selectors with ordered `{ type, name, selector }` field schemas; browser credential callers must provide `fields`, and only `password` fields are masked.
- Moved configured control SQLite from the agent config directory to the XDG state root: the default is `$XDG_STATE_HOME/pi/control.sqlite` or `~/.local/state/pi/control.sqlite`, overridden by `PI_CODING_AGENT_STATE_DIR`. Startup performs no legacy fallback or migration, so deployment must move the live database while runtimes are stopped.
- Removed the `list_agents.activeOnly` option; `list_agents` now always returns active agents, while terminal agents remain inspectable by ID through `agent_viewer`.
- Goal creation now requires `/goal set <objective>`; bare `/goal <text>` is rejected, and `manage_goal` cannot persist reserved control words such as `continue` as objectives.
- Renamed the child mailbox tool `contact_supervisor` to `contact_parent`; it is direct-parent-only, derives the exact caller runtime identity from session context instead of accepting an `agentId` argument, rejects parentless runtimes, validates persisted `parent_request` targets against the current direct parent, cannot target the resident Supervisor, and has no `contact_supervisor` compatibility alias.
- Renamed the model-facing `cancel_agent` tool to `close_agent`; it retains `agentId` and optional `reason`, terminal coordinator cancellation semantics, and has no `cancel_agent` compatibility alias.
- `spawn_agent` now requires a `context` value: `fresh` starts the child with only its assignment, while `inherit` forks the persisted parent transcript immediately before the entire unresolved parent turn containing the active direct `spawn_agent` call or its enclosing `pyrun_eval` call, preserving only completed prior turns before appending the assignment. Callers should use `inherit` for required prior decisions/research and `fresh` for isolated work, review, verification, or falsification. Background jobs and restart recovery use `fresh`, and attached-session reuse is separate.
- Removed `MultiAgentStore.spawnAgent`, `spawnChildAgent`, and `attachSessionAgent`; persisted creation must go through `LifecycleCoordinator`, while `MultiAgentStore` only projects committed snapshots.
- Removed `createMultiAgentWorkflowOperations` and `MultiAgentWorkflowOperations`; integrations must use registered agent tools or the Pyrun request handler so executable spawning remains coordinator-owned.
- Renamed `upsertMultiAgentAgent` to `bootstrapMultiAgentAgent`; it is restricted to unowned bootstrap/migration rows.
- Removed `MultiAgentStore.transitionAgent`, `sendSteering`, and `ackSteering`, plus their public command-detail/result types; lifecycle and steering mutations now require `LifecycleCoordinator` exact-owner commands.
- Removed the in-process LLM approval reviewer, `approvalReviewerModel`, recent approval-decision prompt history, and `approval-memory.jsonl`; LLM-approved presets now use the resident Supervisor and its KB memory.

- Changed `ToolRenderContext` argument and state defaults and `ToolDefinition` state defaults to `unknown`; tool execution event arguments and result details also require narrowing. `defineTool` preserves its concrete definition type without an `any` intersection, built-in tool factories preserve details types, and public model types use `Model<Api>` instead of `Model<any>`.

### Added

- `pi server` session summaries (`list_sessions`, `session_updated`) carry `model`, the main thread's `"<provider>/<modelId>"`. A session that runs its default model now records it at its first answer.

- `pi server` machines report their CPU and memory load: `list_machines` and `machine_updated` entries carry `load: { cpu, memory }` (whole percents) while the machine is online, refreshed every 5 seconds; spokes send it to the hub with a `link_load` frame.
- `pi server` adds the `server.allowRemoteExecution` setting (default `true`). With `false`, a spoke refuses a `start_session` from its hub link that has `toolSession: true` or `parent` with `remote_execution_refused`, so other machines cannot run `bash`, `pyrun_eval`, or `browser-cli` with `host`, or `spawn_agent` with `host`, on it. Local clients, normal sessions through the hub, and cross-host messages are unchanged. See [docs/server.md](docs/server.md#refusing-remote-execution).
- `spawn_agent` adds `grantHostAccess` (requires `host`). The spawning machine issues the remote child a token, keeping only its hash. With it, the child and its local sub-agents can run tools and sub-agents on the spawning machine even with `server.allowRemoteExecution: false`. The grant is revoked when the child finishes. See [docs/server.md](docs/server.md#granting-one-session).
- `pi server` adds `list_archived_sessions { hostId? }`, which returns a machine's archived main sessions (newest first, at most 500) as `list_sessions` entries, and `unarchive_session { hostId?, sessionId }`, which restores one as `pi -r` does: it returns to `list_sessions` (with a `session_updated` event) and resumes with `start_session`. See [docs/server.md](docs/server.md#protocol-v1).
- `pi server` adds `move_session { hostId?, sessionId, toHostId, dryRun? }`: the session's machine moves an idle session (no running turn, sub-agents or background jobs) to another machine through the hub link. The target registers it with the same ID, name and metadata, and gets its compressed sub-agent transcripts; the source archives its copy, and a session moving back replaces the archived copy left by its earlier move. Above 50 MB only the tail from the latest compaction moves, with an `older_history` entry naming the source copy. The folder keeps its path: the target uses it, clones the git `origin` on the same branch (or adds the worktree), or creates it empty; uncommitted or unpushed work is refused first. See [docs/server.md](docs/server.md#moving-a-session-to-another-machine).
- `pi server` reports each machine's home directory as `home` in `hello`, `list_machines` and `machine_updated` (a spoke sends its own in `link_hello`), and adds `list_directory { hostId?, path }`, which returns one level of an absolute directory as `{ entries: [{ name, dir }] }`, sorted by name and capped at 500. With them, clients such as pi-desktop expand `~` and complete paths on another machine. See [docs/server.md](docs/server.md#protocol-v1).
- `bash`, `pyrun_eval`, and `browser-cli` accept `host` to run on another pi server machine through the shared hub transport; `bash` and `pyrun_eval` also accept a remote `cwd`. RPC `call_tool` invokes an active tool in an attached worker. See [docs/server.md](docs/server.md#running-tools-on-another-machine).
- `spawn_agent` takes `host` (a `pi server` host ID) and optional `cwd`: the child runs as a server worker on that machine, started through the hub, and its result reaches `wait_agent`, the agent list, and the mailbox as for a local child. A parent restart reattaches the running worker. See [docs/server.md](docs/server.md#sub-agents-on-another-machine).

- In RPC mode the default footer extension publishes the current branch's pull request as the `pull-request` extension status, `<url> <state> ✓ <passed> ○ <running> ✗ <failed>` (read with `github pr branch` every five minutes and on branch changes), so RPC clients such as pi-desktop can link it.

- RPC `get_messages` returns `toolCallStarts`, when each tool call on the branch started, so a client that loads history can show tool durations.

- `pi server` reopens the sessions its workers owned when it restarts (recorded in `server-sessions.json` in the agent directory); a reopened worker continues an interrupted run. Sessions stopped with `stop_session` or whose worker quit are not reopened.

- RPC `get_state` returns `extensionStatuses`, the current footer statuses (goal, mission, bwrap, ...), so a client that attaches after they were set (pi-desktop) shows them.

- RPC `get_entries` takes `customType` to return only custom entries of that type (for example `supervisor-status`, the TUI's `[Supervisor]` lines), so clients like pi-desktop can show them without loading every entry.

- Added `pi server` with a private Unix socket, SSH stdio connector, managed RPC workers, and an inbox for escalated Supervisor questions. See `docs/server.md`.
- Added the `pi server` hub topology: with `server.hub` set to another host, the server keeps one outbound link (`server.hubCommand`, default `ssh -T -o BatchMode=yes -o ConnectTimeout=10 <hub> ~/.local/bin/pi server --link`) and reconnects with backoff; the hub accepts spokes over `pi server --link`, forwards frames that carry `hostId`, tags spoke responses and events with `hostId`, adds `list_machines` and `machine_updated`, aggregates `list_sessions` and `list_questions` across machines, and keeps an offline spoke's last snapshot marked `stale`. See `docs/server.md#hub`.
- Added RPC commands `get_tools`, `get_extensions`, `get_changelog`, `share_session`, `get_keybindings`, `get_scoped_models`, `set_scoped_models`, `clear_session_name`, `continue`, `reload`, `import_session`, `set_cwd`, `get_project_trust`, and `set_project_trust`, plus a `working_status` event for extension working messages.
- Added the RPC `detach_running_tool` command to move a running tool call to a background job and report whether it detached.
- `pi server` session summaries (`list_sessions`, `session_updated`, and the hub's spoke summaries) carry `agents`, the non-terminal sub-agents of each session that is not ended, as `{ id, parentId, displayName, agentType, lifecycle, activity }`, read from the shared control database; terminal sessions included. Sub-agent changes reach `sessions` subscribers, at most one `session_updated` per session every 2 seconds. See [docs/server.md](docs/server.md#protocol-v1).
- `pi server` session summaries (`list_sessions`, `session_updated`) carry `turn: { busy, since }` for live server workers. The field tracks turn activity independently of heartbeat status and is omitted for external and ended sessions.

- `pi server` adds local-only commands to grant, list, and revoke remote execution access for existing sessions. A grant takes effect after the other machine accepts it. Revocation also refuses further calls on cached remote tool workers. See [docs/server.md](docs/server.md#granting-one-session).
- `pi server` can use a different RPC executable for an exact saved session ID on resume and restore. Set [`server.workerExecutables`](docs/server.md#worker-executables) in global settings. New and unmapped sessions keep the normal worker.

### Changed

- Text the user types into a selected sub-agent (the TUI agent view and RPC `steer_agent`) reaches the child as a user message (`inputSource: "interactive"`) holding only the typed text, instead of a `From: … agent: main` coordination envelope. The child's transcript and `get_agent_messages` show it as user input, and hiding coordination messages no longer hides it. The main agent's `steer_agent` tool still sends the envelope.
- pi server session summaries' `agents` entries carry the sub-agent's `model` (`<provider>/<modelId>`), and the configured Supervisor session's summary has `supervisor: true`.
- Until an eligible main session is named, each prompt carries a hidden reminder to call `set_session_name`; models that skipped the naming guideline left sessions unnamed.
- `pi questions` no longer shows a Quit row below the list; Escape (or Ctrl+C) quits.
- `ask_secret` also runs in RPC mode when the client has a UI. Masked prompts reach the client as RPC `input` requests with the new optional `secret: true` field, which tells the client to mask the entry and not keep the value. Other modes, and RPC mode without a UI, still fail closed.
- `pi questions` uses configurable `app.questions.new` (Ctrl+N) and `app.questions.refresh` (Ctrl+R) shortcuts instead of ask and refresh action rows; Ctrl+R keeps the selected question, and the footer wraps its key hints at narrow widths.
- The generic goal continuation (`/goal` reminder and Supervisor `continue`) now tells the agent to ask questions and report blockers with `ask_questions` instead of plain text
- `pi questions` refreshes the unanswered list every two seconds while visible, without replacing the list component or interrupting detail/answer flows; remote names are queried only for newly seen IDs between manual refreshes.
- A finished `wait_agent` row is no longer shown in the interactive transcript, because it carries only a timestamp. Failed waits and the expanded view (ctrl+o) still show it.
- The Supervisor TUI shows a `supervisor_response` question answer as `→ <answer>` only; the question text and the Supervisor's reason stay in the transcript.
- Updated `undici` to 8.12.4 for security advisories GHSA-mqg3-3v4r-cm32, GHSA-7xg3-fphp-28hg, GHSA-5rm8-gv32-r954, GHSA-9v6h-8rgp-m69f, GHSA-3g9m-rv3r-w5w2, and GHSA-r4pc-4jcp-7pqc ([#12200](https://github.com/earendil-works/pi-mono/issues/12200))
- Updated transitive `brace-expansion` (via `minimatch`) to 5.0.13 for its denial-of-service advisories on quadratic and deeply nested brace patterns.
- Relay connection log lines (`<control-db>.relay.log`) start with an ISO timestamp, and relay failures name the failing step (for example `relay scan: database is locked`), so remote exits can be matched to deployments and lock holders.
- Root TypeScript and Biome checks now include coding-agent extensions.
- When a structured `supervisor_response` is present, Supervisor response extraction validates its current-request arguments and ignores accompanying assistant text; the model remains instructed to call the tool without text, and prior responses are never reused.
- Normal tool cards no longer add blank rows above and below their content; outer margins remain unchanged.
- Extension custom-message cards (for example `[lt-watch]`) no longer add blank rows above, below, or after their label; the outer margin remains.
- The default footer shows mission status on its own line, separate from the working goal and grouped extension statuses.
- Compact `wait_agent` and `end_turn` transcript rows show the tool name, elapsed duration, and local completion clock, while preserving result or error content when needed. Normal tool cards show elapsed duration and the local completion clock on one line. Hide tool output also hides Bash command text and Pyrun code and results, retaining names and timing; Bash remains compact and Pyrun retains its normal pending, success, or error colored card. Local user `!` Bash and execution are unchanged.
- Bundled the Claude bridge as a first-party extension, preserving Claude authentication, profiles, native WebSearch and optional AskClaude. Duplicate external bridge loads are skipped without changing settings; a separate installation is no longer required. See the [Claude bridge guide](docs/claude-bridge.md).
- The default footer shows the output speed of the latest reply (`42 tok/s`) instead of the session's `in`/`out` token totals. The speed is the reply's output tokens divided by the provider request's wall time (`model_request_start` to the reply's end), time to first token included: hidden reasoning tokens count as output but stream nothing, so timing from the first streamed update showed impossible speeds (e.g. 880 tok/s). Failed and aborted replies keep the previous value. It is measured live, so it is empty after a restart until the next reply, and hidden while the footer shows another agent's session.
- Changed model pools to rotate past a member whose rate-limit response requests a delay longer than `retry.provider.maxRetryDelayMs`, instead of failing the turn on that member. Short transient rate limits still go to the normal session retry on the same pool.
- `search_current_session_history` and `search_parent_session_history` accept inclusive ISO `since` and `until` entry timestamp bounds. Bounded searches filter before the limit, return newest matches first, keep context within the range, and bind cursors to that range; invalid or reversed bounds are rejected. Unbounded searches are unchanged.
- Terminal agent rows (`completed`, `failed`, `aborted`) now expire from the control DB 24 hours after their terminal update, together with their runtime-owner and delivered terminal-outbox rows. Rows with an undelivered terminal outbox row or a non-terminal child are kept. Detached Bash/Pyrun output is now retained 24 hours instead of 3 days (2 GiB cap unchanged), and artifact cleanup deletes each job's output directory and agent row together. Expired agents are no longer inspectable through `agent_viewer`.
- The interactive working indicator now animates in the status row instead of the editor prompt. Custom frames retain their colors, and hidden indicators remain hidden. The standalone pi-tui Editor API is unchanged.
- Increased the default shared SQLite busy timeout from 5 to 10 seconds for newly configured connections; explicit overrides and retained connection timeouts are unchanged. Synchronous lock waits can block UI/event processing longer and do not prevent every `SQLITE_BUSY` error.
- Increased the maximum automatic Supervisor goal-review wait from 25 to 55 minutes, preserving early agent-completion wake and one absolute review deadline; the separate `wait_agent` 25-minute slice is unchanged.
- Self-restart now imports the systemd user manager environment while preserving launch-owned `PATH`, `HOME`, `USER`, `LOGNAME`, and `SHELL`. Manager lookup failures are reported and retain the current environment.
- Changed `/usage all` reset timestamps from UTC to US Central (`America/Chicago`), automatically observing CST/CDT daylight-saving transitions, and renamed the reset heading to `Central`.
- Changed `/usage all` to append the DeepSeek pool table after the account table, and added `/usage claude` and `/usage openai` to report only Claude accounts or only Codex providers.
- `/usage openai` and `/usage all` now also list OpenAI API platform accounts with account email and USD spend today and month-to-date from `GET /v1/organization/costs`, using an optional Admin key at `<agent dir>/<providerId>-admin.key`. The prepaid credit balance is not shown because no OpenAI API exposes it.
- Compaction prompt guidance now asks built-in initial/update/split-turn summarization to derive continuation from the conversation: preserve ongoing work, unanswered user questions/requests, user decisions/corrections, relevant context, and unresolved uncertainty; keep completed work historical and do not infer user intent or authority from cwd or another session's coordination. No purpose/assignment field or routing change; model compliance is not guaranteed.
- Tool wait status now reads `Waiting for command... 2s` / `Waiting for tool: read... 2s`, matching the `Thinking... 2s` status, instead of `Waiting for command... Elapsed: 2s`.
- Session naming is model-driven: the session-autoname extension now registers a `set_session_name` tool and no longer issues its own title request, so naming costs no extra provider call and no longer fails on endpoints that require reasoning. The tool names only persisted main sessions, never overwrites a `/name` or `--name` value, and leaves explicitly cleared sessions unnamed.
- Lowered the idle-compaction context minimum from 200,000 to 100,000 tokens; TTLs and eligibility exclusions are unchanged.
- Shared-channel messages are now deleted 24 hours after creation, matching mailbox retention, instead of accumulating indefinitely in `control.sqlite`.
- Expire all canonical multi-agent mailbox messages after 24 hours from creation, including pending/claimed messages and preexisting unknown or invalid creation times; clean on database initialization and every 60 seconds while retained, preventing stale replay, delivery, and resurrection. Default missing/null creation dates once for genuinely new messages, including legacy SQL inserts from live jobs; preserve existing birth on updates and duplicate retries, never default supplied invalid/stale dates, and never backfill or repair old unknown births from mutation timestamps. Transcripts and shared-channel history are unchanged.
- `end_turn` guidance now tells the model that thinking is never shown to the user, so replies must be written as text instead of only in thinking.
- `ask_questions` now accepts free-text questions by omitting `options`; choice/Other/multi-select/tab behavior remains supported. Prompt guidance requires all user questions through the tool, never chat, with explicit blocking/nonblocking selection.
- `ask_questions` transcript rows now list each question with its answer (or `(cancelled)`), visible even when `hideToolOutput` is enabled.
- `ask_questions` now shows all questions in one tabbed panel: left/right (or tab/shift+tab) move between questions, earlier answers stay selected and can be changed, and a Submit tab sends them. Tab keys are configurable as `app.questions.next` / `app.questions.previous`.

- `spawn_agent` now records the parent's model on children without a profile model, so agent metadata always names the model a child runs. Resumed and restart-recovered children keep that recorded model instead of adopting the parent's current model.
- Increased the default main, spawned-child, and attached-child thinking-phase cap from 15 to 20 minutes and allowed one automatic watchdog continuation within the same prompt or continuation dispatch; internal continuations and tools share that allowance, a second timeout stops and reports failure, and manual cancellation never retries. Queued input retains normal delivery and precedence; observer exclusion and uncapped tool/approval waits are unchanged.
- Separated goal-tool results from human UI notifications: all `manage_goal` actions return useful results without duplicate `ctx.ui.notify` acknowledgements or errors; `/goal` acknowledgements, footer updates, and autonomous Supervisor waiting, failure, and decision status feedback remain unchanged.
- Changed `pi --session <id>` to open a session found in a different project directly in its recorded cwd instead of prompting to fork it into the current directory.
- Changed session metadata to store only the first user message instead of every session's accumulated transcript text, which grew the shared control DB to ~2 GB and stalled `list_sessions` and metadata writes; opening the control DB drops the legacy `all_messages_text` column, and resume-picker search now matches IDs, names, first messages, and cwd.
- Changed the resident Supervisor and stateless instruction-veto model from `openai-codex/gpt-6-astra` to `openai-codex/gpt-6.1-sol` for a trial; low thinking effort and the resident transcript are unchanged.
- Improved fresh-start empty-session cleanup with a covering partial index for active non-subagent zero-message session metadata candidates, avoiding scans of unrelated metadata rows without changing cleanup behavior.
- Changed `/multi-agent` to `proactive|disabled`: persisted `proactive` displays as `active`; disabled removes the Pi delegation policy and active sub-agent tools/guidance without cancelling existing children; `ultra` re-enables proactive mode.
- Capped `wait_agent({})` at 25 minutes since the latest foreground `model_request_start`: expiry returns an explicit still-running result without cancelling agents, allowing a later model turn to wait again. This deadline makes no cache-retention guarantee.
- Changed session display names to persist only in `session_metadata.name`: the v14→v15 migration normalizes legacy `named_sessions` values under lifecycle quiescence, applies them only to matching metadata rows, gives legacy values precedence, discards orphan rows, and drops the duplicate table; `NULL` means never named, `''` means explicitly cleared, and nonempty values are current names; historical JSONL `session_info` entries remain parseable but are ignored and never newly written; copied imports and forks do not inherit names.
- Changed session autonaming to name persisted never-named main sessions after the first real-user agent turn in TUI/RPC modes with a 2–4 word conversation summary, regardless of empty, aborted, or failed assistant responses; extension-only `agent_end` events cannot reuse historical branch messages, and explicit `/unname` remains cleared across restart.
- Changed standalone binary release builds to exact Bun 1.4.0.
- Changed Claude-memory enrichment to allow 75-second subprocess execution and reap timed-out children after bounded SIGTERM/SIGKILL escalation.
- Changed speculative background compaction failures to report one concise non-fatal diagnostic line while preserving foreground fallback.
- Changed ready speculative background compaction caches to install at the safe `prepareNextTurnWithContext` boundary after current tool results and before the next provider request, combining the cached compacted prefix with all post-snapshot messages and tool results while retaining ancestry-based invalidation and synchronous fallback.
- Changed generic compaction status messages to avoid implying that summarization runs on-device; in-progress messages no longer say “locally”, and completion messages identify the active model when available.
- Changed resume listing to treat nonempty control-DB session metadata as authoritative, pushing archive, main-session, cwd, and session-directory filters into the query and scanning transcripts only when metadata is empty.
- Changed `/archive`, picker, and bulk-archived session storage to compress transcripts as `.jsonl.zst`; resuming restores plain `.jsonl` storage and active metadata. Added `pi sessions compress-archived [--dry-run]` to migrate existing metadata-archived plain JSONL files while excluding live resident Supervisor and Architect transcripts and reporting migration results.
- Changed project context discovery to scan the global agent directory and all cwd ancestors for AGENTS-family instruction files first; if any load successfully anywhere, CLAUDE-family paths are not accessed anywhere, and only when none load across the hierarchy are CLAUDE-family files loaded.
- Changed all built-in coding-agent cosmetic loaders and exported status indicators to static status text: compatible main and selected-child editors animate active work through the prompt fixed cell, while compaction, retry, branch summarization, local bash, bordered loaders, exported status indicators, and incompatible or hidden custom editors avoid recurring spinner renders. Dynamic tool/countdown layouts and non-streaming transcript mutations still use normal renders.
- Changed assistant message start and visible text/thinking stream updates to render through a dedicated transcript-tail flow region without rerendering committed transcript or unrelated root entries; message completion consolidates the tail into chat and performs one normal render. User messages, tool layouts, history rebuilds, and other transcript mutations retain normal rendering.
- Changed same-height status loader updates to redraw only the registered bottom status region when safe; stale layout, resize, overlays, or height changes retain the normal full-layout render path.
- Changed completed interactive tool rows, including `end_turn`, to show a grey local `HH:mm:ss` completion clock alongside their elapsed duration.
- Changed goal status rendering to use its own footer line while keeping other extension statuses grouped.
- Increased the automatic Supervisor goal-review wait interval from five to twenty-five minutes.
- Changed Supervisor wait countdown repainting to update only its rendered custom status entry; unsafe or offscreen ticks restore the prior label without requesting a generic root render.
- Changed the built-in `end_turn` instruction to keep working while actionable task work remains and only end after completion, when progress requires user input, or when the user explicitly asks it to stop.
- Increased the maximum `/goal` objective and production child prompt length from 4,000 to 10,000 characters.
- Temporarily disabled the resident Architect service and removed the `ask_architect` built-in tool while retaining the implementation and service template for rework; default deployment now uses Pi-managed lazy Supervisor startup, cleans up Architect and Supervisor user units on Linux, skips systemd configuration on Darwin, rejects the systemd opt-in there, and leaves systemd opt-in via `PI_DEPLOY_CONFIGURE_RESIDENT_SERVICES=1`.
- Changed Supervisor goal reviews to preserve unfinished cumulative parent objectives across requests: request objectives are claims, child-slice completion cannot complete a parent, and reviews detect narrowed or lost scope, dropped requirements, exclusions, or completion criteria, contradictions, circular work, and missing proof while keeping routine progress guidance generic.
- Changed automatic non-generic Supervisor continuation instructions to pass through a stateless veto gate that preserves only `ACCEPT` results; tactical-direction refusals, invalid output, and evaluation failures fall back to the generic goal reminder with hidden resident policy feedback.
- Changed `manage_goal set` to require resident Supervisor review; the returned objective preserves the active goal's requirements and completion criteria while adding the proposed scope, and failed or stale reviews leave goal state unchanged.
- Reduced the default Supervisor client and in-flight evaluation SQLite polling interval from 50ms to 300ms while preserving explicit per-request overrides.
- Changed the TPS extension to report generated tokens over complete foreground model-request wall time, including TTFT; removed the decode-only rate from the output.
- Changed recurring loop delivery to coalesce missed interval ticks while other work is busy, release at most one deferred follow-up after that run, skip ticks while the loop prompt itself is in progress, cancel deferred delivery on stop/replacement/shutdown, and preserve `loop` provenance.
- Replaced 1-second stat polling for Git reftable metadata in `FooterDataProvider` with native `fs.watch` event handling on the reftable directory and `tables.list`.
- Changed durable Pyrun artifact observation to wake on filesystem activity, drain remaining bounded artifact chunks before waiting again, and retain a one-second fallback while batching dense console progress before live updates; complete artifact records remain preserved.
- Changed `AssistantMessageComponent` streaming updates to retain child component identity, avoiding per-chunk component allocation and preserving Markdown instance caches.
- Changed `send_agent_message` tool description, parameter schema descriptions, and prompt guidelines to document cross-session mailbox messaging via `toSessionId` and `toAgentId: "main"`.
- Changed `channel_post` model-facing guidance to require short action-only broadcasts naming exact affected shared paths or installed artifacts, prefer targeted mailbox messaging, and exclude status, diagnostic, test, ownership, and conversational posts; delivered shared-channel prompts now include matching no-acknowledgement and no-echo handling guidance.
- Expanded `search_current_session_history` matching from user-only content to all conversational active-branch history, including assistant text, tool-call names and arguments, tool results, custom messages, and summaries; thinking, signatures, and the tool's own calls and results remain excluded.
- Changed runtime mailbox delivery to atomically delete the canonical sender/transport row and live projection, including steering acceptance; detached terminal dedupe uses agent state instead of retained mailbox history, and 24-hour expiry remains only for undelivered messages.
- Changed successful terminal-outbox delivery to delete the claimed row instead of retaining a seven-day receipt; terminal-agent state preserves replay/recovery idempotency, the schema version is unchanged, and poisoned failures keep seven-day retention.
- Changed Supervisor goal-review policy to return `wait` only when a pending asynchronous result or recheckable external condition blocks all remaining goal work, including when the only remaining work needs that result; a running test suite, build, agent, or external job no longer idles a goal while other authorized work can proceed without it.
- Child agents can now call read-only `list_agents` and the new child-only `search_parent_session_history`, which searches the direct parent session's active branch. Periodic-checks audits use them to inspect main's delegation and behavior.
- Periodic checks now arm outside Git repositories: the checklist is read from the session's working directory when it has no Git root. Inside a repository the Git root is still used.
- `/delete` with running child agents now closes them after confirmation, then deletes the session; before, it refused until each child was closed by hand. It keeps the session when a child cannot be closed.
- Steering (and terminal runtime notifications) sent while the model is thinking or writing now waits for the current thinking or text block to end, and the model keeps that block in the next request instead of losing it to an immediate abort. A steer during a response with a tool call still aborts it at once, so that tool does not run.
- The questions list shows `Agent` for answered user questions, records new Supervisor answer sources, and keeps historical missing sources unknown. It resolves names for remote sessions in new and historical question rows through name-only relay requests without reading transcripts; remote peers need the updated handler, and unavailable or unnamed sessions retain their host and short ID.

### Added

- The Supervisor session can unblock a main session stuck in a long tool call or turn with `interrupt_session` (session ID, optional host, reason), on this host or another through the relay. The target obeys only its configured Supervisor: it stops the running turn (killing the Bash or Pyrun call, keeping queued input) and continues with the reason as its next prompt, keeping its session, background jobs and child agents. An interrupt older than the running turn stops nothing.
- RPC `clear_queue` command removes and returns pending steering and follow-up messages.
- RPC `navigate_tree` and `abort_branch_summary` commands move the session leaf like `/tree`, with an optional branch summary; `get_tree` also reports `branchSummarySkipPrompt`.
- RPC `list_sessions` command lists this project's or all projects' sessions for a resume picker.
- In RPC mode, `/approvals` and `/sandbox` open their selectors as `select` dialogs (save scope, then preset or profile) instead of doing nothing.
- RPC exposes multi-agent state: `get_agents`, `get_agent_messages` (a child agent's transcript) and `steer_agent` commands, and an `agent_updated` event on every agent change.
- `ask_questions` works over RPC: pi emits an `extension_ui_request` with `method: "questions"`, and the client answers with `extension_ui_response` carrying `answers` keyed by question text. New `ctx.ui.questions()` hook for non-TUI UIs. Pending `select`/`confirm`/`input`/`questions` dialogs that pi withdraws (timeout, abort, Supervisor answer) now emit `extension_ui_dismiss` so RPC clients close them.
- Added `pi questions`, an interactive view of stored questions on the Supervisor host: answer or revise questions agents asked you, read agent answers to your questions, and ask a session a new question or a follow-up. `pi control questions list|answer|ask|follow-up` gives the same operations for scripts. Run it over SSH or as a remote-agent managed session.
- Added user questions: `askUserQuestion` delivers a question to a running main session (through the relay for another host), the agent answers with the new `answer_user_question` tool, and the answer is stored on the Supervisor host for three days.
- Supervisor `question` requests keep their answer and its source (`supervisor`, `user`, `local`) for three days. A revised answer reaches the asking session as a separate `User revised answers (request <id>):` inbox message.

- Regular spawned and attached subagents can use `spawn_agent` for one read-only `explore` consultation at a time. The call waits for completion, and persisted results go only to the requesting child, including after restart. Consultations cannot delegate; other child delegation and main-session behavior remain unchanged.
- Added the `agent_settled` extension event, fired once a run has settled with no automatic retry, auto-compaction retry, or queued continuation left (port of upstream e9fa5a68a, [#6363](https://github.com/earendil-works/pi-mono/issues/6363)).
- Added `compaction.backgroundStartTokens`: an absolute context token count that starts speculative background compaction instead of 70% of the context window. It takes effect only below the normal compaction trigger.
- Added `/mission improve`, a no-argument shortcut to set a continuous-improvement mission: fix bugs, make behavior-preserving readability refactors, and ask for approval through `ask_questions` before features or intentional behavior changes.
- Added `/mission`, a continuous user-owned objective above the working goal. Whenever the working goal is absent, completed, cleared, or paused by the model, Pi copies the mission into a new goal that cannot be completed. Only `/mission pause` and `/mission clear` stop it; no tool can change it.

- Agent profiles accept `implementAs: "<profile>"`. Their children get a child-only `end_design { handoff }` tool that switches the child's own session to that profile's model and effort from its next request, so one agent can design on a strong model and implement on a cheaper one with its context intact. A second call is rejected.

- The Supervisor's `supervisorModel` can name a model from a provider registered by an installed extension, such as `claude-bridge/claude-haiku-5-5`. The Supervisor loads only that extension, with its hooks; other extensions stay out and its tool allowlist is unchanged. Instruction review calls are sent with `cacheRetention: "none"` as one-off requests.

- Added `"disabled": true` for a `models.json` provider entry: the provider's built-in, custom, and extension-registered models are removed, and request auth for it fails with `Provider "<name>" is disabled in models.json` even when a credential exists. See [Disabling a Provider](docs/models.md#disabling-a-provider).

- Added the current branch's GitHub pull request to the default footer after the branch name: `#41208 ✓ 4 ○ 1 ✗ 2` links the number, colors it by open/merged/closed state, and shows only the check states that occur. The pull request is read with `github pr branch <branch> --json` from the [`github` CLI](https://github.com/Osso/github-cli), which looks only in the repository the branch is pushed to, so an `upstream` remote or a fork pull request with the same branch name never shows. It is polled every 5 minutes, and not outside a repository or on a detached HEAD.

- Added `/usage deepseek`, reporting DeepSeek pool provider usage from each provider's own API: `opencode-go` rolling/weekly/monthly percentages, `open-grove` daily/weekly percentages, `openrouter` and `openrouter-gc` weekly key limit plus remaining credits, the official `deepseek` balance, and `commandcode` five-hour/weekly windows, billing-period usage, and remaining monthly credits. Providers without a stored key show `not logged in`, and per-provider failures stay as error rows. `/usage` and `/usage reset` are unchanged; `/usage all` includes the DeepSeek table. See the [consolidated usage spec](../../docs/specs/consolidated-usage-view.md).

- Added model pools: a top-level `pools` map in `models.json` (`"<name>": ["provider/modelId", ...]`) exposes `pool/<name>` models. Each request tries members in order with each member's own credentials and provider headers, and moves to the next member only on a terminal quota/balance error before any output, with a 15-minute in-process cooldown for the exhausted member. Pool capabilities are the most restrictive across members; assistant messages keep the serving member's identity, and compaction treats member messages as the pool's. Quota detection now also matches DeepSeek's HTTP 402 `Insufficient Balance`. See [model pools](docs/models.md#model-pools).

- Added the main-only `rename_agent { agentId, displayName }` tool to rename existing active or terminal agents. Names are trimmed, blank names and control characters are rejected, and names need not be unique. The persisted display name changes without changing lifecycle, revision, identity, model, or transcript.
- Added delegated tool approval authority for T3-launched RPC sessions. T3's injected extension owns approval modes; unconditional tool gates still apply, and normal Pi approval policies remain unchanged. Added typed RPC extension UI responses without an acknowledgement.

- Added the `agent_settled` session and RPC event with an `aborted` flag after an accepted model dispatch finishes retries, compaction, queued continuation, and cleanup. The existing `agent_end` extension hook remains unchanged. T3 Code requires Pi 0.80.5 or later.

- Added persistent reminders: the `reminders` tool and `/reminders` command list, add, edit, reschedule, complete, reopen, and delete durable follow-ups stored in the control database and shared across sessions and projects. Due times are stored as UTC and shown in local time. The session named by `reminders.deliverySessionId` checks every minute, delivers each due reminder once into its conversation, starts a turn, and sends a `notify-send` alert; rescheduling or reopening re-arms delivery. A reminder counts as delivered only once it is written into that conversation, so one lost from a busy assistant's queue by exit or abort is delivered again. The first check runs one minute after start, so it never blocks the resume of an interrupted turn.

- Added bundled first-party `periodic-checks` with `/periodic-checks status|run`, preserving host-private Git-root checklist opt-in, configured intervals, non-overlapping read-only audit children, and findings delivery; no checklist means no timer or audit. See the [scheduler contract](../../docs/specs/periodic-checks.md).
- Added bundled first-party `exit-command` with `/exit` for clean shutdown. Both extensions support `disabledExtensions` by inventory name; remove superseded user-level copies after installing the bundled build to avoid duplicate registrations.
- Added global setting `supervisorModel` (`provider/modelId`) selecting the resident Supervisor model; unset keeps `gpt-6.1-sol` on the Codex provider chain.
- Added a `/usage all` `Resets` column for Codex available reset-credit counts: reported zero stays `0`; absent/unreported counts and Claude rows show `-`. The `Central` reset timestamp column is unchanged.
- Added pure displayed-session callbacks to `ctx.ui.setStatus`: `FooterDataProvider.getExtensionStatuses()` resolves them on read with the current `FooterSessionOverride` (or `undefined` for main); returning `undefined` hides the status while static strings and explicit clearing remain supported.
- Added [macOS core implementation](../../docs/specs/macos-core.md): libproc-backed identity/group lookup, unsupported protected-profile rejection, and launcher rollback. Reusable/manual macOS arm64/x64 CI builds real-SDK process/Tui addons and validates Node 22/Bun 1.4.0 offline runtime scenarios; release binary builds and npm publication consume its artifacts. Native Actions run `38651327008` at `bcaee48e5` passed both architectures: Node/Bun addon loading, goal/live-child/runner restart, resident autostart, and installed CLI startup; tagged release and native deployment rollback remain unproven. `RpcClientOptions.executablePath` selects the CLI runtime (default `node`); headless tests select Node/Bun through fixture-only `PI_HEADLESS_RUNTIME`. Reference-safe artifact eviction remains Linux-only.
- Added readonly `ExtensionAPI.cwd` for extension factory-time loader cwd; provider stream calls now receive each calling session's cwd through `StreamOptions.cwd` for local/subprocess integrations.
- Added `/settings` → **Hide coordination messages** (`hideCoordinationMessages`, default `false`) to hide mailbox notices, broadcasts, and shared-channel messages from live/restored interactive chat and queued previews without changing delivery, stored messages, model context, cursors, or typed prompt history. Typed envelope-like prompts and unrelated extension messages remain visible. `AgentSession.getQueuedMessagePreviews()` provides read-only queue display snapshots with existing input provenance; string queue APIs remain unchanged.
- Child agents can now use `ask_questions`: questions go to the direct parent, which replies with the new `answer_question` tool. A blocking child waits and receives the answer as its original `ask_questions` result; nonblocking children get it in their inbox.
- Added default-on `compaction.idle` to compact idle sessions with at least 100K context tokens at 90% of assigned Claude bridge or assumed Codex prompt-cache TTL, using reason `"idle"` without interrupting active turns.
- Added optional `compaction.thresholdTokens` (positive integer) to trigger automatic compaction at or above an absolute context token count, overriding the model threshold; smaller windows compact at 90% and the reserve-based trigger still applies, omission preserves defaults, and summarization budgets remain unchanged.
- Added allowlisted Codex error/retry diagnostics at `<agentDir>/logs/provider-diagnostics/codex.jsonl` (directory `0700`, file `0600`), with epoch-millisecond timestamps, SDK session/logical-request correlation separate from provider attempts, and provider/session retry layers whose total attempt budgets include the initial attempt. Raw reasons/messages, prompts, credentials, headers and bodies are excluded; write failures emit one fixed safe stderr warning per logger instance without changing provider/model selection or retry behavior. See the [contract](../../docs/specs/provider-failure-diagnostics.md) for scope and verification limits.
- Added bounded recovery for the exact Codex cybersecurity-risk flag. Supervisor proposals are untrusted advice: the normal main agent first makes exactly one tool-free policy-validation AgentSession invocation with unchanged provider/model/account/access/history and strict `{ allowed, task, reason, basisQuote }` JSON. Only a valid main `allowed` decision permits at most one automatic operative task attempt of a genuinely different or narrower task within existing authorization; denial, errors, malformed output, or attempted tools stop without operative effects. AgentSession cannot redispatch validation or the operative attempt through transient-error retry, thinking-timeout recovery, quota fallback, or overflow-compaction recovery. This invocation/task-attempt guarantee is not universal wire-send exactly-once: provider-internal `websocket_connection_limit_reached` reconnect before response start can resend within the same invocation, without creating a new task attempt or authorizing retry of refused content. Original request, refusal, and broader goal remain; no camouflage, new permission, access escalation, or fallback. An atomic control-DB budget keyed by explicit user-request UUID survives rewind/fork/restart; only new actual human input gets a new budget, and a repeated flag after the budget is used shows a visible "send a new request" notice. Meaningful context/model/goal changes cancel recovery; harmless Supervisor status messages do not. Validation `agent_end` uses `sessionContinuation: "codex_restriction_validation"` to prevent goal completion/continuation from review JSON, with truthful `willRetry`. Validation timeout restores tools, and operative timeout or abort does not disable retry handling for later human requests. 23 unit and 13 real-process tests cover local enforcement and lifecycle events, not real-provider classification or guaranteed flag avoidance. See the [feature contract](../../docs/specs/supervisor-service.md#codex-cybersecurity-risk-advisory-recovery).
- Added the supervisor-only `set_agent_model` tool to change a running child's model and/or reasoning effort by agent ID; the change applies from the child's next model request without interrupting in-flight work or changing parent and global defaults.
- Added the first-party [agents status widget](../../docs/specs/agents-status-widget.md): up to 10 one-line rows above the editor, with a `+N more` overflow line showing each sub-agent's name, lifecycle, agent type and model, current tool with a one-line argument summary (or `thinking`), and elapsed time; children nest under parents, waiting agents sort first, and finished agents linger 10s. The above-editor widget area is now a render region, so widgets that call `requestComponentRender` update their own lines in place instead of redrawing the screen. Persisted child `currentActivity` tool entries now carry an optional `detail` argument summary.
- Added the first-party `/daybreak [blue|off]` command: a main-thread, session-persisted opt-in that adds `access_programs.cyber: "daybreak_blue"` to Codex requests for GPT-6 Sol, GPT-6 Luna, GPT-5.6 Sol, and GPT-5.5 only. Other models, non-Codex providers, child runtimes, and the Supervisor are unchanged; the footer shows `daybreak blue inactive` when the current model is ineligible. Selection does not grant entitlement, and provider rejections surface unchanged without retry or fallback.
- Added staging-only `PI_DEPLOY_CONFIGURE_RESIDENT_SERVICES=skip` support in `deploy.sh` to leave local resident services untouched while staging paths for remote transfer.
- Added optional `deploy.sh --agent-server` to ship the locally installed public runtime to the fixed agent-server with validated atomic remote replacement, preserving its wrapper, configuration, sessions, and services. Default deployment remains local-only; remote failure does not roll back the completed local installation. See [source deployment](docs/development.md#source-deployment).
- Added [standalone workers](../../docs/specs/standalone-worker.md) via `--no-supervisor --no-session` and SDK `noSupervisor: true`, with canonical foreground Pyrun and no Supervisor or multi-agent orchestration.
- Added interactive custom-entry renderer options for session identity, scoped same-height redraw attempts without generic fallback, and component-lifetime cleanup registration.
- Added automatic session naming for persisted never-named main sessions in interactive TUI and RPC modes after a real-user agent turn; naming runs asynchronously, manual names win, and failures leave sessions unnamed.
- Added optional historical lifecycle tracing to `agent_viewer`: `storeSessionId` with `trace: true` returns persisted runtime ownership plus timestamp-ordered selected-agent, descendant admission/current-state, tree terminal-outbox, child `end_turn`, and parent `agent_start`/`agent_complete` evidence without mutating state.
- Added `/multi-agent proactive|explicit` with proactive delegation as the default; the selected mode persists in session custom state across reload and branch restoration; `/effort ultra` selects maximum reasoning and proactive delegation without sending Responses multi-agent beta fields.
- Added first-party `ask_secret` for interactive-TUI-only, approval-required masked secret entry: existing browser credential provisioning remains available, and single-value requests can persist a raw secret file atomically without returning the value to the model.
- Added duplicate-turn loop termination: after consecutive identical text-only assistant turns, Pi injects a non-persisted instruction to call the always-active `end_turn` control tool with a concise reason, then stops the current loop if the model repeats after that instruction instead of consuming request deadlines such as resident Supervisor reviews; a guard-generated terminal `end_turn` uses the last completed JSON response from that same request, never historical response text. Changed assistant content, tool execution, or new user input resets detection. Ordinary tool filtering remains unchanged.
- Added `pi sessions truncate-tool-output` to migrate existing session JSONL files whose persisted tool-result content exceeds the 1 MiB cap; changed files receive backups and malformed or non-session files are skipped.
- Added the default first-party `codex-image-generation` extension with an `image_gen` function tool for Codex models; it uses OpenAI Responses hosted image generation only inside its private one-shot request, and successful calls persist a uniquely named PNG in the active working directory and report its path.
- Added a live `Next review in M:SS` countdown to every automatic Supervisor wait status, including active-agent `wait_agent` waits, with one persisted absolute fifty-five-minute deadline, early agent-wake review, deadline cancellation of `wait_agent`, first-path-wins cancellation, `Review due…` expiry state, restored rendering, and no duplicate reviews or transcript entries.
- Added `ExtensionUIContext.requestRender()` so interactive extensions can request lightweight redraws while RPC and print modes safely ignore the request.
- Added `model_request_start` and `model_request_end` ExtensionAPI events around foreground model requests, allowing extensions to measure request lifecycle separately from tool execution.
- Added built-in `change_working_directory` for persistently changing the current session cwd by direct path or another session's recorded cwd without switching session identity.
- Added built-in `end_turn` as a default active tool requiring one nonblank free-form reason; normal coding-agent model turns continue after assistant text without a tool call until a terminating `end_turn` batch, while errors, aborts, and existing explicit termination remain terminal.
- Added one-shot `ExtensionAPI.requestResumeContinuation()` for extensions to request one continuation after session startup or resume; InteractiveMode and RPC consume the request once.
- Added startup/resume continuation for active unpaused goals; paused and completed goals do not request continuation.
- Added automatic detached-job artifact cleanup at Pi startup and after terminal outbox delivery; Linux `/proc`-backed cleanup preserves nonterminal or live-referenced jobs, removes artifacts at least three days old, and caps retained terminal artifacts at 2 GiB.
- Added the `steering_message_queued` AgentSession event; interactive mode uses it to wake active process-local `wait_agent` after accepted ordinary main-session steering.
- Added first-party `/spec-validation` to validate each `docs/specs/*.md` file independently in one native agent turn.
- Added per-session `/fast` mode for `openai-codex`, `openai-codex-gc`, and `openai-codex-team`: bare `/fast` reports the current mode without changing or persisting it, `/fast on` selects `priority`, `/fast ultra` selects `ultrafast`, and `/fast off` disables it; one main-thread authority shares the selected tier dynamically with spawned and attached child runtimes, while child `/fast` commands cannot mutate it and accepted changes persist outside LLM context across `/restart` and later reopening of the same session, including before the first assistant response because pending session entries are flushed before process handoff.
- Added the `defaultCodexFastMode` settings.json option with exact values `"off"`, `"priority"`, and `"ultrafast"`; omission or `"off"` disables fast mode, and the merged global/project value is used only when the session branch has no valid persisted `codex-fast-mode` entry, without persisting the default on session open.
- Added built-in `search_current_session_history` for searching full conversational entry content on the active branch, including entries omitted from model context by compaction.
- Replaced parent-journal restart admission with control-DB lifecycle and exact ownership, validated child transcript file/header identity, and isolated forked supervisor paths. Removed production agent-journal writes and compaction admission repair; historical rows remain read-only lifecycle-trace evidence. See [verification and rollout evidence](../../docs/specs/agent-lifecycle.md#known-gaps-current-cycle).
- Added a distinct Supervisor `wait` goal decision that emits one durable status with one absolute fifty-five-minute deadline, runs cancellable background `wait_agent` when agents are active, reviews early on agent completion, cancels `wait_agent` and reviews at the deadline, and lets the first path win without duplicate work; idle-review errors use the same self-waking path, transient pending-message suppression retries before review or preserves an already reviewed decision, agent wake evidence survives pre-review retries, asynchronous reviews recheck cancellation generation and goal identity, `wait_agent` failures retain the original deadline for timed review, and input, goal changes, new turns, or shutdown cancel stale work.
- Added proof-backed `completionReport` handling to `manage_goal complete`: nonblank free-form Markdown is required locally, passed verbatim through Supervisor wait/re-review, persisted as `completionReason` only on completion, and retained with Supervisor rejection reasons in durable status without automatic evidence inference.
- Added ordered goal-review conversation evidence: exact interactive/RPC user text and successful `end_turn` reasons persist for running or paused goals, replace `terminalTurn` in idle reviews, extend completion reviews, survive failed or canceled reviews, and clear when goals are completed, replaced, or cleared; Supervisor instructions are not re-sent.
- Added an explicitly enabled privileged live-process JavaScript REPL: `/debug` opens an owner-only Unix socket, `pi debug attach <session-id>` attaches from another terminal, `/debug off` closes it, and the live `pi` root follows session replacement without captured stale runtime state.
- Added `pi control restart --session-id <session-id>` to resolve a live session through the control DB and request an immediate same-session `SIGHUP` restart without manually finding its PID.
- Added the systemd-supervised resident Supervisor service with durable priority requests, approval preemption, bounded project evidence, KB-backed project-family memory, and typed approval/goal decisions.
- Added public `ExtensionContext.hasActiveRetry()`, which stays true from automatic retry start through retry settlement.
- Added main-session-only `ask_supervisor` advisory requests with durable `supervisor_advisory` text responses, 4,000-character questions, optional 8,000-character context, a three-minute deadline, and lower priority than approval and goal reviews.
- Added visible provider-internal retry and transport-fallback notices: a new `provider_stream_retry` session event is emitted when the provider retries a request or falls back to another transport, and interactive mode renders the attempt count, delay, and reason instead of an unchanged `Thinking...` spinner.
- Added speculative background compaction caching at 70% context; generation is cache-only, normal compaction preserves later entries, rejects stale session identity, prevents overlap, and retains synchronous threshold/overflow fallback.
- Added `background_compaction_start`/`background_compaction_end` extension events with guaranteed terminal pairing, and a default-footer `background-compaction` status showing `compacting context` during active generation.
- Added a disposable real-process headless Pi test fixture built on RPC mode, with isolated state, typed raw commands, private faux-provider response control, persisted agent/mailbox waiters, shared-session creation/resume controls, a listener-registration barrier before `session_start`, and automatic cleanup; `RpcClient.send()`, `RpcCommandBody`, and `RpcClientOptions.nodeArgs` are now public for raw commands and preload instrumentation.
- Added completed `Thought for <duration>` rows between consecutive tool calls so model-turn latency remains visible after the next tool starts.
- Added `ctx.toolExecutionStartedAt` for extension tools that need the shared agent lifecycle start timestamp when work continues outside the foreground promise.
- Added durable detached Bash and Pyrun runners with independent payload ownership, diagnostic output artifacts, runtime-mailbox cancellation, and exact process-owner terminal transactions. Detach-eligible Bash launches through the durable runner, while Pyrun remains foreground until manual or automatic detachment creates exactly one durable runner-owned agent.
- Added pre-persistence durable tool execution metadata for detachable tools: Pyrun stores its application-owned `agentId` on the assistant tool call, reuses it during interrupted replay, and opens only `detached-jobs/<session>/<agentId>/launch.json` instead of scanning historical job manifests. Provider tool-call IDs remain separate for immediate call/result correlation.
- Added the public `runtime_mailbox` extension event for consuming validated durable protocol messages before prompt conversion; handled messages are delivered atomically, handler failures fail transport, and unhandled messages retain normal prompt delivery.
- AgentSession now injects a lazily constructed, session-current detached-job lifecycle controller into first-party Bash background-job options, preserving exact process ownership while avoiding stale session paths after switches.
- Added a shared detached-job lifecycle controller adapter covering identity allocation, diagnostic artifacts, coordinator process ownership, projection publication, and direct in-memory finalization for Bash/Pyrun callers.
- Added coordinator support for preallocated child IDs so detached runners can bind durable output artifacts before payload spawn without persisting lifecycle rows for foreground-only execution.
- Added an exact detached-job `finalize` repository transaction that validates in-memory identity, outcome, output metadata, and exact runner process identity, restricts settlement to running/cancelling jobs, and atomically commits terminal state and its delivery outbox with idempotent retry.
- Added a shared detached-job runner artifact contract with identity-bound directories and direct durable output paths; output files are retained as diagnostic artifacts, not lifecycle evidence.
- Added persistent session archiving with an Archived resume-picker scope, Ctrl+A selected-session archiving, `pi sessions archive --older-than <days>`, first-party `/archive` archiving of the current persisted session, and `/unarchive` clearing archive state only for the current persisted session without resuming, replacing, or switching transcripts.
- Added the resident Architect transcript to the global non-subagent archive metadata with `archived_at` set at startup; it remains outside Current Folder and All scopes while staying resumable from Archived.
- Added automatic `docs/local/memory.md` project-context loading from cwd ancestors after each directory's AGENTS/CLAUDE candidates; global agent directories do not load project memory, and `--no-context-files` disables it.
- Added a systemd-supervised `pi architect` Sol advisor with event-driven shared-session observation, durable `ask_architect` requests, targeted runtime-mailbox advice, and read-only Bubblewrap tool workers.
- Added `pi --supervisor` and `pi --architect` interactive resident consoles that attach to the running service, render its current branch and live events, submit prompts through the resident owner, and preserve the existing positional service commands.
- Added `pi.models.set(provider, model_id, thinking_level=None)` to Pyrun for switching the current Pi session model through the host bridge.
- Added GPT-5.6 Sol and GPT-5.6 Terra to the `openai-codex`, `openai-codex-gc`, and `openai-codex-team` model catalogs, and refreshed OpenRouter models with GPT-5.6 variants.
- Added built-in `channel_post` for the global SQLite-backed shared channel with per-main-session cursors and idle delivery.
- Added built-in `list_sessions` and `broadcast` tools with control-DB session health, sticky dead checks, and runtime mailbox delivery.
- Opened `control.sqlite` with multi-consumer WAL settings so concurrent Pi sessions can list/broadcast and write mailboxes without exclusive-lock failures.
- Added built-in `outline`, `symbol`, and `references` tools backed by the external `code-index` CLI.
- Added a built-in `ask_questions` tool for structured clarifying questions in interactive sessions.
- Added the first-party `browser-cli` tool with ordered `commands: string[][]` batches; it invokes an externally installed `browser-cli` executable sequentially, stops on failure or cancellation, and guides browser-agent routing and mapped broker login.
- Added `pi login <provider>` for running OAuth login flows from the CLI, including a `--browser-cli` option to open auth URLs through browser-cli.
- Added `/login openai-codex-gc` and `/login openai-codex-team` support for independently authenticating additional OpenAI Codex backends; OAuth account or workspace selection remains upstream.
- Added automatic same-model quota fallback between `openai`, custom `openai-secondary`, and the three Codex providers. API providers try the other API account before Codex; Codex providers try both API accounts before their existing Codex alternatives. Only authenticated providers with the same model qualify, each is attempted at most once per user turn, and switches do not rewrite global defaults. The resident Supervisor remains Codex-only. OpenAI's `credit_balance_exhausted` error also triggers rotation.
- Added a first-party `/usage` extension command for OpenAI Codex account usage and reset credits.
- Added current-provider `/usage` routing for `claude-bridge` through `claude-bridge:usage-request`, reporting the selected Claude account's subscription windows and reset times without switching accounts; `/usage reset` remains Codex-only.
- Added a first-party `web_search` tool for OpenAI Responses hosted web search.
- Added a generic Pyrun `pi.tools.call(name, params)` bridge for active Pi tools, with `pi.web_search(query)` as a convenience wrapper for `web_search`.
- Added an `externalEditor` settings.json override for Ctrl+G external editor commands, with default fallbacks to Notepad on Windows and `nano` elsewhere ([#6122](https://github.com/earendil-works/pi/issues/6122)).
- Added `pi.compact(...)` to Pyrun's Pi runtime bridge for triggering session compaction.
- Added `/tree` compaction-summary editing: plaintext summaries load directly, while OpenAI-native entries are materialized through one current provider/API-matching model call with no fallback; materialization is non-persistent, Escape/failure leaves the entry unchanged, and saving replaces native context with plaintext while preserving entry identity, leaf, and token/duration metadata.
- Added `pi.restart(...)` to Pyrun's Pi runtime bridge for restarting and resuming the current session.
- Added compaction duration tracking to compaction results and rendered compaction summaries.
- Added trusted repo-local `.codex/skills/` and `.claude/skills/` auto-discovery with canonical path deduplication.
- Added agent-type profile settings for child agents, including a fresh `browser` profile restricted to `tools: ["browser-cli"]` plus the existing `explore`, `implement`, `verifier`, `documentation-update`, and `reviewer` profiles; direct browser-cli use remains allowed while multi-step work can route to the browser child.
- Added core system-prompt delegation rules requiring `explore` agents for codebase research, recommending `documentation-update` agents for documentation-impacting changes, and requiring `verifier` agents before completion claims when `spawn_agent` is available.
- Added an agent switcher panel via `Alt+0` and `/agents` for viewing and selecting subagents.
- Added selected-child editor steering: ordinary text routes only to a selected direct child with a live
  transcript and steerable lifecycle, while slash commands and `!` shell commands remain on the main thread;
  rejected or invalid selected targets preserve the exact submitted editor text without main-thread fallback.
  Interactive input and `steer_agent` share `requestAgentSteering`. One authority transaction under
  `BEGIN IMMEDIATE` validates sender/parent/recipient ownership, the canonical recipient-listener PID,
  embedded `(pid, startTimeTicks)` identity, liveness, and lifecycle before allocating the message counter
  and constructing the canonical payload; it then persists routing metadata, runtime recipient, store
  reference, and lifecycle together. Rejected requests do not advance counters or mutate lifecycle/mailbox
  state. Coverage includes wrong sender/recipient, PID and start-time mismatch, dead recipient, invalid
  lifecycle, and steering a restored child through the current main session after restart.
- Added `Ctrl+B` backgrounding for running bash tool calls, moving detached commands into `/jobs` with direct log file references and `close_agent` support.
- Added `Ctrl+B` backgrounding for running Pyrun evaluations, moving detached evaluations into `/jobs` with direct log file references.
- Added automatic backgrounding after 120 seconds for detachable bash and Pyrun tool calls.
- Added public SDK exports for CLI-equivalent model and scoped-model resolution ([#6201](https://github.com/earendil-works/pi/issues/6201)).
- Added extension entry renderers for persisted display-only session entries that are rendered in interactive mode without being sent to the model context.
- Added `/continue` to continue the current transcript without adding a user message.
- Added `/effort`: without an argument, it opens a selector of thinking levels supported by the current model; `/effort <level>` sets a supported level directly.
- Added viewed-session `/model` and `/effort` targeting: the main session remains the target when main is viewed, while a viewed live subagent receives the change; completed, detached/background, missing, or otherwise non-live viewed agents are explicitly rejected without main-session fallback, and unrelated extension, tool, and event contexts remain session-local.
- Added a first-party `/safe` extension command for session-local tool-call restriction to `web_search` and `ask_questions`.
- Added `pi.registerToolGate()` for extension-enforced tool-call restrictions that run before approval policy shortcuts.
- Added a first-party Linux bubblewrap sandbox backend extension for routing file tools, bash, user bash, and default Pyrun runners through explicitly selected sandbox profiles.
- Added session-local `/sandbox` profiles with session > project > global precedence; session overrides are stored in control SQLite for the exact persisted session, support `/sandbox ... inherit`, survive restart/resume, and remain isolated from new sessions and forks.
- Added the systemd-deployed Resident Architect service: a 30-second, event-driven `openai-codex/gpt-5.6-sol` advisor with read-only control-SQLite observation and read-only bwrap file/shell/Pyrun workers.
- Added the public `bash_messages_committed` session event for observing idle or deferred bash messages after they enter session state.
- Added built-in `gemini-3.7-flash` availability for Google AI Studio and Google Vertex, with 1,048,576-token context, 65,536-token maximum output, current pricing, and low/medium/high thinking levels.
- Added a seven-day runtime OpenRouter model catalog cache under the XDG cache root, with additive bundled-first merging and `--refresh-models` for forced refreshes.
- Added cross-host agent messaging via `send_agent_message.toHost`, global shared-channel replication, `pi relay serve`, and an optional Supervisor SSH relay with bounded reconnect backoff. Persisted per-peer mailbox sequences prevent lost-ack replay after receiver deletion without receipts or tombstones; unknown local session targets now fail explicitly.
- Added read-only `--export-terminal <file-or-id> --export-columns <columns>` to render the current compaction-aware history (summary and retained/current active-branch messages, excluding the pre-compaction archive and discarded branches) as collapsed SGR-only ANSI text on stdout without provider/extension startup or session/settings writes. Unresolved session IDs exit `4`; other failures exit `1`. Existing HTML export and live history rendering are unchanged. See [terminal history export](docs/terminal-history-export.md).
- Added an interactive Supervisor session configured by `supervisor.sessionId` and optional `supervisor.host`. Typed requests and replies use the relay for remote sessions; requests fail explicitly without a configured session ID.
- Added Supervisor `inspect_session` for bounded local or remote session evidence, and Supervisor answers or escalation for `ask_questions`.
- Added a compact tag line to periodic-checks audit reports. Interactive chat shows a delivered report only as `[periodic-checks: <fact> · <fact> · …]`; the full report stays in the transcript and model context.
- Added `providers.<provider>.disabledModels` in `models.json`. Model IDs that match its globs are excluded from `/model`, `--list-models`, and pools. Explicit `--model` selection reports them as not found.

### Fixed

- Retaining skill metadata no longer keeps the full `SKILL.md` body in memory.
- Restoring a compacted session uses its known control DB working directory without searching older history. Sessions without that metadata still restore the correct working directory. The session picker no longer opens twice.
- `pi server` gives an open extension dialog to a client that attaches after the worker sent it. The `attach_session` snapshot has `pending_dialogs`: the `extension_ui_request` frames of the worker's open `select`, `confirm`, `input` and `editor` dialogs, oldest first, with their `secret` flag. Before, the server sent a dialog only to the clients attached at that moment, so an `ask_secret` prompt sent while pi-desktop showed another session, or before a reconnect, never appeared and its tool call stayed pending. A dialog leaves the list when the worker dismisses it, when a client answers it, or when the worker exits. Answers are not stored.
- `/reload` re-reads `models.json` and applies it to the session's current model, then clamps the thinking level to the new metadata. Before, the running session kept the model object it started with, so a `thinkingLevelMap` or `compat` change applied only after `/model` re-selection or a restart. A proxy Claude session at thinking `off` kept sending `thinking: { type: "disabled" }` after its entry gained `forceAdaptiveThinking` and `off: null`; it now moves to `low` and sends adaptive thinking with display `summarized`.
- `spawn_agent` with `host` set to the local host ID runs a local sub-agent (in `cwd`), as the remote tools do. Before, it started a hub worker on the same machine as a main session, so `pi server` `list_sessions` (and pi-desktop's sidebar) showed a child's explore consultation as a top-level session and again under its parent. A child on another host is no longer a main session on that machine either: `spawn_agent` sends `start_session` with the new field `parent: { hostId, sessionId, agentId }`, and the target starts the worker with `--subagent-of pi-host://<hostId>/<sessionId>/<agentId>`, so its session is a sub-agent (`is_subagent = 1`, that reference as `parent_session_path`). The target's `list_sessions` and `pi -r` no longer show it; it shows once, under its parent's agents. `start_session` with `resumeSessionId`, `attach_session`, `session_rpc`, `stop_session`, and the reopen after a server restart now find sub-agent sessions too.
- `pi server` `list_questions` no longer shows one `ask_questions` call twice when a Supervisor is configured. The RPC `questions` dialog of a call posted to the Supervisor carries `review: "supervisor"`, and the server lists that dialog with review `supervisor`, which clients do not show. The user sees the Supervisor store entry once the Supervisor escalates, and no entry while it reviews.
- `pi server` `list_questions` gives one `ask_questions` call exactly one question ID. A server session's call is listed only as its dialog (`<sessionId>:<dialogId>`); when the Supervisor escalates it, the session emits the new RPC event `extension_ui_update` (`review: "escalated"`) and the server publishes the dialog with review `escalated`. Its Supervisor store record is no longer listed. A TUI session marks its store record `inbox: true`, and only marked records are listed.
- A new agent or background job (e.g. a bash command moved to the background) now reaches agent-update subscribers when it appears: RPC clients get `agent_updated` at once instead of only at its next change, so they no longer show "Waiting for agents" with no agent listed.

- `pi server` uses far less CPU with many sub-agent sessions. Every 500 ms its session list read every session row and then discarded the sub-agents; it now reads only main sessions, through a new partial index. On a control database with 18,461 rows, a list went from 128 ms to 14 ms.
- `pi server --stdio` exits when its client goes away. Before, an update pushed to the closed stdout failed with EPIPE, and the orphaned connector stayed running and used a full CPU core.
- `pi server`: the session that runs another machine's remote `bash`, `pyrun_eval`, or `browser-cli` calls (`start_session` with `toolSession: true`) no longer appears in `list_sessions` (pi-desktop showed it as "Session <id>") and is not reopened after a server restart.
- `pi server` drops a question from `list_questions` when the session answers its dialog through `session_rpc` (`extension_ui_response`). It stayed pending, so clients offered it again and it had to be answered twice.
- In RPC mode (pi server workers, pi-desktop), a steering message now wakes a running `wait_agent`, as in the TUI. It waited until an agent finished or the 25-minute wait slice ended.
- A `pi server` restart (SIGTERM to each RPC worker) no longer kills running foreground `pyrun_eval` calls: the worker detaches running Bash and Pyrun calls before shutting down, so they finish and report to the reopened session instead of failing with "Pyrun runner exited before producing a result".
- `pi --resume` with non-terminal stdin now exits with an error suggesting `--session <id>` instead of showing a session picker that can never receive keys.
- `pi config` without a terminal (piped or redirected stdio) now exits with an error instead of writing escape codes into the pipe and waiting forever for keys.
- Remote `pyrun_eval` (`host`) keeps `session_id` ctx between calls: each call got its own remote session because the session key used the per-call tool-execution ID. Remote `browser-cli` failed with `invalid_cwd` when the caller's working directory did not exist on the target; it now starts in the target's home directory (`start_session` accepts `cwd: "~"`).
- `pi questions` without a terminal (piped or redirected stdio) now exits with an error pointing to `pi control questions list` instead of writing escape codes into the pipe and waiting forever for keys.
- Detached-job cleanup now removes job directories that no agent row owns and that have no foreground completion marker, 24 hours after their last write. Aborted foreground Pyrun and Bash calls, and runners killed by a `pi-server` restart, left such directories forever (357 on agent-server, the oldest from 2026-10-08).
- Child agents no longer get the system-prompt guidelines that tell them to spawn implement, verifier, documentation-update, or reviewer agents. A child may only spawn explore consultations, so following those guidelines always failed with "Child agents can only spawn explore consultations." (34 failed calls on agent-server in 6 hours).
- Remote `bash`, `pyrun_eval`, and `browser-cli` calls (`host`) reuse one remote session per agent, host and `cwd` instead of a new one per call. A `browser-cli` `open` in one call is now still there for the next call (it failed with "session '<key>' has no tab" and left the tab open), and Pyrun `session_id` ctx persists. Esc now aborts a running remote call and stops its remote session; the remote sessions stop when the local session ends.
- Fixed running Bash and Pyrun jobs dying when `pi-server.service` restarts: runners launched from a systemd user service now start in their own scope.
- `pi server` waits for a new RPC worker's first `get_state` as long as the worker runs, instead of 30 seconds. A worker that resumed a large session (900 MB) took longer to load, so `start_session` failed and a server restart did not reopen the session ("not reopening session …: RPC worker did not answer within 30 seconds").
- `pi server` reads RPC worker output with LF-only JSONL framing. It used Node `readline`, which also ends a line at U+2028/U+2029; JSON leaves these unescaped inside strings, so when a session's messages contained one, the `get_messages` response and events carrying it were dropped and every `attach_session` failed with "RPC worker did not answer within 30 seconds" while the worker kept running. The cross-host relay and the session list (`pi -r` message counts and first message) had the same split.

- Reading a JSONL line now takes time linear in its length: the RPC client, RPC input, and `pi server` frame readers rescanned the buffered line on every chunk, so a 50 MB attach snapshot took about 30 s to read (now under 0.3 s).

- `pi server` no longer crashes or fails `start_session` when `server-sessions.json` is not a valid list of owned sessions: it reports the file, reads it as empty, and rewrites it on the next change.

- `pi server` frames may be up to 64 MiB (was 1 MiB). Attaching to a long session sent a snapshot over 1 MiB, which closed the connection; on a spoke it broke the hub link every few seconds, so the machine kept going offline.

- `pi server` passes a dialog answer (`extension_ui_response`) to the worker with its dialog id, so `/delete` and other extension command dialogs work from pi-desktop; before, the id was replaced and the dialog never closed. `prompt`, `steer` and `follow_up` no longer fail after 30 seconds while such a dialog is open.

- `pi server` `list_sessions` lists ended sessions only when `pi -r` offers them, so sub-agent and empty sessions no longer fill pi-desktop's sidebar; entries carry `firstMessage` for unnamed sessions. The unnamed Supervisor session is listed as `Supervisor`. New `delete_session` deletes an ended session as `pi -r` does. New `rename_session` and `archive_session` rename a session and archive an ended one, as the `pi -r` selector does.
- `pi server` reports a pending question that ends without an answer (dismissed dialog, stopped worker) as `question_updated` with `state: "cancelled"`; before, the hub and clients kept it pending forever.
- `pi server` `list_sessions` lists ended sessions only when `pi -r` offers them, so sub-agent and empty sessions no longer fill pi-desktop's sidebar; entries carry `firstMessage` for unnamed sessions. The unnamed Supervisor session is listed as `Supervisor`. New `delete_session` deletes an ended session as `pi -r` does.
- Fixed the `/tree` selector hiding replies delivered as signed Anthropic narration as tool-only entries, so they could not be seen, searched or selected as a branch point in the default filter
- Fixed Pyrun `pi.messages.last()` returning no text for a reply delivered as signed Anthropic narration
- Fixed the `end_turn` rejection for a turn without a visible reply saying that all thinking is hidden; it now says private thinking, matching the guideline, because signed narration is shown to the user
- Fixed the Claude bridge dropping replies the user saw as signed Anthropic narration from another provider; they are now replayed as text
- Fixed `channel_post` marking unread shared-channel posts from other sessions as seen: posting advanced the sender's cursor past every earlier message, so a post that arrived since the last drain was never delivered
- Fixed the `end_turn` guideline telling the model that all thinking is hidden from the user. Signed narration arrives in a thinking block but is shown as the reply, so on replay the model concluded it had never answered and repeated the same reply on every continuation; the guideline now covers only private thinking
- Fixed goal reviews never returning `wait` while a session waited on its child agents: reviews now receive the running child agents as `activeAgents` (or `activeAgentsError` when the list cannot be read), so the Supervisor can verify the wait instead of rejecting it as an unsupported claim
- Fixed compaction and branch summaries dropping replies the user saw as signed Anthropic narration: the summarizer kept only text blocks, so a summary could miss every answer given through narration
- Fixed Supervisor session inspection omitting replies the user saw as signed Anthropic narration, so an inspected transcript tail could show no assistant replies at all
- Fixed `pi control last` and steered-agent completion details dropping replies delivered as signed Anthropic narration; `pi control last` kept showing an older reply instead
- Fixed `/run-plan <file>` telling the agent to check off the selected item in `PLAN.md` instead of the named plan file, so the item stayed unchecked and was submitted again
- Fixed Supervisor requests (goal review, approvals, `ask_supervisor`) failing with `the relay to the Supervisor on host <host> is not running` after this host's relay process exited. Sessions started the relay only at their own startup; a request to a Supervisor on another host now starts the configured relay again.
- Fixed `app.message.followUp` (Alt+Enter) ignoring an open autocomplete menu and queuing the half-typed text. It now applies the selected suggestion like Enter: a completed command name is queued, and other completions are inserted without queuing (port of upstream 27157503e)
- Fixed a busy shared control DB printing `SQLiteError: database is locked` stack traces over the interactive TUI from the runtime mailbox heartbeat and coordination polling. These periodic tasks now retry on their next tick and report only other errors.
- Fixed print, JSON, and RPC modes not reporting an invalid `models.json`, so a typo such as `"contextWindow": "32000"` showed up only as `Model "..." not found` or `No API key found`. `createAgentSessionServices()` now returns the error as a warning in `diagnostics` ([#12522](https://github.com/earendil-works/pi-mono/issues/12522))
- Fixed the running `!` command hint naming escape/ctrl+c as the cancel keys: it now names the interrupt key, since ctrl+c clears the editor and pressing it twice quits Pi ([#12517](https://github.com/earendil-works/pi-mono/issues/12517))
- Fixed `!` command output rebuilt from the session (after compaction, `/reload`, `/resume`, or `/tree`) always showing collapsed while ctrl+o was set to expanded ([#12426](https://github.com/earendil-works/pi-mono/issues/12426))
- A Pyrun evaluation moved to the background before it printed anything now creates its reported output log at once, so reading that path no longer fails with ENOENT
- Fixed unhighlighted parts of syntax-highlighted code (identifiers, operators, spaces) using the terminal foreground instead of the theme text color, which made tool previews hard to read when Pi and the terminal used contrasting themes
- Fixed compaction summarizing the current generic goal continuation reminder instead of omitting it like other goal reminders
- Fixed sessions with about 120k or more entries after the last compaction failing to build context with `RangeError: Maximum call stack size exceeded`
- Fixed removed scoped models and pools remaining selectable in `/model` autocomplete after registry refresh
- Fixed question notifications omitting the session name when an interactive SDK session has no main runtime provider
- Fixed bounded read pagination loading oversized text files into memory instead of selecting the requested lines
- Fixed multiline edits changing a line ending outside the matched text in mixed-ending files
- Fixed periodic checks rejecting a checklist whose frontmatter delimiter lines have trailing whitespace
- Fixed a model pool returning a non-retryable quota error when a member skipped for an earlier rate limit became free during failover
- Fixed the Bun build treating unindexed session roots as indexed, which hid existing sessions without metadata from resume lists
- Fixed an aborted or Supervisor-answered `ask_questions` request waiting until an earlier open question panel closed
- Fixed compaction summary retries ignoring the provider-requested retry delay after a transient failure
- Fixed the working status showing `Thinking...` after returning from a child view although the main session was already streaming
- Fixed durable Pyrun results showing older streamed console instead of the latest lines when the output artifact cap dropped progress records
- Main-session `end_turn` is rejected when no visible assistant text answers the latest user prompt, so a thinking-only turn can no longer end silently
- Fixed Claude Code subscription limit errors (for example the 5-hour window) being retried although the reset was hours away: the bridge now passes the reset delay so the retry cap stops retries
- Fixed durable foreground and restored Pyrun results dropping streamed console lines that the runner history cap or error result omitted
- Desktop notifications name the session that needs attention in their title (its current display name, or the cwd name and short session ID when unnamed)
- Fixed escalated `ask_questions` questions disappearing when the Supervisor session restarted: they now stay `escalated` in the store and their panels reopen on start.

- The Supervisor resolves a repository without remotes or a project mapping to its repository directory name from any subdirectory, instead of the subdirectory name
- `pi --refresh-models` retries an HTTP 408 Request Timeout from the model catalog instead of failing at once
- `--mode json`, `-p`, and RPC startup route legacy migration notices to stderr again, so the session header is the first stdout line
- `/approvals` and the sandbox selector report a refused save (for example project scope in an untrusted project) instead of crashing Pi
- `pi debug attach` evaluates non-ASCII input correctly when a UTF-8 character is split across socket reads
- The main status row shows `Waiting for command...` with elapsed time for a tool that started while a child transcript was selected, instead of `Thinking... 0s` after returning
- `RpcClient.start()` now rejects when the agent process is killed by a signal during startup, instead of resolving and failing on the first command
- `/usage deepseek` shows a DeepSeek balance reported only in CNY instead of `-`
- Model pools now honor the configured `retry.provider.maxRetryDelayMs` for compaction requests, so a rate limit within the cap no longer parks a member for the long quota cooldown
- A follow-up queued with Alt+Enter during compaction is now sent after an unknown slash command queued before it is rejected, instead of staying pending in the idle session
- `/tree` now applies the `/daybreak` selection saved on the selected branch instead of keeping the previous branch's Daybreak Blue setting
- `/tree` now applies the `/fast` mode saved on the selected branch instead of keeping the previous branch's Codex service tier
- `change_working_directory` no longer drops steering or follow-up messages queued during the relocated turn; they move to the relocated session and are delivered once
- Pressing Escape while a `/tree` native compaction summary load waits to retry a dropped connection now reports the load as cancelled instead of showing the earlier provider error
- A multiline `ask_questions` question no longer duplicates the tab bar after leaving the Submit tab; tab labels and the Submit summary render question text on one line
- `attach_session_agent` fails with an error naming the recorded model when the attached session recorded a model that is no longer available, instead of running on the supervisor model
- `attach_session_agent` with a session ID no longer attaches an indexed session whose transcript file was deleted; it reports the session as not found
- A rate-limited background compaction no longer starts the foreground compaction cooldown, so a later context overflow is still compacted and retried
- `ls` delegated to `rtk` no longer fails with the raw listing as its error when the listing exceeds the capture buffer; it applies the entry and byte limits to the captured lines
- Replies hidden by the duplicate-turn guard no longer reappear when the chat is rebuilt, for example after toggling Hide thinking in `/settings`
- `/run-plan` on a plan with no unchecked items now persists the cleared state, so `/reload` or a restart no longer restores the finished plan and submits items added later
- Pyrun results keep the full streamed console when the runner returns a capped per-write history or an error result without history, so early output and output before a serialization error are no longer lost
- `resume_session` and the `/resume` picker in interactive mode no longer exit Pi when the target session is open in another Pi process; the switch is rejected and the current session stays active
- `/reload` now activates the `outline`, `symbol` and `references` tools when `code-index` became available since startup, unless the user or profile disabled them
- `pi debug attach` now exits with status 1 when the live REPL rejects the attachment, such as on a session mismatch, instead of reporting success
- `list_sessions` and the session directory no longer mark a live `pi-rpc` session (started through `rpc-entry`) as dead and retire its listener on Linux
- The debug REPL decides on top-level `await` by parsing, so a runtime error that mentions `Unexpected reserved word` no longer runs the input twice, and `await expr;` with a trailing semicolon now works
- The 20-minute thinking deadline now restarts for each model request, so an `end_turn` continuation after a reply without tool calls no longer inherits the earlier request's deadline and gets aborted early
- An unknown slash command queued during compaction no longer drops the steering messages queued beside it and leaves them stuck in the queue; only that command is rejected
- Ctrl+P without another model in scope now says `No other model in scope; use /scoped-models to choose models to cycle` instead of `Only one model available` when several models are available
- Shift+Tab now cycles the thinking level of the viewed live child agent instead of changing the main session and the global default thinking level
- A goal completion pause no longer suppresses the end-of-run review of a replacement goal set later in the same run
- A goal completion review that pauses now cancels an earlier completion wait from the same run, so the stale wait no longer re-reviews and restarts work 55 minutes later
- `manage_goal set` no longer drops the current objective when an approved clause only starts with its text, such as `Fix login` and `Fix login timeout in Firefox`
- Fixed a `/tree` summarized navigation rejected during compaction clearing the compaction progress and cancel hint
- Fixed `/tree` reporting "Already at this point" for a prompt left selected while its response finished, instead of navigating to it
- Fixed turning off terminal progress in `/settings` during a running turn leaving the terminal progress indicator active and repeating after the turn ended
- Fixed a timed-out `wait_agent` call disappearing from the collapsed transcript; the timeout notice now stays visible because no agent report follows it
- Fixed rebuilding the transcript (for example toggling thinking) during a running tool hiding its partial output and leaving the old Bash card requesting renders every second after the command finished
- Fixed a `spawn_agent` call aborted while the child session was being built still starting the child and sending its assignment
- Fixed aborting a speculative background compaction from its start event still running the compaction hook and summary request
- Fixed Pyrun session proxies becoming zombie processes after a Pi restart; the proxy is no longer a child of Pi
- Fixed Pyrun guidance letting models pass a new descriptive `session_id` on one-off calls, each keeping a Python process for an hour
- Fixed every distinct Pyrun `session_id` starting its own proxy process (about 50 MB each); one proxy per Pi session now hosts all named Pythons
- Fixed `--session claude/<id>` imports mixing Claude Code subagent sidechain messages into the main conversation
- Fixed `list_agents` with `parentId: "main"` omitting sessions attached without a parent
- Fixed Wayland image paste inserting a stale X11 clipboard image when the Wayland clipboard holds no image (port of upstream caf6dfe73)
- Fixed clipboard text being pasted as an image when the X11 clipboard owner answers unadvertised image targets (port of upstream 8676a0dcd)
- Fixed the cross-host relay failing an import and dropping a not-running notice when two sender sessions sent messages with the same per-session ID to a stopped session
- Fixed one failing Supervisor reminder acknowledgement blocking other acknowledgements, due-task polling and release of dropped reminders
- Fixed `image_gen` reporting a timeout as the generic `Request was aborted` error
- Fixed `/sandbox` labelling Workspace Write as "Default/Workspace Write", although an unset profile runs tools unsandboxed
- Fixed `pi login --browser-cli` not opening the device verification URL for device-code logins such as GitHub Copilot
- Fixed a goal Supervisor `wait` with running agents re-reviewing after the 25-minute `wait_agent` slice timed out instead of at the 55-minute deadline
- Fixed a resident console replaced while its UI was still starting staying open until Ctrl+D, because its disconnect listener was registered after the connection closed
- Fixed the resident console hiding a reply that finished after the console attached mid-message
- Fixed the resident console client dropping a live event that arrived in the same socket read as the attach response, before the caller could register its event listener
- Fixed the resident console replacing a multibyte character split across socket reads with U+FFFD in snapshots, live events and prompts
- Fixed `after_tool_result` steering staying pending forever when the child turn ended without another tool result, which let the child complete without receiving it
- Fixed the Claude bridge resuming its Claude Code transcript after the session working directory changed, which lost the earlier conversation because the transcript lives under the old project directory
- Fixed `--worktree` with `--session` naming a new file starting the session in the original checkout instead of the worktree
- Fixed `set_session_name` in a forked or cloned session using the parent's copied naming revision, which refused to name the unnamed fork or overwrote a manual `/name` set in the fork
- Fixed a tool result renderer receiving the error fallback as `context.lastComponent` after it threw once, which kept the rest of that tool call on plain fallback output
- Fixed the default footer numbering an unpinned selected agent by its position among all agents, so after an earlier agent completed it showed `#2` for the agent that Alt+1 selects
- Fixed concurrent `/share` runs from different sessions uploading the same export, because every run wrote the fixed temp path `session.html`
- Fixed `/sandbox` marking Default/Workspace Write as current when no sandbox profile is set, although Pi then runs tools unsandboxed with full access
- Fixed Ctrl+C during Ctrl+R history search clearing the editor instead of cancelling the search and restoring the draft
- Fixed `/settings` → Hide thinking not updating the response that was still streaming; it now matches the thinking-toggle shortcut
- Fixed tool cards, `/tree`, the session picker and `pi config` abbreviating a path that only starts with the home directory name, e.g. showing `/home/alex-other` as `~-other`
- Fixed the `/fork` scroll indicator exceeding narrow terminal widths, which made the TUI stop with a line-width error
- Fixed the "Pi response complete" desktop notification being skipped, and a stale one left open, when the main session finished or restarted while a child agent transcript was selected
- Fixed `pi login --help` writing its usage to stderr; requested help now goes to stdout
- Fixed syntax highlighting of `Dockerfile` and `Makefile` when the path includes a directory (for example `read app/Dockerfile`)
- Fixed `/usage` reporting an OpenAI Codex account as not logged in when its OAuth token refresh failed; the row now shows the refresh error
- Fixed the removed `compaction.thresholdPercent` warning being skipped when the key appears after `/reload` or when a project becomes trusted
- Fixed `set_session_name` refusing to correct its own title after `/reload` or a restart
- Fixed a class-based extension tool's `prepareArguments` running without its instance as `this`
- Fixed the agents status widget truncating activity text one column early, leaving an extra space before the elapsed time
- Fixed child agents loading project resources such as `.pi/rules/` from a project the parent did not trust (for example under `--no-approve`); children in the parent's cwd now share its trust decision
- Fixed class-based extension tools losing a prototype `prepareArguments` hook, so legacy arguments failed validation instead of being normalized
- Fixed `attach_session_agent({ path })` running the attached agent in the session's initial cwd instead of its current cwd after that session changed directory
- Fixed `change_working_directory({ id })` adopting the referenced session's initial cwd instead of its current cwd after that session changed directory
- Fixed detached job cleanup deleting a recent output log below the 2 GiB cap when its directory had both a terminal job row and a foreground completion marker
- Fixed `/agents` labeling the main thread `current` while a child agent is the selected view
- Fixed `/agents` moving the highlight to a different agent when closed agents are shown or hidden
- Fixed the startup resource list shortening a path that only shares the home directory prefix, such as `/home/alex-work/AGENTS.md` shown as `~-work/AGENTS.md`
- Fixed `pi.callTool` (and Pyrun `pi.tools.call`) running the tool and its `tool_result` hook after a `tool_call` handler aborted the turn
- Fixed the model picker, scoped-model selector, and `/model` completion ranking another provider first for an exact `provider/id` query such as `openai/gpt-5.4`
- Fixed `ask_secret` browser provisioning crashing pi when `authsudo` is missing; it now reports a provisioning failure
- Fixed a full or unwritable temp directory crashing pi when bash or `!` output spilled to a temp file; the result now keeps the truncated tail and reports why the full output was not saved (port of upstream 943a99e3c)
- Fixed Wayland copies being dropped by clipboard managers that reject an inferred MIME type, by passing `-t text/plain` to `wl-copy` (port of upstream 2d8133085)
- Fixed restored sessions resuming a settled run whose last reply was cut off by the output limit inside a tool call
- Fixed Codex restriction recovery reporting a failed retry (`auto_retry_end` with no `auto_retry_start`) when its policy validation ended in an error
- Fixed the goal completion wait countdown replacing the rejected completion report in its Supervisor status block; the submitted report now stays visible
- Fixed a child agent that finished during the parent's running turn letting that turn's end replace the pending goal completion re-review, which lost the completion report
- Fixed `pi sessions archive` resetting a relocated session's working directory to the one in its transcript header, which made the archived session fail to reopen
- Fixed Claude bridge `/compact` cancelling instead of moving to the next account when Claude Code exits with an error after a quota rejection
- Fixed oversized extension tool output turning array or primitive `details` into an object that the tool renderer could not read
- Fixed a progress update sent by an extension tool after it returned overwriting the full-output file of its final result
- Fixed `pi update` reporting success for a git package whose earlier update moved to the new commit but failed to install its dependencies; an already-current checkout with a missing dependency now installs its dependencies again (port of upstream b06dc76fd)
- Fixed `ctx.ui.pasteToEditor()` and `ctx.ui.setEditorText()` not repainting the editor when called outside terminal input handling, such as after an `await` in a command handler (port of upstream [#12295](https://github.com/earendil-works/pi/issues/12295))
- `--model provider/id --api-key <key>` now uses the named provider instead of a gateway with stored credentials that lists `provider/id` as a raw model ID, which received the key
- A completed Bash card no longer shows a second, wrong duration (`Took 0.0s`) under its recorded elapsed time after the transcript is rebuilt
- `/import` of a session whose working directory no longer exists no longer leaves a stored copy when cancelled, or a second copy when continued in another directory
- `edit` no longer blocks the session for seconds to minutes on a small edit to a large file: restoring line endings copied untouched lines in quadratic time (over 80 s for one line of a 5.6 MB file)
- Provider and request headers now replace default provider attribution headers spelled in another case (`http-referer` over `HTTP-Referer`), instead of sending both values
- A `models.json` entry that sets only `apiKey` for a built-in provider now authenticates that provider's models instead of failing to load with `must specify "disabled", …`
- The first `/resume` list of an unindexed session directory now skips a transcript whose session header has no `id`, instead of failing with `NOT NULL constraint failed: session_metadata.id`
- `/copy` now includes signed public narration in the last assistant reply, and copies a reply that contains only narration
- Fixed `/reload` leaving the previous extension version's `pi.events` listeners active, so each reload added another copy of every handler
- A `models.json` model header override now replaces a provider header spelled in another case (`x-proxy-token` over `X-Proxy-Token`), instead of failing when the provider header's variable is unset or sending both
- Automatic compaction now waits the full provider cooldown for a compound hint such as `try again in 2m4s`, instead of retrying after only the minutes part
- A blocked Codex restriction recovery now tells the user to send a new request, as its spec requires, in every blocked case instead of only after the recovery budget was used
- Slash-command completion no longer offers a prompt template whose name a built-in command such as `/reload` takes, since submitting it runs the built-in
- `/usage reset` now redacts the access token from a failed reset request error, as the usage read already did
- `/usage reset` now reports a consumed reset credit when the follow-up usage read fails, instead of showing only the refresh error
- `grep` with a glob whose directory part starts with `#`, such as `#notes/*.ts`, now matches that directory instead of returning no matches
- The agents status widget no longer shows a broken character when a tool detail is cut at 160 characters inside an emoji
- A failed `browser-cli` batch now reports the output of the commands that succeeded before it, and ends with the failing command's stderr and exit code so they survive truncation of a large stdout
- Startup no longer repeats old changelog entries when the last seen version has a prerelease or build suffix such as `0.1.5-20261020.7`; a saved version without `major.minor.patch` is replaced by the installed version (upstream [#11703](https://github.com/earendil-works/pi/issues/11703))
- `pi update --self` works again when `PI_SKIP_VERSION_CHECK` is set; the variable now skips only the automatic version check (upstream [#6977](https://github.com/earendil-works/pi/issues/6977))
- `--session codex/<uuid>` now finds a Codex rollout whose `session_meta` lacks an ID by the UUID at the end of its file name
- Detached Bash and Pyrun output of an archived session now expires after 24 hours like other job output instead of being kept indefinitely
- `pi tools` and `pi extensions` report extension load errors on stderr instead of silently omitting the failed extension
- `/loop` no longer queues a second loop prompt when an interval passes while the previous loop turn waits for an automatic retry
- `pi control restart` no longer sends SIGHUP to a PID from a healthy session row when that process is no longer Pi
- With `--no-session`, `/fork` and `/clone` show the outgoing session to `session_shutdown` handlers instead of the replacement
- Print mode prints the answer before an `end_turn` response whose only text is whitespace instead of the whitespace
- `/reload` during a Supervisor due-task poll no longer delivers the same reminder twice
- Quitting a session before its first message no longer launches the claude-memory indexer for a transcript that was never written
- Extension tool results that exceed the text cap keep their image blocks instead of dropping them with the truncated text
- Daybreak Blue applies when a model pool serves the request from an eligible Codex member
- Codex fast mode adds its service tier when a model pool serves the request from a Codex member
- An approval reviewer that returns the mutated `event.input` as `updatedInput` runs the tool with its rewrite instead of empty arguments
- Claude bridge compaction uses its Claude Code summary again instead of discarding it and running the built-in summarizer through the bridge
- `pi -p` prints the answer when the model retries a rejected `end_turn` call instead of printing nothing
- `/hotkeys` lists the key that detaches a running tool to the background
- `/copy` on Wayland waits for `wl-copy` to exit and falls back to X11 tools or OSC 52 when it fails, instead of reporting success after spawning it
- A Pyrun runner that exits before reading a large request fails the evaluation instead of crashing Pi with an uncaught `EPIPE`
- claude-bash-hook review no longer crashes Pi with an uncaught `EPIPE` when the hook exits before reading a large command
- claude-memory enrichment no longer crashes Pi with an uncaught `EPIPE` when the helper exits before reading the prompt
- Automatic retry waits at least the provider-reported `retryAfterMs`, so a model pool retry reaches the member whose cooldown expires first
- The duplicate-turn guard compares signed public narration, so different narration-only replies are no longer treated as repeats
- `pi -p` prints the answer when the duplicate-turn guard leads to a textless `end_turn`
- `/usage reset` consumes the reset credit of the Codex account it read and confirmed, even if the model changes during the dialog
- A follow-up queued in `agent_end` runs `before_agent_start` and no longer reuses the previous run's system prompt
- Idle steering sends `before_agent_start` messages in the same request as the steered input in one-at-a-time steering mode
- Escape during compaction inside a running turn now cancels the compaction, as its hint says, instead of interrupting the turn and saving the summary anyway
- `/compact` during a turn no longer discards steering and follow-up messages queued before it; the resumed turn delivers them once
- `/multi-agent disabled` now also removes `set_agent_model` and its guidance from the model request
- `/archive`, `/delete`, and `/unarchive` before the first message now warn that the session is not persisted instead of quitting and failing to archive a transcript that does not exist yet
- Aborting a persisted Pyrun call while its named session proxy starts no longer runs the Python code afterwards
- A Pyrun evaluation whose Python process exits without a result now keeps its streamed console output in the failure instead of reporting only the exit code
- Expanded tool output no longer counts a final newline as an extra line, which hid one real line at the 100-line display cap
- `pi.agents.wait()` in Pyrun no longer marks shared-channel posts as read without delivering them; the session still receives them at its next checkpoint
- RPC mode no longer hangs when stdin closes during startup and an extension then opens another dialog; dialogs opened after stdin closes resolve as cancelled
- Relocating a resumed session whose transcript ends in an interrupted partial line no longer joins the next entry to that fragment, which lost the entry on reopen
- Fixed repeated `wait_agent` turns stacking `Thought for` lines with nothing between them, because the settled wait row is hidden
- Fixed a failed `/tree` summary write moving the session leaf, which made the next prompt reopen on the wrong branch
- Fixed a timed-out or cancelled Bash command leaving a SIGTERM-ignoring child running when the shell exited before the SIGKILL grace period ended
- Fixed extension `ctx.waitForIdle()` returning during automatic retry backoff, which let print mode exit before the retry ran
- Fixed JSON mode continuing model work while stdout is blocked, so queued JSONL grew without bound instead of pausing the run
- Fixed print and JSON modes exiting 0 without a stderr diagnostic when the model reply failed or was aborted and an extension command handled the final input
- Fixed nested Markdown skills in `.agents/skills` grouping folders, such as `.agents/skills/workflows/review.md`, not being discovered
- Fixed root Markdown files such as `README.md` and `AGENTS.md` in skill directories being reported as broken skills unless they declare valid skill frontmatter
- Fixed bash output showing only a trailing blank line, instead of the end of the preceding over-long line, when output exceeded the byte limit
- Fixed Ctrl+P model cycling selecting a scoped model that a model registry refresh had removed
- Fixed `--models` and `enabledModels` entries naming a model ID that contains glob characters (such as `vendor/sonnet[fast]`) expanding as a glob instead of selecting that exact model
- Fixed the host relay answering a remote session inspection request that expired in transit
- Fixed `/tree` branch summarization ignoring cancellation while a `session_before_tree` extension handler was still running, which then appended the extension summary and moved the leaf
- Fixed `/restart` and `restart_self` reapplying the original `--name` argument, which replaced a later session rename
- Fixed the Claude bridge dropping tool arguments named like `Object.prototype` members, such as `toString` or `constructor`
- Fixed the goal extension starting an idle Supervisor review, and possibly another turn, after a completion review paused the goal
- Fixed periodic checks rejecting a `periodic-checks.md` saved with a UTF-8 byte order mark as missing frontmatter
- Fixed `web_search` sending the request to a newly selected model with the previous model's credentials when the model changed during authentication
- Fixed `grep` reporting a match limit when the only further match was already shown in the last match's trailing context
- Fixed `grep` turning a backslash in a POSIX filename into a path separator, which misreported the path and dropped the file from `glob` matches
- Fixed print mode printing the previous prompt's answer when an extension command or `input` handler handles the final message without a model turn
- Fixed split-turn compaction deleting carried-forward summary text after a `<read-files>` or `<modified-files>` block quoted in the summary body
- Fixed pasted clipboard images in prompts queued during streaming (Enter steer or Alt+Enter follow-up) staying in the temp directory after the answer
- Fixed the `ask_questions` panel rendering a multiline option description across rows, which corrupted the choice list after cursor movement, and overflowing narrow terminals when Other opens
- Fixed RPC `steer` and `follow_up` queuing unknown slash commands as user messages and passing them to `input` handlers; they are now rejected like `prompt`
- Fixed `--session <id>` starting a new session with a new ID at the old path when the indexed transcript had been removed; the lookup now fails with the missing path
- Fixed relative `--session-dir` values such as `.` hiding sessions from `--session <id>` and `--resume`; session directories now resolve against the working directory
- Fixed model pools ending the turn on a later member's quota error when an earlier member's rate limit expired during failover; the pool error now stays retryable so the retry reaches the freed member
- Fixed `--worktree ''` silently starting in the original checkout and `--worktree feature/login` creating a nested checkout instead of a sibling; both names are now rejected at startup
- Fixed Pyrun `pi.agents.select(...)` switching the interactive TUI to a subagent view and redirecting `/model` and `/effort`; in interactive mode it now fails and only the user can switch the agent view
- Fixed slow detached Pyrun extension tests timing out under full-suite load because their completion wait matched the fixture payload duration.
- Fixed `list_sessions` reporting a completed `/goal` objective as the session's current goal.
- Fixed an explicit startup thinking level (`--thinking` or a `--model` `:level` suffix) not being saved to the session, so reopening it fell back to the default level.
- Fixed `--export-terminal` rejecting a session's original `.jsonl` path after archival replaced it with `.jsonl.zst`.
- Fixed a self-referencing `.md` symlink in a rules folder aborting rule loading instead of being skipped like other broken links.
- Fixed `/usage deepseek` showing a 1969 date for a Command Code monthly reset reported as epoch zero instead of `-`.
- Fixed HTML export dropping the `$` from the session cost and corrupting embedded syntax highlighting, because template substitution expanded `$$` and `$&` in the bundled scripts.
- Fixed idle shared-channel delivery stalling when the newest relayed message had expired before the cleanup sweep removed it.
- Fixed the scoped `/model` picker offering a model or pool that a `models.json` change removed from the registry, such as a pool whose last member became disabled.
- Fixed sandboxed `read` denying a registered user skill whose advertised path is inside the workspace but links to a file outside it.
- Fixed RPC mode exiting after an unrelated command completed while an extension command that requested shutdown still waited for a dialog reply.
- `RpcClient.promptAndWait()` handles event collection timeouts while awaiting the prompt response without an unhandled rejection, preserving prompt errors.
- `pi config` resizes its resource list to keep the highlighted item visible when the terminal height changes.
- Bash detach tests use the default auto-detach interval for foreground cases and wait for confirmed detachment before writing post-detach output.
- `/reload` completion help includes context files.
- `pi tools` and `/tools` align columns by terminal width and limit descriptions to 54 cells without splitting characters.
- The extension inventory shows full paths when distinct extensions would otherwise have the same scope, source, and label.
- The extension inventory aligns registration counts when a filename contains wide characters.
- A Bash command that exits while Pi is detaching it now completes the registered background job and retains its output.
- The default footer shows the same rounded session cost no matter when it renders between replies.
- Startup honors `--offline` when it is an option, without mistaking a system prompt value for an offline flag or an option separator.
- Markdown text such as a plain heading between two `---` rules is no longer stripped as YAML metadata.
- `--print` treats `tools`, `extensions`, and `login` as prompt text even when another option comes between `--print` and the prompt.
- `--mode` reports a missing value without consuming the next option or the `--` separator.
- A zero-byte `settings.json` now reports a parse error. Reload keeps the previous settings, and saves leave the invalid file unchanged.
- `read` reports the full file size in `details.truncation.totalBytes` when a bounded read stops inside an oversized first line.
- `read` counts blank lines toward the 2,000-line cap and gives the correct continuation offset when a page ends on a blank line.
- `edit` keeps untouched line endings between separate replacement ranges, even when a replacement creates a repeated line in a file with mixed LF and CRLF.
- `find` preserves literal trailing backslashes in POSIX filenames instead of returning them as directory paths.
- Fixed `set_session_name` overwriting manual renames or clears persisted by another process, including renames that repeat the tool's title. The tool can correct only the name revision it last wrote. Extension API calls to `pi.setSessionName(name)` remain unconditional unless an expected revision is supplied.
- Fixed `--mode json` truncating queued JSONL on shutdown. The first signal lets session disposal finish and drains stdout before exit, preserving exit code 143 for `SIGTERM`. A second signal exits immediately, even if the reader is not consuming stdout, and can truncate output. The JSON schema is unchanged.
- Fixed foreground runner-owned Bash calls sometimes omitting the final bytes written before process completion. The call now reads any remaining output after the completion marker before it reports the exit status.
- Fixed a false missing-result error when a foreground Bash runner publishes a valid completion record as it exits. The call now returns the final output and exit status; an exit without a completion record still reports an error.
- Aborting a foreground Bash tool call now stops the shell and its process group instead of stopping only the supervising runner. Foreground teardown leaves already detached Bash jobs running.
- Fixed `/delete` so a late child agent notification no longer recreates the parent transcript after deletion.
- Offline relay tests keep simulated remote identities distinct from the test runner's hostname so the same tests pass on `agent-server`. Production routing behavior is unchanged.
- The modal editor extension example tests now resolve the workspace’s public source entry point without a prebuilt coding-agent `dist` directory.
- Context files and project memory in a directory Pi cannot search now produce a warning instead of being skipped silently; only missing candidates stay silent.
- `/compact` no longer summarizes an empty conversation when the only history before the kept messages is a hidden `!!` command; it reports nothing to compact.
- The first launch that migrates a legacy `prompt-history.json` shows the trimmed, deduplicated entries it stored, instead of the raw legacy list with duplicates.
- Escape cancels Ctrl+R prompt history search in the interactive editor and restores the draft, instead of running the app Escape handler while the search stays open.
- `--model` with a raw model ID that starts with a known provider name (for example `openai/gpt-4o:extended`) applies the same provider ambiguity rules as other exact IDs: it picks the only authenticated provider or reports the ambiguity instead of taking the first catalog match.
- Model scope globs such as `ollama/qwen*:high` first match the full pattern, so a literal `:high` tag in a model ID is no longer taken as a thinking level for every matching model.
- `SessionManager.forkFrom()` with a fork point that a later compaction retains copies the whole path, including the entries before the compaction cutoff, instead of starting at the first kept entry.
- `/scoped-models` no longer closes on a hard-coded Ctrl+C: `app.clear` empties a non-empty search and only the configured `tui.select.cancel` keys close the selector.
- The read tool takes whole-line `offset`/`limit` values, so a fractional limit no longer yields a fractional continuation offset, and its long-line bash fallback names the resolved file (after `@`/`~`), quoted when needed.
- The default footer redraws when an agent lifecycle change alters its agent counts, instead of showing a stale count until another full render.
- The agents status widget clears a finished row that expires before its first refresh tick, such as one restored on session start.
- RPC mode continues an interrupted session after an extension command calls `ctx.switchSession()`, as the `switch_session` command and interactive mode already do.
- `--worktree` creates from `refs/remotes/origin/main` (or `master`) so a local branch named `origin/main` cannot replace the remote base, no longer reuses a registered worktree whose directory was deleted, and keeps trailing whitespace in the repository root path.
- `--refresh-models` retries a connection that drops while reading the OpenRouter catalog body, like other transient network failures.
- Threshold compaction after a zero-usage reply no longer skips the check when the kept usage predates the latest compaction; it estimates the rebuilt context from content, so a large tool result still compacts before the next request.
- `--session-id` rejects IDs ending in `.jsonl` or `.jsonl.zst`; `--session` reads those as transcript paths, so the printed resume command could not reopen such a session.
- The claude-memory session-end extension logs a missing or non-executable indexer to `pi-index.log` before quit, instead of losing the asynchronous spawn error when Pi exits.
- A `SIGHUP` restart (including `pi control restart`) now persists a `self_restart` notice so an interrupted turn continues, and every process restart emits `session_start` with reason `restart` and `previousSessionFile` instead of `startup`.
- Edit diffs highlight a spacing change between words and a tab replaced by spaces; only a change at the start of the text keeps its leading whitespace unhighlighted.
- The `edit` tool's `details.patch` is generated from the stored and written file bytes, so it applies to files with CRLF or mixed line endings.
- Resuming an interrupted bridge-enabled `pyrun_eval` call no longer fails with an artifact collision when the context usage, branch or model changed since launch.
- `/fork` message position lines no longer exceed the terminal width.
- The `/login` prompt hint shows the `tui.input.submit` key that actually submits the value, instead of `tui.select.confirm`.
- Moving the search cursor with Left/Right in the model selector and `pi config` resource selector no longer resets the highlighted row.
- A message `tools`, `extensions` or `login` after an `@file` argument (for example `pi -p @notes.md tools`) is now sent as a prompt instead of running the command.
- `--export-terminal` passed as the value of another option (for example `--system-prompt --export-terminal`) no longer starts a terminal export.
- `--worktree` now resolves relative `@file` arguments in the selected worktree instead of the launch directory.
- The `ask_questions` tab bar keeps the active tab (including Submit) visible in a narrow terminal by hiding earlier tabs behind `…`.
- The footer for a selected child agent no longer shows the pre-compaction context usage right after the child compacts; it uses the same compaction-aware estimate as the main session.
- A `models.json` model header override no longer fails the request when the provider header it replaces references an unset environment variable.
- `models.json` model overrides of OpenRouter routing now merge object-valued preferences (`sort`, `preferred_min_throughput`, `preferred_max_latency`) with the provider's values field by field, as `max_price` already did, instead of replacing them.
- RPC mode no longer hangs when stdin closes while a `session_start` dialog waits for a reply; the dialog is cancelled and the orderly shutdown runs.
- Branch summaries (`/tree`) keep their file lists when no message fits the history budget, and order a compaction's file lists before the reads it kept verbatim, so a newer read no longer drops out of the 100-path cap.
- Fixed Supervisor reminder delivery stopping for good after a check failed while its session was stopping; the failure was reported through the stale extension context, which raised an unhandled rejection and failed every later check.
- `/scoped-models` ignores scoped models that are no longer available (for example after `/logout`); before, a hidden model blocked Alt+Up/Alt+Down at its position and could make Save clear the saved scope.
- The footer picks up branch switches in a linked worktree of a reftable repository; it now watches the worktree's own reftable directory as well as the common one.
- Toggling a warning in `/settings` no longer drops other `warnings` keys from `settings.json`, including keys edited on disk while Pi runs.
- The `grep` tool limits `./*.ts` (and `!./*.ts`) globs to the search directory's top level, and matches brace globs after a fixed directory such as `pkg/{src/*.ts,test/*.js}`.
- Edit diffs in the TUI show whitespace-only changes; the removed line no longer shows the new line's spacing.
- The `edit` tool's returned patch keeps a file's UTF-8 BOM, so it applies to the original file when the first line changes.
- Cancelling the `/tree` summary prompt reopens the tree with the filter selected in the picker, so the chosen entry stays selected.
- `/share` says the GitHub CLI is not installed when `gh` is missing, instead of telling the user to run `gh auth login`.
- The expanded `read` card counts a retained empty line in its truncation footer, matching the `Showing lines` notice.
- The `bash` tool shows a retained trailing blank line with its truncation notice instead of `(no output)`.
- Opening a resident Architect or Supervisor session through a symlinked agent directory no longer deletes its live transcript; the live listener's directory is compared by filesystem identity.
- `pi extensions` and `/extensions` label directory extensions as `<dir>/index.ts`, so two directory extensions no longer print identical rows.
- `/fast` now works on custom Responses API providers such as a CLIProxyAPI `proxy` relay, which forwards `service_tier` to Codex; previously it rejected them as non-Codex providers.
- The session picker clears its rows while a newly selected scope loads, so a quick delete or Enter cannot act on a session from the previous scope
- A goal completion re-review that says continue no longer starts work on a paused goal, and counts the continuation turn it sends
- `pi --mode json` keeps writing events while the session shuts down, so entries appended by `session_shutdown` handlers reach stdout
- `pi -p` warns and exits 1 when the model reaches its output limit before writing any visible text, instead of exiting 0 with empty output
- `wait_agent` reports a child or detached job whose completion was committed before the wait started, instead of returning an empty result
- The main-session thinking timer now starts when a model request begins while a child agent view is selected
- A durable `pyrun_eval` moved to the background now returns its job handle at once, even while a Pi bridge request inside it (such as a blocking `ask_questions`) waits for an answer
- The agents status widget keeps the right-aligned elapsed time in a narrow terminal by shortening the name and kind columns
- `/effort ultra` on a viewed child no longer turns on proactive delegation in the main session, and `/multi-agent disabled` lowers the main session's ultra level instead of a viewed child's
- The cross-host relay drops a direct message that expired in transit and acknowledges it, instead of closing the connection and holding later mail
- `attach_session_agent` rejects a `path` with no transcript instead of attaching a new empty session under a fresh ID
- `/restart` during a turn started by a custom message, such as a `/loop` prompt, now continues that turn after the restart instead of leaving it unanswered
- The session picker refuses to archive the active session; archiving it split the live transcript and a later restore discarded its earlier history
- Interrupting a turn now closes its blocking `ask_questions` panel as cancelled; the panel kept keyboard focus after the abort
- `/usage deepseek` shows an OpenRouter key limit in the day, week or month column named by its `limit_reset`, instead of always as weekly
- Periodic checks report a failed Git project-root check (for example a broken `.git/config`) and skip that audit, instead of treating the repository as a non-Git directory and dispatching
- Editing a compaction summary discards a pending or ready speculative background compaction, which had merged the old summary and could replace the edit
- `Thought for <duration>` now also appears before a tool row when the assistant streamed text before its first tool call
- Fixed `--architect`, `--export-terminal`/`--export-columns` and `--offline` being honored after the `--` end-of-options delimiter, where they are prompt text
- `pi tools` and `/tools` keep a multi-line tool description on its table row instead of printing the extra lines unlabelled
- `--export-terminal codex/local.jsonl` exports an existing saved transcript at that relative path instead of rejecting it as an external session alias.
- `--session codex/<id>` or `claude/<id>` no longer deletes the Pi-only messages of an earlier import that was archived. Previously, the importer saw no plain `.jsonl` file and wrote a fresh import; restoring then kept the new copy and removed the archive.
- `pi -p`, `--mode json` and RPC output no longer replace an emoji or other non-BMP character with two `U+FFFD` when it falls on a 1024-character stdout chunk boundary.
- `agent_viewer` traces no longer show an `end_turn` that an attached session recorded before it was attached as a `child_end_turn` of the new agent.
- `/run-plan` keeps running after a restart or resume of a compacted session. Previously, the active plan was saved before the latest compaction's kept messages, the reopened session did not see it, and the plan stopped after the current item.
- Reopening a compacted session keeps `/multi-agent disabled`, `/fast` and Daybreak selections saved before the latest compaction's kept messages. Previously, the restore read only the loaded slice of the branch: multi-agent tools and the delegation policy came back, and fast and Daybreak modes fell back to their defaults.
- A shared-channel post older than 24 hours is no longer delivered to an idle session in the window before the periodic cleanup deletes it.
- Resume lists and `--session <id>` lookup no longer miss sessions written before the control-DB session index had any rows. Previously, once any session was indexed (for example a new session in one project), sessions from other projects were not found until their transcripts were opened again. The first list for a session directory now indexes every transcript under it once.
- An `auth.json` credential that resolves to no API key (for example `$VAR` with `VAR` unset) is now an auth error; before, the request was sent without a key, and a model pool tried that member instead of failing over to the next
- `/export <file>.jsonl` writes the whole current branch of a reopened compacted session; before, it wrote only the active slice loaded in memory and dropped the history before the compaction's first kept entry
- `/usage openai` reads the clock once for platform spend, so a costs request that crosses midnight UTC no longer reports $0.00 for today beside the previous month's total
- `/usage` shows `-` instead of `1969-12-31 18:00` for an ISO reset timestamp at epoch zero (OpenRouter `effective_budget.resets_at`, OpenCode Go, Open Grove)
- `/usage openai` keeps the account email on the OpenAI API platform spend row when the costs request fails; before, the error row showed only the provider ID
- A cancelled blocking `ask_questions` call now tells the model the answers given before Escape; before, they were kept only in the tool details, which providers do not receive
- The agents status widget orders finished agents by most recent update as one group; before, an older failed or aborted agent outranked a newer completed one and could push it behind `+N more`
- Speculative background compaction starts before the next provider request when a tool result pushes context past `compaction.backgroundStartTokens`; before, it started only after that request returned, because the start check used the preceding assistant usage
- `/scoped-models` keeps each model's thinking level (`provider/id:high`) when toggling, reordering, or saving; before, any change rebuilt the scope from bare IDs, so model cycling and the saved `enabledModels` lost per-model effort
- Print and JSON modes exit nonzero and report the provider error when an extension appends a custom message after a failed turn; before, the trailing message hid the error and the process exited 0
- Project-memory discovery no longer reads `<agentDir>/docs/local/memory.md` through a project symlink before excluding it; an unreadable global memory file no longer prints a read warning
- Slash-command completion follows dispatch: it offers suffixed extension commands (`/name:1`, `/name:2`) that share a built-in name, and a prompt template no longer hides the argument completions of a same-name extension command that runs instead
- An extension command whose arguments start on a new line (`/cmd` Shift+Enter `args`) runs immediately during compaction; before, interactive mode split the name only at a space, so it was queued and then failed delivery as a steer
- `--refresh-models` drops OpenRouter entries the cache reader rejects (for example an empty model ID); before, it could report success and replace a good cache with one that startup ignored
- `/tree` re-arms idle compaction for the selected branch; before, the previous branch's timer fired, was rejected as stale, and the selected branch was never compacted
- `resume_session` rejects a path that is a symlink to the current session's transcript instead of reopening the current session
- `pi -w <name>` reuses an existing worktree whose path ends in whitespace instead of failing to create it again
- A shared-channel post delivered to an idle session advances the read cursor when its turn starts, so `wait_agent({})` in that turn no longer returns the same post again
- Date-bounded session history search no longer repeats a page when a new match (such as the message asking for the next page) is appended between pages
- Restoring disabled multi-agent mode on session start or `/tree` now shows effort `max` instead of `ultra`, which implies proactive delegation
- `find` with a `./`-prefixed pattern such as `./*.ts` matches only at the search root instead of in every subdirectory
- `ls` no longer reports "entries limit reached" when the only entries past the limit cannot be listed, such as dangling symlinks
- A goal completion review that the Supervisor answers with `wait` keeps its scheduled re-review and completion report when the turn ends; the turn end no longer starts an idle review that replaced it
- `set_session_name` no longer renames a session after the user set the tool's own title with `/name`; any manual name change now takes the name out of the tool's control
- A repeated compaction that splits a turn kept by the previous one no longer carries the previous `<read-files>`/`<modified-files>` block into the summary next to the new one
- Compaction file lists keep files read after a `/tree` branch summary as the most recent ones; the summary's older paths were treated as newer and could push the latest reads out of the 100-path cap
- The `ask_questions` panel truncates its tab bar, help line and Submit status to the terminal width, so a narrow terminal no longer crashes the render with a line-width error
- The `/resume` Archived scope keeps recent ordering instead of moving named sessions first, as the startup picker already did
- Bash output (tool and user `!` commands) no longer corrupts a UTF-8 character on stdout into replacement characters when stderr writes between its bytes; each stream is now passed on at character boundaries
- A Bash command killed by a signal in a session with background jobs now reports `128 + signal number` (143 for SIGTERM) instead of exit code 1, as it already did without background jobs
- Threshold auto-compaction now runs when the provider reports no token usage, using the message-size estimate; before, a session on such a provider never compacted at the threshold (port of upstream 4495469a5, [#8328](https://github.com/earendil-works/pi/issues/8328))
- `grep` globs now treat a leading `./` as the search directory (`./src/*.ts` found nothing before), and `!` exclusions with a directory part such as `!src/**` now exclude those files; ripgrep matched them against its own cwd, so they never applied
- Image resizes now wait for the previous resize worker to stop before starting the next one; the overlap aborted pi on macOS with Node 24 (port of upstream 1f7c685b8, [#10695](https://github.com/earendil-works/pi/issues/10695))
- `ctx.relocate` and `ctx.relocateAfterToolResult` are now absent in direct `createAgentSession()` sessions, as documented, instead of present and throwing when called; `change_working_directory` now fails at once there instead of after its result
- An extension whose factory throws no longer leaves its `pi.events.on()` listeners on the shared event bus
- RPC mode now reads `extension_ui_response` replies while `session_start` handlers run, so a dialog opened during startup gets the client's answer instead of timing out; other commands sent during startup run after it completes
- `bash` no longer reports truncation and writes a full-output file when only the final newline is over the byte limit; it now counts bytes like the shared truncation helper
- Compaction and branch summaries keep the 100 most recently modified files: an edit no longer drops out in favor of older `write` paths, which were ranked as newer
- `/tree` on a reopened compacted session no longer drops the earlier conversation when you select an entry that compaction kept: the summarized ancestors are now loaded, as for entries outside the loaded slice
- `edit` no longer changes the wrong text when one edit in a batch needs fuzzy (whitespace or Unicode) matching: an exact edit was searched again in the normalized file, where it could match another line. Exact edits now apply where they matched; an exact and a fuzzy edit on the same line are rejected with a request to merge them
- `edit` fuzzy matching no longer fails with "different line count" when the file ends in a whitespace-only line without a newline
- HTML export no longer shows a custom tool's result from another branch under a tool call whose result is not on the displayed path
- `wait_agent` no longer takes a child's pending lifecycle notice (for example `Worker is waiting for input.`) as ordinary mail. The coordination filter read a parsed mailbox message as if it were the stored payload, so the notice's thread was missing and only JSON terminal notices were recognized
- `wait_agent` now returns and consumes the pending notification of an aborted child (`Worker failed.`). The notice is recorded as failed, and the wait required it to match the agent's `aborted` lifecycle exactly, so it stayed pending
- `--model <id>:<thinking>` (for example `gpt-5.6-sol:high`) now follows the same provider rules as `--model <id>`: when several authenticated providers serve the ID it asks for `--provider` or `provider/model` instead of silently choosing one
- The Claude bridge keeps text, thinking and signature content that a stream sends in `content_block_start`; it kept only the deltas
- The Supervisor no longer gets an llm-tasks reminder two or more times when the reminder is queued during a model attempt that fails and is retried. It released the queued reminder at the failed attempt's `agent_end`, so the next poll sent it again; it now settles reminders when the run settles
- A detached Pyrun runner now exits when its evaluation ends while a `pi.*` bridge request is still unanswered. Before, it polled for the answer forever; one runner whose answer was lost in a Pi restart stayed alive for 25 days
- `/run-plan` no longer submits a plan item twice when the first attempt fails with a retryable provider error. It now waits for the run to settle (after automatic retries) before it submits the next item
- When the Supervisor model request fails, the Supervisor answer now gives the provider error (for example, no credits remaining). Before, it said only "Supervisor turn ended without a supervisor_response call"
- The `/tree` search now accepts keys that tmux sends as modifyOtherKeys sequences, such as shift+space and capital letters; they were dropped
- Compaction no longer fails on one transient provider error such as `ECONNRESET`: the summary request is sent again up to three times with backoff (manual, idle, threshold, overflow and background compaction)
- Session listing now finds sessions in symlinked project directories under the sessions root (port of upstream da66636cc, [#7497](https://github.com/earendil-works/pi-mono/issues/7497))
- A directory named like a context file (for example `AGENTS.md/`) no longer produces an EISDIR warning or hides the `CLAUDE.md` fallback (port of upstream 58c0bc2fb, [#7106](https://github.com/earendil-works/pi-mono/issues/7106))
- Background compaction now tries again 60 seconds after a transient provider failure such as "Our servers are currently overloaded". One failure stopped background compaction until the compaction threshold, which then ran a blocking foreground compaction
- Tree navigation now rejects while a response streams: `/tree`, RPC `navigate_tree`, or `ctx.navigateTree()` moved the leaf under the running turn, so its reply landed on the target branch. Interactive `/tree` stops the response once you confirm the navigation (port of upstream cefa40ed8, [#7022](https://github.com/earendil-works/pi-mono/issues/7022))
- A Supervisor restart no longer fails goal reviews, approvals, and `ask_supervisor` requests with "the Supervisor session ... is not running". The request stays queued and fails only when the Supervisor does not answer within three minutes. A failed goal review waited 55 minutes before the next review
- Compaction and branch summaries now keep only the 100 most recently used paths in each of `<read-files>` and `<modified-files>`. The lists were carried forward from summary to summary without limit: one long session carried 6,800 paths, about 155k tokens, so compaction could not bring its context below about 36% of a 1M window
- A settings file that still sets the removed `compaction.thresholdPercent` now reports a startup warning. The key was ignored without notice, so sessions on such a config had no configured compaction threshold and compacted only near the context limit; set `compaction.thresholdTokens` instead
- Fixed compaction cancellation: `abortCompaction()` from a `compaction_start` listener now stops auto-compaction before any summarization request, an abort during auto-compaction summarization reports `aborted` instead of "Auto-compaction failed", and cancellation is decided by the abort signal instead of the error text (port of upstream de2de549b, [#9777](https://github.com/earendil-works/pi-mono/issues/9777))
- `before_agent_start` now runs for every run start, not only for user prompts. Runs started by `pi.sendMessage(..., { triggerTurn: true })`, idle steering and continuations (for example after a restart) used to skip it. The first such run in a process then used the base system prompt without extension additions, such as the goal block, the Supervisor request policy, the effort policy and the bwrap sandbox line. Later ones reused the additions of the previous user prompt. `event.prompt` is empty for runs that no user prompt started.
- The find tool no longer starts `fd` when the call was aborted during its `.git` lookup. Before, `fd` ran to completion and nothing read its output (port of upstream a07f25129, [#11974](https://github.com/earendil-works/pi-mono/issues/11974)).
- Branch summaries can now use up to 4096 output tokens, limited by the model's maximum. Before, the cap was 2048 tokens, which cut off ordinary summaries, and such a cut-off summary is now rejected (port of upstream e44d75c20, [#8845](https://github.com/earendil-works/pi-mono/issues/8845)).
- Extension custom messages sent with `triggerTurn: false` while the agent runs are now appended after the turn's tool results. Before, they could land between an assistant tool call and its result, and providers that validate message order rejected the replayed history (port of upstream 240eb29c4, [#8537](https://github.com/earendil-works/pi-mono/issues/8537)).
- A prompt sent while tree navigation summarizes the old branch now waits for the navigation and runs on the new branch. Before, it ran on the old branch, and the navigation then dropped the exchange from the new context and from the branch summary. `session_tree` handlers can still prompt (port of upstream 8a3e163b0, [#9154](https://github.com/earendil-works/pi-mono/issues/9154)).
- `navigateTree` now rejects navigation while compaction or another tree navigation runs. Before, a compaction prepared on the old branch was attached under the navigation target, and the summary replaced the new branch's context. The interactive tree selector, RPC `navigate_tree` and extension `ctx.navigateTree` all reached this path, and idle compaction made the race more likely (port of upstream e687434a6, [#9178](https://github.com/earendil-works/pi-mono/issues/9178)).
- `AgentSession.steer()` and `followUp()` now run extension `input` handlers, as `prompt()` does. RPC `steer`/`follow_up` and messages queued during compaction skipped them before. Because of this, the goal extension did not record those messages as user evidence and did not clear pending goal schedules. RPC messages now report source `rpc` (port of upstream faa9863cb, [#8718](https://github.com/earendil-works/pi-mono/issues/8718)).
- A bash timeout that hits after the shell already exited, while background processes still write to its output, now also reports the shell's exit code and run time. Before, it reported only a timeout, and models retried with a longer timeout (port of upstream 06aa6563e, [#11613](https://github.com/earendil-works/pi-mono/issues/11613)).
- Compaction, split-turn and branch summaries that stop at the token cap (`length`) now fail instead of being saved as complete summaries with partial text (port of upstream 97fa14e39, [#7048](https://github.com/earendil-works/pi-mono/issues/7048)). The agent-core harness copies get the same check.
- Prompt templates now substitute `${@:-default}` and `${ARGUMENTS:-default}` (all arguments, or the default when none are given) instead of leaving them as literal text (port of upstream 64f83c85d, [#6695](https://github.com/earendil-works/pi-mono/issues/6695)).
- The Supervisor session no longer fails a request with "Supervisor turn ended without a supervisor_response call" when its first attempt hits a retryable provider error. It waited for `agent_end`, which fires before the automatic retry. It now waits for the new `agent_settled` extension event, so the retry's response is returned and the next request is not started while the retry is pending.
- `RpcClient.waitForIdle()`, `collectEvents()` and `promptAndWait()` now resolve on `agent_settled` instead of the first `agent_end`, so they no longer return the failed attempt while an automatic retry, compaction or queued continuation is still running. Their events are typed as `AgentSessionEvent` (port of upstream e9fa5a68a, [#6363](https://github.com/earendil-works/pi-mono/issues/6363)).
- A Supervisor `escalate` reply that arrives after the user answered the question in the local panel is no longer delivered to the model as a stray `supervisor_response` message. Late Supervisor answers, and late escalations of questions not answered locally (for example after a restart), are still delivered.
- Fixed answers to a nonblocking `ask_questions` call never appearing in the TUI when `hideCoordinationMessages` is on: the inbox reply was hidden as a coordination message. Answers to the session's own questions now always show, as `User answered questions:` (or `Supervisor answered questions:`) followed by each question and answer, without the mailbox envelope or request ID.
- Fixed a steered child agent whose turn failed being recorded with only `Runtime mailbox steering turn failed`; the agent's error now carries the provider error that ended the turn.
- Fixed child agents failing on a retryable provider error, such as `WebSocket closed 1000`, when their prompt was queued behind a running turn: the dispatcher read the result as soon as the agent went idle, before the session's automatic retry ran, and the retry was dropped. Child turns now wait until the whole dispatch settles.
- Fixed detached-job artifact cleanup failing with `Detached artifact cleanup failed: ENOENT ... lstat '/proc/<pid>'`, and Pyrun process-group termination throwing the same error, when a process exited while `/proc` was being listed. Both now list `/proc` by name.
- Fixed an exception thrown by an extension's `pi.events` handler being printed with `console.error` over the interactive TUI. It is now reported like other extension errors, and dropped once the session that registered the handler is replaced (ported from upstream #12233).
- Fixed named Pyrun sessions keeping their proxy and Python process for the life of the Pi process: a restart keeps the process ID, so every `session_id` an agent used stayed alive, and agent-server ran out of memory with 588 proxies. A proxy now also exits after an hour without an evaluation (`PI_PYRUN_SESSION_IDLE_MS` overrides the hour)
- Fixed `find` path patterns matching nested directories of the same name: `src/*.ts` also returned `lib/src/*.ts`. Path patterns are now relative to the search path, as `grep`'s `glob` is; use `**/src/*.ts` to match at any depth (ported from upstream [#12116](https://github.com/earendil-works/pi/pull/12116))
- Fixed the `pyrun_eval` `session_id` description, which said a named session keeps its Python state: only `ctx` persists across calls, other globals start empty on each call.
- Fixed a child agent's report being replaced by a filler line when its final reply did not call `end_turn` and the end_turn continuation request drew more text; the parent now receives the report
- Fixed the "Could not restore model" warning being dropped after `/resume` or `/fork` into a session whose model is gone, and in print, JSON and RPC modes; it is now reported like other runtime diagnostics, in the chat or on stderr ([#12234](https://github.com/earendil-works/pi/pull/12234))
- Fixed diagnostics that first appear on a session replacement (`/new`, `/resume`, `/fork`, RPC `new_session`/`switch_session`), such as an unmatched `enabledModels` pattern or a failed extension load, being discarded; they now show in the chat in interactive mode and on stderr in print, JSON and RPC modes ([#12115](https://github.com/earendil-works/pi/issues/12115))
- Fixed a closed child agent starting a new turn from agent messages queued during its aborted turn, which failed with `Child agent ... model metadata update was rejected`
- Fixed RPC `new_session`, `switch_session`, `fork` and `clone` running extension `session_start` handlers twice for the new session, and RPC clients missing events emitted by `session_start` handlers ([#10470](https://github.com/earendil-works/pi/issues/10470))
- Fixed `--mode json` print output missing events emitted by `session_start` handlers, such as `entry_appended` from `pi.appendEntry()`, at startup and after session replacement ([#12232](https://github.com/earendil-works/pi/pull/12232))
- Fixed `reload()` not emitting `session_start` to the reloaded extensions when the host bound extensions without UI, command, shutdown or error bindings, as child agent sessions do ([#12231](https://github.com/earendil-works/pi/pull/12231))
- Fixed `pi config` ignoring user keybindings from `keybindings.json` ([#11788](https://github.com/earendil-works/pi-mono/issues/11788))
- Fixed hidden thinking with an empty hidden-thinking label rendering blank rows ([#11470](https://github.com/earendil-works/pi-mono/issues/11470))
- Extension selectors (`ctx.ui.select`) show a window of 10 options around the selection with a `(n/total)` position, so the selected option stays visible in long lists ([#6688](https://github.com/earendil-works/pi-mono/issues/6688))
- RPC and print-mode `ctx.reload()` now refuse to reload while a response or compaction runs, as interactive `/reload` already did; a reload during a tool call left the tool with a stale extension context ([#9221](https://github.com/earendil-works/pi-mono/issues/9221))
- Compaction no longer cuts an emoji in half when it truncates tool results and arguments for the summarizer; the lone surrogate is invalid UTF-16 and reached providers that do not strip it, such as claude-bridge ([#7121](https://github.com/earendil-works/pi-mono/issues/7121))
- The relay no longer sends a "not running" notice back for a reply; a Supervisor reply to a stopped session on another host made the Supervisor's mailbox delivery fail with `JSON Parse error: Unexpected identifier "Not"`
- Detached-job cleanup scans `/proc` once per batch instead of once per deleted directory; deleting 3000 expired directories took 100 s and now takes under 1 s
- Detached-job cleanup now also removes job directories of Bash and Pyrun calls that completed in the foreground; they had no agent row, were never pruned, and grew to about 15 GiB on a long-used install
- Extensions load from their real path, so an extension installed as a symlink into a pnpm store resolves its dependencies from the store ([#8092](https://github.com/earendil-works/pi-mono/issues/8092))
- HTML export turns OSC 8 hyperlinks in custom tool output into links (http, https and mailto only) and drops other terminal control sequences, which were written into the page as raw text ([#12052](https://github.com/earendil-works/pi-mono/pull/12052))
- `~` in `!`, `+` and `-` patterns of the extensions, skills, prompts and themes settings now expands to the home directory; such entries matched nothing before ([#10765](https://github.com/earendil-works/pi-mono/issues/10765))
- Print mode writes a warning to stderr and exits 1 when the final response stopped at the model's output token limit; the partial text is still printed ([#10799](https://github.com/earendil-works/pi-mono/issues/10799))
- A new session file is now written at the first user message instead of the first assistant reply, so a prompt is no longer lost (and the session missing from `/resume`) when pi exits or is killed during the first turn ([#10000](https://github.com/earendil-works/pi-mono/issues/10000))
- `ctx.ui.setEditorComponent()` no longer hides an open extension dialog: the dialog stays visible and answerable, and the new editor appears when the last dialog closes. Before, the dialog vanished and its promise never resolved ([#11431](https://github.com/earendil-works/pi-mono/issues/11431))
- Two extension dialogs open at the same time (select, confirm, input, editor, or inline custom UI) now stack: the newest is shown, closing it shows the previous one, and closing the last gives the editor back. Before, the first dialog stayed on screen after both were answered and the editor never came back ([#11166](https://github.com/earendil-works/pi-mono/issues/11166))
- RPC mode now shuts down when an extension calls `ctx.shutdown()` while the session is idle, for example from a timer; before, pi stayed alive until the client sent another command ([#11746](https://github.com/earendil-works/pi-mono/pull/11746))
- RPC and print mode let a started shutdown finish: in RPC mode a stdin EOF followed by SIGTERM (or the reverse) no longer kills pi in the middle of `session_shutdown` cleanup, and in print mode a signal during the final disposal waits for it; a second signal still exits at once ([#11752](https://github.com/earendil-works/pi-mono/pull/11752))
- Clipboard writers (`wl-copy`, `xclip`, `xsel`) now run outside pi's process group, so suspending pi with Ctrl+Z no longer stops the clipboard owner and freezes pasting in other applications ([#11179](https://github.com/earendil-works/pi-mono/issues/11179))
- The grep tool takes context lines from ripgrep instead of reading every matched file whole, so a search with `context` over large files no longer grows memory with file size; a match inside the last allowed match's trailing context is shown as context ([#9276](https://github.com/earendil-works/pi-mono/issues/9276))
- Fixed a crash (`RangeError: Maximum call stack size exceeded`) when the chat showed a tool result that wraps to more than about 125k lines, such as an edit diff of a file with a multi-megabyte line; the session crashed again on every resume ([#8036](https://github.com/earendil-works/pi-mono/issues/8036))
- The edit tool now keeps an edited line's own line ending in files with mixed endings, uses a lone CR only in files without LF, and no longer joins two lines when an edit meets a lone CR ([#8544](https://github.com/earendil-works/pi-mono/issues/8544))
- The edit tool now computes its diff before writing the file, so a diff failure (for example out of memory on a large file) no longer leaves the file changed while the tool reports an error ([#11751](https://github.com/earendil-works/pi-mono/pull/11751))
- Fixed `pyrun_eval` in persisted sessions never keeping `ctx`, because every call ran in a fresh Python, and running Python in the evaluation's artifact directory instead of the session cwd. Calls without `session_id` still get a fresh Python and run in parallel; calls with a `session_id` share that named session's long-lived Python, so `ctx` persists across calls and Pi restarts. A call to a named session that is still running fails at once.
- Fixed `/reload` and session switches leaving lower extension overlays on screen with input focus; reset now removes every extension overlay and keeps pi's own overlays (ported from upstream [#11853](https://github.com/earendil-works/pi/pull/11853))
- Fixed `!`/`!!` output shown while the agent works ignoring Ctrl+O, starting collapsed when tool output was expanded, and disappearing from the pending area when the message queue changed (ported from upstream [#11875](https://github.com/earendil-works/pi/issues/11875))
- Fixed model cycling (Ctrl+P) doing nothing when the scope held one model and a different model was active, and skipping the first scoped model when the active model was outside the scope (ported from upstream [#11832](https://github.com/earendil-works/pi/pull/11832))
- Fixed the extension editor dialog opening a collapsed paste in the external editor as its `[paste #1 +N lines]` marker; saving then replaced the pasted text with the marker
- Fixed a collapsed paste (`[paste #1 +N lines]`) losing its content when the draft moved out of the editor: the interrupt prompt sent the marker text to the model, and restoring queued messages, switching editors or closing custom UI kept only the marker (ported from upstream [#10146](https://github.com/earendil-works/pi/pull/10146))
- Fixed an exit or same-PID restart during an OAuth token refresh losing the login: the provider had already spent the single-use refresh token, but the new one was not yet saved. Quit and restart now wait for refreshes in progress (ported from upstream [#11692](https://github.com/earendil-works/pi/issues/11692))
- Fixed unmatched `enabledModels` / `--models` patterns printing `Warning: No models match pattern` over the interactive TUI on `/new`, `/resume`, `/fork` and model cycling; the warning is now a startup diagnostic, reported once (ported from upstream [#11973](https://github.com/earendil-works/pi/pull/11973))
- Fixed `read` saving `[Current model does not support images...]` into the image result text, which was sent again after switching to a vision model; the warning now lives in `details.imageUnsupportedByModel` and the TUI shows it, naming the model that read the image (ported from upstream [#12139](https://github.com/earendil-works/pi/pull/12139))
- Fixed `find` matching a lower-case path pattern such as `docs/readme.md` case-sensitively when the search directory has upper-case letters (e.g. `/syncthing/Sync/KB`); a file-name pattern such as `readme.md` already ignored case (ported from upstream [#12116](https://github.com/earendil-works/pi/pull/12116))
- Fixed edit diffs dropping the indentation of a removed line when text was inserted at the start of its content, e.g. `await f()` becoming `const r = await f()` (ported from upstream [#9274](https://github.com/earendil-works/pi/pull/9274))
- Fixed two Pi processes that reach the same `auth.json` through different paths (for example `~/.pi/agent` as a symlink to `~/.config/pi/agent`) taking separate locks, which let both refresh the same OAuth token; the lock now uses the resolved file (ported from upstream [#11655](https://github.com/earendil-works/pi/issues/11655))
- Fixed `find` failing with an fd `invalid value` error, and `ls` and `grep` returning one result too many with a `1.5 ... limit reached` notice, when the model passed a fractional `limit`; the limit is now rounded down (ported from upstream #11747)
- Prompt template arguments keep apostrophes inside words (`doesn't`) instead of opening a quote; a quote with no closing match is kept as text; and `\"` inside `"..."` (or `\'` inside `'...'`) gives a literal quote (upstream [#11861](https://github.com/earendil-works/pi/issues/11861))
- `/copy` and RPC `get_last_assistant_text` now return the last answer when the turn ended with a text-less message: Esc during a tool call, a provider error, or a separate `end_turn` call (upstream [#12121](https://github.com/earendil-works/pi-mono/pull/12121)).
- Fixed `pi.exec` reporting exit code 0 for a command terminated by a signal (now 128 + signal number, as in a shell; ported from upstream #12088), and never sending the SIGKILL fallback to a command that ignores SIGTERM, so a timeout or abort could hang.
- Fixed background job completion notices waiting up to 30 seconds after a restart: the detached runner now wakes the idle owner session when it records the terminal result.
- Fixed tool and `!` command output whose only excess over the 10KB limit was its final newline being reported as truncated, which also wrote an unneeded full-output temp file.
- Fixed a settings write dropping changes that another Pi process saved while the settings file was first being created; the write now re-reads the file after taking the lock.
- Fixed a detached Pyrun evaluation failing a foreground `pi.*` bridge call when it read the bridge response file while the response line was still being written; the runner now keeps an unfinished line until its newline arrives.
- Fixed periodic checks restarting the audit countdown on every Pi restart or reload; the next audit now comes one interval after the latest audit started, and an overdue audit runs right after restart.
- Fixed Supervisor goal reviews having no evidence of whether a session's nonblocking `ask_questions` request was still open; reviews now receive the unanswered requests as `openQuestions`.
- Fixed `contact_parent` and `ask_questions` failing with `parent_not_found` in agents created by `attach_session_agent`; attached agents store no parent, and parent requests now treat that as the main thread like spawned agents
- Fixed child agents being offered `set_session_name`, which always refuses in a child session; the tool is now excluded from spawned and attached child sessions (282 refused calls in 36 hours on each host)
- Fixed Supervisor goal reviews failing with "Supervisor turn ended without a supervisor_response call": the request text the model receives now carries the `[Supervisor request]` label the policy refers to and names `supervisor_response`, so the model no longer answers requests in plain text as if they were user chat
- Fixed `grep` reporting "matches limit reached" and suggesting a larger limit when the match count only equaled the limit; the notice now appears only when more matches exist
- Fixed `/mission pause`, `/mission resume`, and `/mission set` canceling the scheduled re-review of a separate waiting goal; a `/mission` command now clears goal schedules only when it changes the working goal
- Fixed raw terminal controls in provider error text, model-chosen tool names, and `write` content previews reaching the terminal; they are now stripped like tool output
- Fixed the Supervisor session answering user chat through a `supervisor_response` tool call, which left the user without a visible answer; outside request turns the call is now blocked and the Supervisor answers in text
- Fixed the Supervisor session showing its `supervisor_response` calls as a bare tool name; the call now shows the decision kind, reason, instructions, answer, objective and question answers
- Fixed the edit tool writing LF line breaks into CR-only files; edited lines now use the file's lone-CR ending.
- Fixed Claude bridge session rebuilds discarding the reusable Claude Code prefix after a turn in which Claude Code ran its own WebSearch or rejected an unserved tool name
- Fixed Claude bridge session rebuilds discarding the reusable Claude Code prefix and dropping `@file` attachments after a turn of several user messages (steers, extension messages), a queued steer, or a prompt merged with the synthetic result of an aborted tool call
- Fixed idle compaction never running for Claude models outside the Claude bridge (for example a proxy speaking the Anthropic Messages API); Claude models now compact after 54 idle minutes, Codex after 10.8 hours (12-hour cache), and other providers after 4.5 minutes
- Fixed the Claude bridge adding a 120-second timeout to every bash call, which killed long test runs and builds; bash calls now keep only a timeout the model chose
- Fixed diff lines containing U+2028/U+2029 rendering in the context color instead of red/green
- Fixed a failed edit keeping the green success header when its diff preview had succeeded (for example a read-only file, or a second edit to the same file in one batch)
- Fixed the RPC `bash` command bypassing `user_bash` extension handlers, so sandbox routing such as the bwrap extension did not apply to RPC clients ([#7214](https://github.com/earendil-works/pi-mono/pull/7214))
- Fixed `!`/`!!` commands falling back to local execution when a `user_bash` handler (such as a sandbox router) threw or returned an invalid result; they now fail closed and report the error ([#9068](https://github.com/earendil-works/pi-mono/issues/9068))
- Fixed concurrent user bash commands: cancelling now aborts every running command, and `isBashRunning` stays true until the last one finishes ([#7103](https://github.com/earendil-works/pi-mono/pull/7103))
- Fixed duplicate transcript messages when a startup session rebind overlapped a session switch: the stale rebind subscribed to the agent a second time ([#7110](https://github.com/earendil-works/pi-mono/pull/7110))
- Fixed a saved "Do not trust" decision being ignored for projects without trust-requiring resources, so `ctx.isProjectTrusted()` returned true ([#10947](https://github.com/earendil-works/pi-mono/issues/10947))
- Fixed image resizing returning a PNG whenever it fit the size limit, even when the JPEG was many times smaller; photos are now sent as the smaller format ([#11551](https://github.com/earendil-works/pi-mono/issues/11551))
- Fixed `done()` from an overlay `ctx.ui.custom()` closing the topmost overlay instead of its own, which left the finished overlay on screen and the other dialog's promise unresolved ([#10648](https://github.com/earendil-works/pi-mono/issues/10648))
- Fixed a late image conversion from a partial tool result replacing the final tool image in interactive mode ([#8577](https://github.com/earendil-works/pi-mono/issues/8577))
- Fixed `sendCustomMessage` with `triggerTurn: false` starting another turn when sent while the agent is streaming; the message is now only recorded ([#8022](https://github.com/earendil-works/pi-mono/pull/8022))
- Fixed the `outputPad` setting having no effect in interactive mode: an upstream merge had dropped its wiring, so assistant and user messages always used padding 1. Error lines now honor it too.
- Fixed read tool errors being syntax-highlighted with the requested file's language instead of rendering as plain tool output ([#6731](https://github.com/earendil-works/pi-mono/pull/6731))
- Fixed `pi update` and update checks treating an installed npm package newer than the registry's latest version as outdated and reinstalling the older version ([#8239](https://github.com/earendil-works/pi-mono/pull/8239))
- Fixed `pi.registerFlag()` accepting default values that do not match the declared flag type, e.g. a `"false"` string default for a boolean flag that then read as truthy ([#8064](https://github.com/earendil-works/pi-mono/issues/8064))
- Fixed the first model turn after a prompt showing only a static `Thinking...` label before its tool call; it now gets the same `Thought for <duration>` row as later tool calls.
- Fixed the `/model` selector keeping the previous highlight position when typing a filter instead of highlighting the best match ([#7209](https://github.com/earendil-works/pi-mono/issues/7209))
- Fixed syntax highlighting losing token colors after the first line of multiline tokens such as Python docstrings ([#10143](https://github.com/earendil-works/pi-mono/issues/10143))
- Fixed `/import` (session import) overwriting a stored session that has the same file name; the import now gets the next free numbered name ([#8985](https://github.com/earendil-works/pi-mono/pull/8985))
- Fixed prompts that start with `-` being parsed as options; `--` now ends option parsing, so `pi -p -- "- summarize this"` sends the text as a prompt ([#7269](https://github.com/earendil-works/pi-mono/issues/7269))
- Fixed HTML export failing with `Maximum call stack size exceeded` for sessions whose entry chain is deeper than the JavaScript call stack ([#11225](https://github.com/earendil-works/pi-mono/issues/11225))
- Fixed `--provider` without `--model` being silently ignored, so the default model from another provider ran; it now fails with an error ([#10236](https://github.com/earendil-works/pi-mono/issues/10236))
- Fixed `stripAnsi` leaving the parameters of private-parameter CSI sequences in tool output, for example `35;59;1M` from an SGR mouse report `ESC[<35;59;1M` ([#11377](https://github.com/earendil-works/pi-mono/issues/11377))
- Fixed a failed session write (for example `ENOSPC` or `EBUSY`) leaving the unwritten entry in memory as the current leaf, so later entries on disk pointed to a missing parent and resume dropped all earlier history ([#11460](https://github.com/earendil-works/pi-mono/issues/11460))
- Fixed a trailing or doubled comma in `--models` producing an empty model pattern ([#10334](https://github.com/earendil-works/pi-mono/issues/10334))
- Fixed `pi.exec()` returning an empty `stderr` when the command cannot be spawned (for example `ENOENT`); the spawn error message is now reported ([#11085](https://github.com/earendil-works/pi-mono/issues/11085))
- Fixed `pi.exec()` corrupting multi-byte UTF-8 characters split across output chunks into U+FFFD ([#11312](https://github.com/earendil-works/pi-mono/issues/11312))
- Fixed the grep tool reading the user's ripgrep config (`RIPGREP_CONFIG_PATH`), which could silently change its semantics, for example making `literal: false` searches literal ([#11203](https://github.com/earendil-works/pi-mono/issues/11203))
- Fixed forking a compacted session from an entry before the compaction cutoff, such as `spawn_agent` with inherited context after a mid-turn compaction, copying the post-compaction slice instead of the path to that entry
- Fixed `grep` truncating a long match line in the middle of an emoji, which left half a surrogate pair before `... [truncated]`
- Fixed `grep` dropping the directory from match paths under a directory whose name starts with `..`, such as `..cfg/x.txt`
- Fixed `grep` showing `[Omitted long matching line]` for matches on lines over 10KB, such as minified files, instead of the first 500 characters, and printing earlier matches again when a matching line was not valid UTF-8
- Fixed `@file` arguments for files whose name starts with `@`, such as `pi @@notes.md`, which removed both `@` characters and reported the file as not found
- Fixed HTML exports joining the text blocks of a displayed extension custom message without a separator; they are now separated by newlines as in the TUI
- Fixed HTML exports showing a `!` command killed by a signal, which has no exit code, as failed with `(exit undefined)`
- Fixed `read` line-range labels for numeric-string or null arguments in the TUI, session tree, HTML exports, and examples; a non-numeric `offset` is no longer inserted into the HTML export as markup ([#9887](https://github.com/earendil-works/pi/issues/9887))
- Fixed prompt templates with invalid YAML frontmatter disappearing without a warning; the parse error is now reported as a resource diagnostic ([#9830](https://github.com/earendil-works/pi-mono/pull/9830))
- Fixed skills, prompt templates and other Markdown resources saved with a UTF-8 byte order mark losing their frontmatter; skills were dropped with a misleading `description is required` warning
- Fixed skills whose YAML `name` is a number or boolean, such as `name: 2048`, failing to load with `name.startsWith is not a function`; the name now falls back to the skill directory, and a non-string `description` is reported as missing
- Fixed `find` patterns with a leading `./`, such as `./src/*.ts`, matching nothing
- Fixed the `find` tool reporting "results limit reached" when exactly `limit` files matched
- Fixed the `find` tool listing `.git` internals such as `.git/HEAD` and `.git/hooks/*` in repositories, which also used up the result limit
- Fixed `pi install`, `pi remove`, `pi update`, `-e` and settings package entries treating sources with uppercase URL schemes, such as `HTTPS://github.com/user/repo`, as local paths
- Fixed a second compaction before any new assistant reply reporting the stale pre-compaction usage of kept messages as its `tokensBefore` ("Compacted from X tokens"); it now estimates the rebuilt context from content
- Fixed hidden `!!` command output counting toward the context-usage estimate, the auto-compaction threshold and the compaction `tokensBefore`, although it never reaches the model
- Fixed compaction treating a cut before a whole turn as a split turn when a custom, label or settings-change entry came before the kept user message, or when the cut was at a custom message; it summarized the previous finished turn a second time as a turn prefix
- Fixed `@file` arguments that name a pipe, such as `pi @<(git diff) "review"`, being silently dropped because pipes report size 0; each file is now read once and its image type is detected from that content
- Fixed hot reload of the active custom theme when its file name differs from its `name`, or when it comes from a project, package or settings path; edits were ignored, and an unrelated global theme file with the matching file name could replace it
- Fixed custom themes accepting malformed hex colors such as `#12345g`, which produced wrong or invalid color escape sequences instead of an `Invalid hex color` error
- Fixed `--model <fuzzy>`, such as `pi --model sonnet:high`, choosing a model on a provider without credentials, such as Amazon Bedrock, when a provider with credentials also matched
- Fixed a `--models` glob with a misspelled thinking level, such as `*sonnet*:hgih`, matching no models; it now uses the default level with a warning like other patterns
- Fixed `--models` and `enabledModels` rejecting a provider-prefixed fuzzy pattern such as `anthropic/sonnet`, which `--model` accepts
- Fixed `--permission-prompt-tool` allow decisions being discarded, and the native prompt shown instead, when `updatedPermissions` rules used Claude Code's `{toolName, ruleContent}` object format
- Fixed saving a second permission rule to a pretty-printed settings file breaking its indentation and closing-brace layout
- Fixed `--models` and `enabledModels` resolving an exact model id that two providers share, such as `gpt-5.5`, to a different model whose id contains it, such as `gpt-5.5-pro`
- Fixed bare exact `--model` IDs shared by multiple providers choosing the first catalog entry instead of the sole authenticated provider or a clear ambiguity error ([#7327](https://github.com/earendil-works/pi/issues/7327))
- Fixed `/run-plan /absolute/path/PLAN.md` reporting the plan file as missing
- Fixed `/run-plan` reporting no unchecked items when the plan had a blank `- [ ]` line before real items
- Fixed `/run-plan` failing after every turn when its plan file was deleted, and later running a new `PLAN.md` without being asked; a missing plan file now stops the active run
- Fixed `/run-plan` completing markdown files from the process directory instead of the session directory after `/cd`
- Fixed persisted permission-prompt allow rules from user settings being ignored for a tool when the project settings also had allow rules for that tool
- Fixed `pi install` with an uppercase URL scheme such as `HTTPS://github.com/user/repo` producing a broken `https://HTTPS://` clone URL
- Fixed `/usage` showing a usage just below the limit, such as 99.96%, as `100.0%`, which also pushed the account table columns out of line
- Fixed `set_session_name` cutting an emoji in half when bounding a long name without spaces, which stored a broken character in the session name
- Fixed a pasted clipboard image being deleted before the model could read it when the prompt was queued into a turn that was already running
- Fixed `pi install git://host/user/repo` being parsed as the `git:` shorthand, which produced a broken `https:////` clone URL or treated the source as a local path
- Fixed `pyrun_eval` error results showing `Error: Error:` when the Pyrun runner already prefixed the evaluation error
- Fixed `/tree` keeping an entry visible and selected in the labeled-only view after its label was cleared; label edits now reapply the filter.
- Fixed `/scoped-models` throwing `Missing selected model at index -1` when reordering a model while a search filter was active; the moved model now stays selected.
- Fixed the default footer keeping a stale pull-request link when only the pull request's URL changed; a URL change now redraws the footer.
- Fixed claude-bridge repeating a non-streamed assistant reply: the final `result` text was added again after the assistant message had already delivered it.
- Fixed `createAgentSessionServices()` turning an explicit `false` in `extensionFlagValues` into `true` for boolean extension flags.
- Fixed `RpcClient` skipping the next event listener when a listener unsubscribes while handling an event, which could make `waitForIdle()` time out after `collectEvents()` ([#9990](https://github.com/earendil-works/pi/issues/9990)).
- Fixed the session picker showing an archived, deleted or renamed session in another scope it had already loaded; a mutation now drops every scope's cached list.
- Fixed a detached Bash command that ignores SIGTERM running on after its timeout or cancellation; the runner now sends SIGKILL to the process group one second after SIGTERM.
- Fixed the bwrap sandbox file worker rejecting workspace files whose names start with two dots (for example `..notes.txt`) as workspace escapes.
- Fixed the bwrap sandbox `grep` and `find` following symlinks below the search root to files outside the workspace; such symlinks are now skipped, matching direct reads.
- Fixed a pool whose last member was out of quota returning a non-retryable error even though an earlier member was only rate limited; the pool error now quotes the rate-limit error, so automatic retry reaches the member when it frees.
- Fixed a symlinked working directory skipping project trust for `.agents`, `.codex` or `.claude` skills in its logical ancestors, so a saved denial or `defaultProjectTrust: "never"` did not stop those skills from loading.
- Fixed the Bash truncation notice reporting `line is 0B` when a long final line ended with a newline; it now reports that line's size.
- Fixed rule files loading in host-locale order (for example `10-a.md` before `10-B.md`) instead of the specified lexicographic filename order.
- Fixed the resized-image note giving one scale factor for both axes when dimension rounding made them differ (for example a 100x12000 image shown at 17x2000); the note now gives separate x and y factors in that case.
- Fixed requests using a provider's `models.json` `apiKey` when that provider has an `auth.json` entry whose key does not resolve; the `auth.json` entry now owns the provider as documented.
- Fixed the legacy credential migration deleting `settings.json` API keys and renaming `oauth.json` before writing `auth.json`, so a failed write lost the keys for later startups.
- Fixed a global approval preset staying active when a project `approvalPolicy` overrode it with a different policy: `/approvals` marked the wrong preset, and the stale preset still selected the reviewer and the tool-call `bypassPermissions` flag.
- Fixed a symlinked `auth.json` letting an OAuth refresh overwrite a login or logout that another Pi process completed during the refresh; refresh and synchronous writes now lock the same path.
- Fixed `pi --mode json` exiting 0 when the final assistant message ended with an error or was aborted; it now exits 1 like text mode.
- Fixed HTML export rendering custom messages with content blocks as raw JSON instead of their text.
- Fixed HTML export showing a tool result from an abandoned branch on the tool call of the selected branch.
- Fixed a fork cancelled by a `session_before_fork` handler returning no text, so RPC `fork` omitted the documented `text` field.
- Fixed RPC mode ignoring `ctx.shutdown()` until the client sent another command when it was requested by an extension command after a dialog or by a turn the extension started.
- Fixed startup failing with `EISDIR` when a rules folder contained a directory (or broken symlink) whose name ends in `.md`.
- Fixed skills, prompts and themes losing their package source metadata when an extension added resources ([#6968](https://github.com/earendil-works/pi-mono/issues/6968)).
- Fixed branch summaries created by tree navigation dropping the read and modified file lists from earlier compaction entries.
- Fixed user `!` bash commands returning `fullOutputPath` before the full-output file was written.
- Fixed signal-terminated local shell commands being reported as successful with partial output ([#9577](https://github.com/earendil-works/pi/issues/9577)).
- Fixed `settingsManager.applyOverrides({ sandboxProfile })` being ignored by the sandbox profile getters, so SDK sessions ran with the file-configured profile.
- Fixed `pi "<message>" tools` (also `extensions` and `login`) treating a later message word as a command; command words are only recognized before the first message.
- Fixed an extension whose factory throws still registering the providers it queued with `pi.registerProvider()` before failing.
- Fixed image-only `steer`/`followUp` messages staying in `pendingMessageCount` and the queue preview after delivery.
- Fixed package filters loading resource types that the package's `pi` manifest omits, so `{ source, skills: [] }` no longer enables undeclared extensions.
- Fixed single-file local package sources ignoring their `extensions` filter, so `{ "source": "/path/ext.ts", "extensions": [] }` still loaded the extension.
- Fixed a package filter in settings enabling resources that the package's `pi` manifest disables with an empty array (for example `"extensions": []`); filters now only narrow what the manifest allows.
- Fixed a partial `pi.registerProvider()` update (for example headers only) dropping the provider's registered API key until the next model refresh.
- Fixed `authHeader: true` providers in `models.json` failing with `No API key found` when the key came only from the provider's environment variable.
- Fixed pinned git extensions loaded with `-e` continuing to use the first downloaded commit after the ref changes ([#9982](https://github.com/earendil-works/pi/issues/9982)).
- Fixed `grep` rejecting brace globs whose alternatives contain directories, such as `{src/*.ts,test/*.js}`, with a ripgrep glob parse error.
- Fixed an active `/loop` never injecting again after the user aborted one of its turns, while `/loop status` still reported it as active.
- Fixed `/loop <interval> <prompt>` dropping leading newlines and indentation from the prompt body; only the separator after the interval is removed.
- Fixed `/fork` and `/clone` dropping compaction-retained context, and producing a session that failed to reopen, when the compaction boundary was a label entry ([#8989](https://github.com/earendil-works/pi/issues/8989)).
- Fixed branch summary entries recording the navigation destination in `fromId` instead of the pre-navigation source leaf.
- Fixed prompt templates and skills that start with a `----` Markdown thematic break losing their first lines: frontmatter now requires whole `---` delimiter lines.
- Fixed interactive built-in commands with arguments (`/name`, `/compact`, `/model`, `/cd`, `/export`, `/import`, `/login`) being sent to the model as a prompt when a newline or tab, not a space, followed the command name.
- Fixed `send_agent_message` from a main-thread child to `toAgentId: "main"` without `toSessionId` failing with `target_not_found`; the direct parent edge to the main thread now delivers.
- Fixed RPC `switch_session` not continuing an interrupted session or honoring an extension's `requestResumeContinuation()`; it now continues like RPC startup and interactive resume.
- Fixed `/skill:name` and extension commands followed by a newline or tab instead of a space: the skill was not expanded and the extension command was not found.
- Fixed JPEG EXIF orientation being ignored when an XMP APP1 segment comes before the EXIF segment, so such photos were sent rotated.
- Fixed `!` and RPC `bash` output dropping all but the last short chunk when a large output chunk was followed by a small one, without marking the output truncated.
- Fixed `!` and RPC `bash` output keeping fragments of color codes, such as a stray `m`, when a code was split across output chunks ([#10504](https://github.com/earendil-works/pi/issues/10504))
- Fixed `SettingsManager.applyOverrides()` being discarded when settings reload (including the reload `createAgentSession()` performs) or when any setter saves; overrides now stay on top of global and project settings.
- Fixed `--model provider/id:<thinking>` choosing an unauthenticated provider when an authenticated model has the literal id `provider/id`; the shorthand now resolves like `--thinking` and keeps its thinking level.
- Fixed `--fork` of a legacy (v1/v2) session copying unmigrated entries under a v3 header, which dropped all but the last v1 message and kept v2 `hookMessage` roles.
- Fixed `find` path patterns such as `src/**/*.ts` matching every file when a directory above the search root had a matching name.
- Fixed `edit` in a file with mixed line endings swapping the ending of an untouched line that repeats the replacement text.
- Fixed the `loop` tool and `/loop` trimming the prompt body; leading indentation and trailing whitespace are now delivered unchanged.
- Fixed `pyrun_eval` hiding the output of a captured command (`cli.X().capture().run()`) returned as the final value; the model now sees its stdout, stderr and non-zero exit code.
- Fixed concurrent foreground `pyrun_eval` calls corrupting a pending Pi bridge reply; the runner now receives one evaluation at a time.
- Fixed HTML export dropping images returned by custom tools; only `read` results showed their images.
- Fixed saving an approved permission rule overwriting the next setting when another setting's value was the string `"permissionRules"`.
- Fixed compaction counting hidden `!!` commands toward `keepRecentMessages`, which could leave only the summary in context when the newest entries were hidden commands.
- Fixed compaction dropping the read and modified file lists of summarized `/tree` branch summaries from the new compaction details.
- Fixed the footer session cost leaving out replies on another branch after `/tree` navigation; navigation now resets the incremental cost cache.
- Fixed the footer showing the previous branch's pull request when the branch changed while its status was being read; the stale result is dropped and the new branch is read immediately.
- Fixed resuming a legacy archived session (plain transcript with archived metadata) leaving it marked archived, so it stayed out of the active session list.
- Fixed extension shortcuts bypassing reserved keybindings when written with a different modifier order or key alias, such as `shift+ctrl+x` for `ctrl+shift+x` or `return` for `enter`.
- Fixed `/loop` collapsing repeated spaces, newlines and indentation in the prompt body; only the interval is split off now.
- Fixed `read` and `@file` arguments treating any text file that starts with `GIF` as an image; detection now requires the `GIF87a`/`GIF89a` signature.
- Fixed `!command` API keys in `auth.json` ignoring the credential's `env` values; the command now runs with them ahead of the process environment, and results are cached per env.
- Fixed a global extension's flag default overriding a project extension's default for the same flag after the project-trust prompt; the project default now wins as it does without the prompt.
- Fixed `RpcClient` command helpers such as `prompt()`, `steer()`, `abort()` and `setSessionName()` resolving when the RPC server rejected the command; they now throw the server error.
- Fixed `models.json` model overrides replacing the whole inherited OpenRouter `max_price` object; individual price limits now merge.
- Fixed `grep` glob filters including files excluded by `.gitignore`, and globs with a directory part (such as `src/**/*.ts`) matching nothing.
- Fixed the session picker ignoring Enter after Down or PageDown on an empty search result followed by clearing the search.
- Fixed `/export` writing relative paths and the default file name into the original directory after `/cd`; JSONL and HTML exports now resolve against the session's current working directory.
- Fixed explicit MCP permission approvals and matching allow rules falling through to Supervisor review or native approval prompts.
- Fixed persisted permission allow rules in `.pi/settings.local.json` being ignored after restart; trusted projects now load these rules without loading other local settings.
- Fixed model scope wildcards excluding IDs that contain `/`, including provider-qualified patterns and thinking-level suffixes.
- Fixed `--models` rejecting first-time models when `--api-key` supplies their authentication.
- Fixed `/tree` and `/fork` failing on the first retained user message after reopening a compacted session; branching to its unloaded parent now loads the full history and restores the original conversation context.
- Fixed editing a compaction summary in `/tree` after reopening a compacted session deleting the summarized history and all inactive branches from the session file; only the edited summary changes now.
- Fixed hidden thinking printing one `Thinking...` label per reasoning block when a provider splits one reasoning phase into many blocks (OpenAI Responses reasoning items); consecutive blocks now share one label.
- Fixed `wait_agent` reporting an externally committed completion without projecting it: `list_agents` kept showing the agent as active, and the later terminal-outbox delivery reported the same completion to the next `wait_agent`.
- Fixed `close_agent` with an unknown agent ID failing with `Could not read persisted multi-agent state` in a session that had no agents yet; it now reports `agent_not_found`.
- Fixed `write` reporting the UTF-16 length of the content as its byte count; it now reports the UTF-8 bytes written.
- Fixed `find` trimming spaces from file names, which returned paths such as `report.txt` for a file named `report.txt ` that does not exist.
- Fixed prompt-template arguments dropping a quoted empty argument: `/t "" beta` now sets `$1` to empty (so `${1:-default}` applies) and `$2` to `beta`.
- Fixed the control DB keeping every finished Supervisor request forever (245 MB after four months); `completed` and `cancelled` `supervisor_requests` rows are now deleted 24 hours after they finish.
- claude-bridge continues the turn when tool results arrive after the Claude Code query ended (a long wait, a detached tool, or a new process), instead of replying with an empty message that dropped the results.
- Fixed `grep` dropping the `Some paths could not be searched` notice when the match limit stopped the search.
- Fixed RPC `prompt`, `steer` and `follow_up` with a missing or non-string `message` failing with an internal TypeError text; they now fail with `message must be a string`.
- Fixed RPC `set_session_name` with a missing or non-string `name` failing with an internal TypeError text; it now fails with `name must be a string`.
- Fixed `duplicate column name` failures when several processes open a new or older control database at the same time: the additive column migrations now check and alter each table inside one immediate transaction.
- Fixed `database is locked` failures when several processes open a new control or other shared SQLite database at the same time: SQLite switches the journal mode to WAL without calling the busy handler, so the switch is now retried within the busy timeout.
- Fixed the expanded `read` result for files over 10KB showing the head-read buffer's line count as the file's line total; it now shows `[Truncated: N lines shown (10.0KB limit)]`.
- Fixed session persistence truncating tool result text to keep large `details` when the entry exceeded 1 MiB; `details` are now dropped first, so a resumed session gives the model the same tool output.
- Fixed model pools and compaction retry cooldowns to distinguish quota exhaustion from rate limits, including quota errors returned with HTTP 429.
- Fixed `/mission` restoration after compaction and restart to read the latest active-branch mission entry, including paused or cleared state, while preserving the current working goal under existing rules.
- Fixed stacked `Continue working toward the active goal.` follow-ups. Every extension-initiated goal and mission start now goes through one owner that sends the reminder only when no run is active and none is already waiting, so repeated `manage_goal` actions, `/goal set` during a run, and mission copies queue nothing extra; the run's `agent_end` review continues the goal. A mission copied on an idle session or after a Supervisor completion starts with one reminder instead of an empty-evidence Supervisor review. A rejected `manage_goal complete` now returns the Supervisor instruction in its tool result instead of queuing a follow-up per attempt.
- Fixed Claude bridge account rotation waiting out Pi's retry backoff: a quota-rejected request is now served on the next account immediately when the Claude Code SDK throws after the error result.
- Fixed Claude bridge serving Claude Fable 5.2 at 200K context: it now requests `claude-fable-5-2[1m]` and uses its documented 1M window.
- Fixed Claude bridge failing every turn with `Invalid credentials: expected a nonempty OAuth access token` when the selected account's login was cleared after a failed token refresh: the account is now skipped and the next account serves the request.
- Removed the extra blank line after the `[Supervisor]` heading without changing the message body or other spacing.
- Removed internal top and bottom padding from Supervisor status and custom messages.
- Fixed missing outer spacing before compact tool rows, including after normal tool cards.
- Fixed compact tool rows, including hidden Bash output, to align horizontally with normal tool cards.

- Fixed pools failing turns on an account rate limit while later members were free. A rate limit before output (`rate limit`, `too many requests`, `429`, or a per-minute TPM/RPM limit including OpenAI's `Request too large`) now moves the request to the next member and skips the throttled member for its retry delay, or 60 seconds; quota exhaustion keeps its 15-minute skip. When every member is skipped and one is only rate limited, the pool returns a retryable error with the earliest free time instead of `no eligible members available`.

- Fixed hosted `web_search` missing from pool requests served by OpenAI Responses or Codex members. `before_provider_request` now carries `event.model`, the serving model, and the web-search extension decides from it instead of the pool. Switching a pool-served child to a direct Codex model no longer fails with `The 'web_search' tool is not available for this request.`

- Fixed `close_agent` failing with `runtime ownership unavailable` for an agent that waits for input without a runtime in the current process, such as a session attached without a prompt. The agent is now recorded `aborted`; one owned by another live process is still refused.

- Fixed model pools stopping at an OpenRouter member whose account balance is empty. OpenRouter's HTTP 402 `Insufficient credits` is now classified as terminal quota exhaustion, so the pool rotates to the next member instead of ending the turn.

- Fixed the relay resident (`pi relay connect`) surviving deployments on the replaced executable. All builds report the same version, so session startup kept reusing it. On Linux, a relay whose executable a deployment replaced is now stopped and restarted from the deployed executable when the next session starts.
- Fixed `pi control send --pid` losing prompts. The incoming-message queue was global: the first session to restart claimed the newest message and superseded messages sent to other sessions, and a restarted session that was already continuing its turn rejected the prompt with "Agent is already processing". `--pid` now addresses the message to that process's session (and fails when no running session has the PID), each session claims only its own or unaddressed messages, and the message is steered into a running turn.
- Fixed `attach_session_agent` resuming a session on the parent's model (or the `agentType` profile model) instead of the model and thinking level the session last ran on. A resumed `pool/deepseek-flash` child had run on the parent's Opus model until `set_agent_model` moved it back.
- Fixed sessions reusing a resident Supervisor that still ran the executable a deployment replaced. All builds report the same version, so the stale Supervisor kept failing goal reviews with bugs the deployment had fixed. On Linux, a Pi-managed Supervisor whose executable was replaced is now stopped and restarted from the deployed executable on the next request, and a probe that the stopping Supervisor drops no longer fails the restart.
- Fixed model pools retrying an OpenRouter member after its HTTP 402 `requires more credits` error instead of rotating to the next member. The error is now classified as terminal quota exhaustion, so the member gets the 15-minute cooldown and a directly selected OpenRouter model ends the turn without retries.
- Fixed automatic retry repeating an OpenAI or OpenAI-compatible rate-limited request when the provider asked to wait longer than `retry.provider.maxRetryDelayMs`. The failed message now carries the provider-requested delay, including delays stated only in a streamed error message, and the turn ends after the first failure instead of retrying up to `retry.maxRetries` times before the reset time.
- Fixed interactive Bash and tool output displaying DEL and Unicode C1 controls that could break terminal history restoration; stored messages and model context remain unchanged.
- Fixed image reads failing with "could not be resized below the inline image size limit" for every image when the compiled binary runs as a user who cannot read the build machine's baked `photon-node` path (`EACCES`); compiled binaries now load `photon_rs_bg.wasm` from next to the executable first.
- Fixed TUI freezes of 16-40s in sessions with large agent history: `wait_agent` (including the goal scheduler's wait after a Supervisor `wait` decision) scanned every persisted agent and re-checked every mailbox message per agent with one SQLite query each. Pending lifecycle notifications are now derived from mailbox rows, only referenced or non-terminal agents are read, and mailbox liveness is checked in one query.
- Fixed multi-second TUI freezes in sessions with large transcripts: every runtime mailbox delivery (child results, agent messages, steering) re-read and parsed the whole session transcript after a successful acceptance. The transcript is now read only for messages whose acceptance did not complete, and dead-claim recovery reads it once per transcript instead of once per claim. Acceptance checks now use the session's loaded entries; the transcript file scanner is removed.
- Fixed the default footer deep-copying every session entry on each render to total token usage (about 100 ms per frame at 40k entries). Totals are now cached per session and extended from the previous leaf.
- `attach_session_agent` discovers exact or prefix session IDs across default and configured session directories, including saved child sessions, without parsing unrelated transcripts. It requires exactly one of `path`, `sessionId`, or `name`. Messages to completed child agents are rejected with guidance to attach the session.
- Fixed `pi supervisor` ignoring SIGTERM after it had served a model request: shutdown now disposes the resident session, closing the cached Codex WebSocket that kept the process alive.
- Fixed `change_working_directory` and `spawn_agent` in the same tool batch losing the child: the session moved while the batch still ran, so the child was stored under the old session path, `list_agents` reported `Found 0 agents.`, and its record stayed `running` forever. The session and its control data now move after the whole batch completes.
- Fixed deleted sessions leaving their agents active forever: deleting a session from the picker or with `/delete` now also removes its multi-agent records (agents, runtime ownership, mailbox, terminal outbox, counters). Before, a session whose process died with running children kept those children `running` in the control DB after deletion.
- `image_gen` works from non-Codex sessions (for example Claude): it generates through the user's configured Codex model (`defaultModel`, then `enabledModels`) and that provider's subscription login instead of failing with "requires a Codex provider model".
- Fixed session naming prompt guidance to skip child, ephemeral, already-named, and explicitly cleared sessions and treat naming refusal as non-blocking; tool runtime is unchanged, and live model compliance is not enforced.
- Fixed competing startup idle-archive passes racing on source inspection (`ENOENT`) and archive publication (`EEXIST`): one nonblocking cross-process claim protects the entire pass per canonical sessions root; competitors skip, ownership releases on failure, and stale crash claims are recoverable. Archive bytes, control-DB metadata, and reporting of genuine I/O, corruption, or missing-data errors remain protected.
- Fixed scheduled periodic audits terminating Pi when a Git-root check fails or times out. The timer reports the error, skips the failed audit, and continues later ticks with project-root verification.
- Fixed `/periodic-checks` and `/periodic-checks status` retaining `No checklist` after a checklist is added following startup; status now discovers it and arms its full configured interval without starting an audit or changing an armed schedule.
- Goal reviews receive every recent user message in order as `userMessages` (replacing `userRequest`/`userAnswers`), including nonblocking `ask_questions` answers delivered through the inbox. Previously only the latest input was sent, so a follow-up such as "also add X" replaced the original request, and inbox answers never reached the reviewer; the Supervisor then narrowed or rejected scope the user had asked for.
- The selected child-agent view shows each finished tool call's result as soon as it ends instead of "Waiting for command..." until the slowest call in its parallel batch finishes.
- Interactive startup prompts (e.g. `pi --session <id> @prompt.txt`) are steered into a resumed interrupted run instead of waiting until it goes idle, which an autonomous run with an active goal or live sub-agents might never do.
- Compaction keeps the 20 most recent context messages verbatim for every reason, including idle compaction. A hardcoded cap of the last 3 messages or 10,000 tokens, plus a separate 20,000-byte truncation of kept messages, meant an idle compaction after a short nudge turn kept only that nudge.

- Truncated zstd transcript streams now reject consumers with the decompression error instead of terminating the process with an unhandled error.

- Empty recipient hosts now use the same local-host normalization during mailbox enqueue retries as during initial storage.

- Runtime mailbox delivery with limit zero returns no messages and leaves candidates pending.

- Fixed stale credentials after external re-login by reloading persisted auth at model-request credential resolution, including resident Supervisor and instruction-veto requests, while preserving runtime overrides, model policy, and transcript.

- OAuth refresh persistence failures no longer masquerade as successful reload recovery. Rotated credentials stay in memory; request callers receive the persistence error and discovery callers receive `undefined`.

- Fixed local `send_agent_message` main/supervisor session addressing to reject live child-only listener targets with explicit agent-ID guidance instead of queueing to an unclaimed main inbox; live main listeners and offline main queueing remain allowed, excluding dead or superseded listener identities from the check.
- Fixed offscreen Supervisor countdowns making later live updates replay terminal history. Rejected scoped updates now leave historical labels unchanged; visible countdowns, saved deadlines, and full backlog reconstruction are preserved.
- Fixed `change_working_directory` terminating spawned and attached subagents by disabling it in child runtimes and rejecting stale or indirect calls before relocation or turn termination; main and standalone behavior is unchanged.
- Fixed channel-only `wait_agent` results missing from session transcripts despite reaching the provider; omit empty mailbox acceptance metadata so normal tool-result persistence applies, preserving actual and mixed mailbox claim handling.
- Fixed idle shared-channel delivery overtaking user input during awaited working-directory recovery; prompt submission now reserves turn-start ordering before recovery and releases it before delegation or extension command handlers. See [prompt ordering](../../docs/specs/shared-channel.md#prompt-ordering).
- Fixed attached/resumed-agent loss on supervisor restart by recovering from control-DB lifecycle and ownership plus transcript file/header validation, never parent-journal membership. Attached/spawned restart tests and deployed live-agent continuity evidence are recorded in [verification status](../../docs/specs/agent-lifecycle.md#known-gaps-current-cycle).
- Fixed switched-child Codex fast-mode footer status to check shared authority against the displayed child's provider, showing `fast`/`fast ultra` for supported Codex children even with an Opus main, hiding unsupported or unknown selected models, and restoring main-model status on return; `/fast` control and request semantics are unchanged.
- Fixed slow session-tree deletion in the resume picker and `/delete`, avoiding synchronous trash-process freezes while preserving recursive child deletion and unrelated sessions.
- Fixed a shared-channel post that arrived during a run ending in `end_turn` causing an extra model request that resent the ended transcript before delivering the post; providers such as claude-bridge answered it with an empty reply followed by a redundant `end_turn`.
- Fixed deleted working directories in runtime-hosted sessions before idle prompt/continuation and between completed turns: missing session cwd relocates to the nearest existing directory parent with `cwd_changed`, rebuilt resources, and preserved session identity; invalid process cwd is repaired only when needed with visible `process_cwd_recovered`, without cancelling in-flight tools.
- Fixed Codex `/usage` reports staying invisible during tool waits: busy sessions show the full report immediately in a UI notification and retain the custom report for the next turn without steering or interruption. Covers `/usage`, `/usage reset`, and no-reset-credits results; idle display and Claude bridge routing are unchanged.
- Fixed signed Anthropic public narration being hidden as thinking: display returned prose directly in interactive and print output without an `end_turn` regeneration request. Genuine thinking retains normal visibility; malformed or unclassified signatures are not promoted to prose. Original thinking blocks and signatures remain unchanged for JSON output and provider replay; returned summaries do not recover an exact pre-summary answer.
- Fixed cross-host messages remaining queued until a Supervisor request by moving SSH relay into an independent `pi relay connect` resident, started nonblocking by main sessions with global relay settings; concurrent starts share one version-aware resident per control DB.
- Fixed runtime mailbox loss between readiness and session acceptance: claim before hand-off, durably mark accepted transcript entries, then CAS-delete; startup drops already-accepted dead claims without replay and returns unaccepted claims to pending, with no receipt tables or schema change.
- Fixed configured compaction thresholds such as 50% being skipped during long tool-bearing turns: check after completed tool results are committed and before the next provider request, preserving coherent tool-call/output pairs and active-turn continuation without interrupting streaming or unfinished tools; no ready speculative cache is required.
- Fixed image paste on headless Linux to query an existing `wl-paste` clipboard bridge without `DISPLAY` or `WAYLAND_DISPLAY`; no fake display, new flag, or setting is required.
- Fixed thinking-steering goal handling so queued replacement input runs next silently before abort, error-stop, or empty-response processing, without a local Supervisor deferral status or resident review request. Explicit no-input abort still reports continuation skipped; the independent Escape contract is unchanged.
- Fixed Supervisor answers appearing in a separate duplicate `[Supervisor]` block: the answer replaces `Waiting for Supervisor…` in the same displayed block, without changing continuation payload or delivery.
- Fixed missing creation timestamps on detached status, Pyrun bridge, and coordinator cancellation envelopes so 24-hour mailbox expiry preserves status exchange and cancellation, including after parent restart with a live job; cancellation uses the mutation creation clock, not an old-row fallback. Payloads, routing, and duplicate identity are unchanged.
- Fixed terminal lifecycle duplicate lookup scanning unrelated mailbox history by selecting only the owning session, preserving duplicate matching and global administrative listing.
- Fixed an idle goal repeatedly asking the Supervisor every few seconds while agents ran: the goal's automatic `wait_agent` returned `Wait slice timed out` immediately because the 25-minute slice was still measured from the finished turn's last model request; the slice now ends with the turn.
- Fixed `wait_agent` crashing Pi with an uncaught exception when dead-runtime reconciliation, terminal-outbox delivery, or the tracked-agent read failed on a poll or deadline tick; the wait now ends with `Wait failed: <message>` like other wait errors.
- Fixed session autoname failing with `Claude bridge launch requires the current Pi session cwd` by passing the title request's captured session cwd on every attempt, including retries.
- Fixed session autoname failing on claude-bridge with `prompt-capture: no capture for this ... system prompt`: the title request is now marked as an uncached one-off call (`cacheRetention: "none"`), which claude-bridge routes outside the session like Pi's summarizer calls.
- Fixed viewed sub-agents showing `effort off` while running at another effort: spawned children now record their starting effort (the profile's level, else `medium`) and publish their effective model and clamped effort to the agent record at run start and on every model or effort change.
- Fixed failed interactive startup model continuation leaving the normal input loop unavailable; the error is reported and built-in local commands, extension commands, and plain prompts remain usable in the same session.
- Fixed partially streamed assistant responses disappearing when incoming steering interrupts a model request, including around Supervisor pending-input notices; the interrupted reply is retained instead of replaced by an empty message.
- Fixed `pi -p` dropping final assistant text when a later textless `end_turn` call completed the current prompt; it now prints that current-prompt text without reusing stale prior-prompt output. JSON output remains unchanged and errors still exit nonzero.
- Fixed OAuth refresh races that could lose a rotated refresh token and get the account's token family revoked (for example OpenAI Codex `refresh_token_invalidated`): a successful refresh is now persisted even when the auth lock is compromised before the write, and sync auth-file locks (used by every process start) share the async lock's 30-second stale threshold, so they no longer steal a refresh lock held for more than 10 seconds.
- Fixed failed OAuth token refreshes at request time to report `Authentication failed for "<provider>": <refresh error>. Run '/login <provider>' to re-authenticate.` for main sessions, sub-agents, and the Supervisor, instead of forwarding no key and surfacing the misleading `No API key for provider` error. Model discovery still skips providers whose refresh failed.
- Fixed Escape in the settings menu (and any other dialog) interrupting the active turn: kitty key-release events no longer reach the global interrupt and agent-slot listeners after a dialog closes on key press, and any focused non-editor component now owns its `tui.select.cancel` key without per-dialog exemptions. The scoped-models selector now cancels via `tui.select.cancel` instead of a hardcoded Escape.
- Fixed `--refresh-models` silently succeeding with bundled models after an OpenRouter fetch failure. It now retries only transient network and HTTP failures, honors `Retry-After`, reports failures with a nonzero exit, preserves the existing cache on fetch failure, and fails when the fetched catalog cannot be persisted.
- Fixed selected live-child `/model`, model cycling, and `/effort` controls being unavailable because the production child-session binding omitted the child model/thinking accessors and mutations; controls now operate on the child session without changing main-session settings.
- Fixed child provider failures being reported as completed with inherited parent text; child failures retain the provider error, and summaries use only current child output, including after compaction.
- Fixed `wait_agent({})` exceeding its 25-minute absolute deadline after laptop suspend: the existing three-second coordination poll now rechecks the wall-clock deadline after terminal and coordination checks, preserving their precedence and leaving child agents running.
- Fixed user, custom-message, and tool-result images disappearing from later model requests after an assistant completion. Images remain in context across tool calls until normal compaction removes their messages.
- Fixed `send_agent_message` failures omitting the attempted agent ID or supplied session ID; errors now retain both routing context and the underlying reason.
- Fixed a loop timer retaining stale extension context when a model starts a loop after shutdown begins but before session disposal; shutdown now terminally closes the controller and rejects that late start.
- Fixed spawned and attached child completion disposing extension contexts without `session_shutdown`, which could leave a child loop timer running and crash the supervisor; child cleanup now shuts down extensions before disposal.
- Fixed steering submitted after manual compaction completion becoming permanently queued while its resumed turn waited on a tool: compaction state and turn-start exclusion now end before resumption, so the message uses normal steering delivery and wakes `wait_agent`.
- Fixed a cancelled turn's post-run handler racing manual-compaction resumption: while the resumed turn streams, the original handler defers without consuming queued follow-up or starting a duplicate continuation.
- Fixed abandoned non-resident zero-message sessions accumulating in control SQLite and occasional transcript files: teardown/replacement removes them after shutdown delivery, and startup sweeps only dead fileless rows while preserving live, resident, archived, message-bearing, and recovery-persisted sessions.
- Fixed startup cleanup loading every session's message-search text: it now reads only active main zero-message candidate IDs and paths before applying the existing resident, file, liveness, and deletion checks.
- Fixed Escape in `/scoped-models` interrupting an active model response instead of closing the selector.
- Fixed active-session selector renames and clears updating SQLite without synchronizing runtime state; they now update the active runtime name and emit `session_info_changed` so the footer, terminal title, and extensions stay current.
- Fixed `pi control send --help` and `-h` enqueueing the literal text as an incoming prompt; the send subcommand now prints usage to stdout and exits 0 without queueing or signaling.
- Fixed concurrent session lifecycle transitions disposing a replacement runtime without its own `session_shutdown`, which could leave recurring loop timers reading stale extension context; runtime-owned replacement, reload, relocation, restart, import, and quit transitions now serialize, including deferred cwd relocation.
- Fixed in-turn compaction dropping the main working status; streaming sessions now restore `Thinking...` while the prompt spinner remains active after compaction ends.
- Fixed child cancellation remaining stuck in `cancelling` when a detached descendant terminalized out of process, including recovery after `restart_self` supersedes the prior same-PID runtime incarnation.
- Fixed subagents waiting indefinitely after their turn ended while directly owned detached Bash/Pyrun jobs remained active; terminal paths now cancel only active direct children with `parentId` set to the subagent, `agentType: "background"`, `worker.adapter: "runtime"`, and `detached: true`, persist that silent policy across supervisor restart, retain terminal outbox evidence, and suppress only terminal-notification projections, runtime terminal transport, and `detached_tool_call_completion` entries. Main-session jobs and direct `close_agent` cancellation retain normal notifications.
- Fixed durable Pyrun cancellation killing only the nested runner while leaving its child processes alive; Linux cancellation now terminates inherited process-group members without detaching the nested runner from the durable wrapper.
- Fixed tool gate, approval-review, and interactive approval waits consuming the 20-minute model-thinking deadline; the deadline now clears before those waits while post-tool model phases still receive a fresh deadline.
- Fixed reported npm vulnerabilities across direct and transitive dependencies by upgrading `minimatch`, `undici`, `vitest`, `protobufjs`, `shell-quote`, `postcss`, and `nanoid`, regenerating shrinkwrap and install locks.
- Fixed `change_working_directory` in mixed tool-call batches relocating persisted session state while the active runtime and multi-agent store remained on the previous cwd and session path, which could make later `wait_agent` calls resolve missing store references.
- Fixed active tool cards triggering recurring global transcript redraws for elapsed timing; live elapsed time now updates through the partial working-status region, while completed tool cards retain final duration.
- Fixed Escape failing during `Waiting for Supervisor…` and Supervisor `Thinking...`: global interrupt routing now cancels pending or claimed durable reviews, stops client retries, aborts resident evaluation, clears the loader, and fences late decisions.
- Fixed concurrent agent enrichment consuming the 15-second subprocess budget under local embedding contention; first-party `claude-memory-enrich` subprocesses are now queued per Pi runtime.
- Fixed active Claude-memory enrichment surviving session shutdown/restart and becoming direct-child zombies; shutdown now terminates active children and waits for close before process replacement.
- Fixed stale overflow checks discarding a post-compaction Envoy 507 response when it shared the compaction millisecond; persisted session-branch order now takes precedence over timestamp ties, while repeated 507 recovery remains bounded to one retry.
- Fixed optional binary-backed tools and approval hooks registering when their external executables are unavailable; affected first-party extensions are now absent from startup inventory, while built-in structural tools are filtered from each runtime registry.
- Fixed AgentSession event delivery so every listener registered when an event begins receives it, even if an earlier listener unsubscribes during its callback.
- Fixed unfinished Bash restore to wait for a matching persisted live detached runner instead of launching a duplicate; only terminal `lost_runtime` permits one replacement, while completed, ordinary failed, cancelling, and aborted jobs replay terminal results without rerun.
- Fixed Envoy HTTP 507 request-buffer failures to use oversized-request overflow recovery: compact the context and retry once, without ordinary transient retry or repeated retries of the unchanged request.
- Fixed `AgentSession` continuation after a terminal tool-result tail to process messages queued by `agent_end` handlers before issuing a blank continuation.
- Fixed goal error-status scheduling to avoid reporting a terminal continuation skip while `ExtensionContext.hasActiveRetry()` is true; retry exhaustion or cancellation reports the settled reason instead.
- Fixed resident Supervisor approval reviews reusing a prior user request for later tool calls; each review now reads the current agent-loop context.
- Fixed read-only and workspace-write bwrap DNS when `/etc/resolv.conf` targets an otherwise unmounted path by mounting only its canonical target file read-only, without broad `/run` exposure.
- Fixed read-only and workspace-write bwrap runner startup for symlinked script launchers with external absolute shebang interpreters by mounting the interpreter, Python virtual-environment metadata/site-packages, and external base-runtime paths read-only without rewriting the resolved launcher command.
- Fixed sandboxed Pyrun startup for symlinked external runner commands by resolving and mounting the canonical executable target before invocation.
- Fixed resident-service deployment to skip rewriting and reloading an unchanged Supervisor unit while always removing Architect, restarting Supervisor, and checking service health.
- Fixed multi-agent status formatting so only the `multi-agent: ` prefix is dimmed while the `proactive` or `explicit` mode remains normal.
- Fixed `list_sessions` and its shared broadcast inventory to expose only non-archived main sessions, excluding `archived_at IS NOT NULL` and `is_subagent = 1` rows regardless of `include_ended`; child rows of archived parents are excluded without changing archive write semantics.
- Fixed child-runtime authorization after reopening a historical subagent transcript: live child runtimes cannot restart Pi, explicit current runtime child identity remains authoritative, and `is_subagent` transcript provenance alone no longer blocks a session opened as the main orchestrator from main-thread controls.
- Fixed successful live compaction display to render exactly one enriched generated summary before kept and post-compaction transcript entries, omit compacted-away entries, and make active-branch `/tree` user-only mode show the summary followed by retained and later prompts without changing other filters or pre-compaction trees.
- Fixed `/model` and other tall temporary selector dismissals so Escape restores the editor and footer at the terminal bottom instead of leaving the viewport shifted upward (`packages/tui/test/root-compositor.test.ts`: "restores bottom anchoring after a tall editor replacement closes with Escape").
- Fixed root renders triggered by invisible assistant stream updates: hidden thinking, partial tool-call events, and hidden main-session message updates while viewing a child are now skipped, while visible text/thinking and final message rendering remain unchanged.
- Fixed interactive Pi exhausting memory on dense Pyrun console streams by reading durable artifacts in bounded chunks and coalescing live updates while retaining the complete append-only output artifact.
- Fixed PyrunRunnerClient parsing of large newline-free JSONL stdout chunks to avoid quadratic buffering, preventing restored-child large-output timeouts and OOM while preserving ordered protocol handling.
- Earlier compacted-child recovery refreshed parent-journal admissions and repaired them from full JSONL. The approved Control-DB-only restart contract supersedes that mechanism; compaction must not gate child recovery on historical journal records.
- Fixed lifecycle mutations reserving SQLite's writer slot during ownership/lifecycle validation and detached-cancellation payload preparation; validation and payload serialization now run before the transaction, while exact snapshot revalidation keeps lifecycle and cancellation persistence atomic.
- Fixed steering mutations reserving SQLite's writer slot during agent, ownership, transition, listener, and mailbox-payload preparation; validation and agent serialization now run read-only, while a validated generated-ID mailbox template is completed inside the atomic transaction only after counter allocation, so rollback preserves numbering and agent/mailbox persistence.
- Fixed steering delivery reserving SQLite's writer slot during agent, ownership, transition, and canonical message validation; exact agent and message snapshot revalidation now keeps delivery's coupled row updates atomic, with updated payload serialization completed before lock acquisition.
- Fixed terminal mutations reserving SQLite's writer slot during ownership, replay, transition, and descendant validation; read-only preflight now precedes the transaction, including updated-agent serialization, while commit-time recursive descendant CAS preserves exact ownership and atomically persists the terminal agent and outbox row.
- Fixed detached-job finalization reserving SQLite's writer slot during ownership/path lookup, replay, lifecycle, and descendant validation; read-only preflight now resolves one exact owner path and prepares detached transport JSON/routing, while commit-time uniqueness and recursive descendant CAS atomically persist the terminal agent, outbox row, and direct insert of the prepared transport payload.
- Fixed detached Bash and Pyrun allocation reusing retained artifact directories when persisted IDs collide; allocation now advances to a free directory and preserves retained evidence.
- Fixed unfinished foreground Pyrun recovery so dead runners preserve artifacts, replay durable terminal records, report `lost_runtime` when necessary, and never rerun submitted code.
- Fixed durable foreground Pyrun wrapper failures leaving child agents indefinitely on `Waiting for tool: pyrun_eval`; pre-detach `.runner-error` sidecars now settle only after already-present artifact bytes are drained so canonical success/error records take precedence, surface nonempty sidecar text, report empty sidecars explicitly, and terminate only the exact still-live foreground runner identity.
- Fixed full-access detached Pyrun dropping parent environment variables while preserving manifest secrecy; sandboxed `inheritEnv: false` behavior remains unchanged.
- Fixed runtime-mailbox claim, delivery, and dead-claim recovery payload preparation from reserving SQLite's writer slot; transition serialization now runs before each short transaction, which retains only authority revalidation and exact-payload compare-and-swap under the lock.
- Fixed attached ownership acquisition and Architect/Supervisor claim result mapping to keep payload serialization and public result conversion outside the SQLite writer transaction.
- Clarified lifecycle-protocol migration as an intentional atomic writer fence: after quiescence-state revalidation, legacy payload enumeration, transformation, validation, serialization, and rewrites remain coupled inside the migration transaction.
- Fixed the TUI footer showing a stale model and thinking level after `/model`, model cycling, or the model selector mutates the viewed live subagent; the footer override now refreshes from the live session immediately instead of waiting for the next transcript reload.
- Fixed selected-child footer rendering requiring a live mutation capability: read-only display now reads the selected child session data, while model/thinking changes and steering retain their mutation guards.
- Fixed subagent (spawned or attached) model and thinking level changes overwriting the global `settings.json` defaults (`defaultModel`, `defaultProvider`, `defaultThinkingLevel`); agent sessions now persist changes only to their own session.
- Fixed compaction and branch summarization failing on claude-bridge with prompt-capture errors by marking summary requests as uncached one-off calls (`cacheRetention: "none"`).
- Fixed `attach_session_agent` by path losing the session's display name; attached agents now default to the control-DB session name, then the original sub-agent name, before `Session <id>`.
- Fixed malformed persisted process identity JSON breaking lifecycle traces; invalid relay mailbox data now reports a contextual error.
- Fixed interactive mode exiting with `pi exiting due to uncaughtException` when a submitted command or async keybinding rejected, such as `/continue` without a selected model or valid credentials; the error now appears in the chat.
- Fixed Ctrl+C (`SIGINT`) during `pi -p` or RPC mode leaving a running Bash tool command alive; Pi now kills the command's process tree, disposes the runtime, and exits with status 130.
- Fixed archiving from the session picker exiting Pi when the archive failed, for example after the transcript was already moved by idle archival; the picker now shows `Archive failed: ...`.
- Fixed the `edit` tool rewriting every line ending in a file with mixed CRLF/LF (or lone CR) endings; lines outside the edit now keep their original bytes.
- Fixed Pi exiting with a terminal width error when text was typed in the editor while the terminal was 3 columns wide or narrower.
- Fixed the `read` tool accepting `limit: 0`, which returned no lines and a continuation hint pointing back to the same offset; `limit` must now be at least 1.
- Fixed the `grep` tool returning matches from `.gitignore`d files in directories outside a git repository; it now applies `.gitignore` there like the `find` tool.
- Fixed `--mode` silently ignoring an invalid value (for example `--mode RPC`) and starting interactive mode; Pi now exits with `Invalid --mode value`.
- Fixed RPC `set_thinking_level` accepting an unknown level, which turned thinking off, saved `off` as the default thinking level, and reported success; it now returns `Invalid thinking level`.
- Fixed Pi exiting when the external editor (Ctrl+G) failed inside an extension editor dialog, for example when the temp file could not be written or the editor removed it; the dialog now shows `External editor failed: ...` and keeps the draft.
- Fixed Pi exiting when an extension `onTerminalInput` handler threw; the error is now shown and the input continues to the editor.
- Fixed piped stdin being glued to the CLI message (`echo "fix this error" | pi -p explain` sent `fix this errorexplain`); stdin, `@file` text, and the message are now separated by a line break.
- Fixed RPC `set_steering_mode` and `set_follow_up_mode` accepting unknown modes, saving them to global settings, and reporting success; they now return `Invalid steering mode` / `Invalid follow-up mode`.
- Fixed RPC `prompt` treating an unknown `streamingBehavior` (for example `"followup"`) as `steer`, which interrupted the running turn instead of queueing; it now returns an error. `set_auto_compaction` and `set_auto_retry` now reject non-boolean `enabled` values.
- Fixed very thin images (for example 5000x1) being omitted when resized for the model; the short side now stays at least 1 pixel.
- Fixed `pi @<directory>` (or an unreadable `@file`) printing `EISDIR`/`EACCES` and then hanging; Pi now reports the path and exits with status 1.
- Fixed the external editor (Ctrl+G) doing nothing when the configured editor program could not be started; the main editor and extension editor dialogs now show `External editor failed: could not start <editor>: ...`.
- Fixed resuming a session whose last write was cut off (for example by a crash or kill): the next entry was appended onto the partial line and lost, and later appends made the file fail to load with `Session file contains malformed JSONL entry`.
- Fixed the `read` tool counting a file's final newline as an extra empty line, which produced a false `1 more lines in file` hint and accepted an offset one past the end.
- Fixed `read` suggesting continuation past EOF when its head read returns a complete 10KB line followed only by the final newline.
- Fixed the `read` tool showing the line cut off by its 10KB head read of large files as a complete line and then pointing the continuation offset past it, so that line was never shown in full; a first line longer than 10KB now gets the `sed` hint instead of a fragment. Empty lines before such a cut line are counted, so the continuation offset always advances. A first line of exactly 10KB is shown in full.
- Fixed the `read` tool reporting a made-up line total (for example `Showing lines 1-2000 of 5121` for a 60,000-line file) when the first 10KB of a large file held more than 2000 lines; it now says `of file`.
- Fixed the `grep` tool with `context` printing a line twice when the context windows of two matches overlapped, and printing an empty line past the end of files that end with a newline.
- Fixed RPC `bash` running the literal shell command `undefined` (or a number) when `command` was missing or not a string, and adding that run to the conversation context; it now returns `command must be a string`.
- Fixed the `edit` tool's duplicate-match error showing a non-existent empty line after the last line of files that end with a newline.
- Fixed the `ls` and `find` tools accepting `limit: 0`: `ls` reported `(empty directory)` for a non-empty directory and `find` returned every result with a `Use limit=0 for more` hint; the limit must now be at least 1.
- Fixed the `grep` tool discarding all matches and returning only an error when ripgrep could not read some file or directory in the tree (for example `Permission denied`); it now returns the matches with a `Some paths could not be searched` notice.
- Fixed the `find` tool returning wrong paths when searching the filesystem root (`/etc/hostname` shown as `tc/hostname`), and when custom find operations such as the bwrap sandbox return relative paths for a subdirectory search (`a.ts` shown as `../a.ts`, or relative to the process directory).
- Fixed `grep` inside the bwrap sandbox printing shared context lines twice and an empty line past the end of files that end with a newline (the same defects fixed in the built-in `grep` tool).
- Fixed project settings replacing whole second-level objects from global settings instead of merging them, so a project that set only `agents.explore.thinkingLevel` dropped the global `agents.explore.model` (also `retry.provider` and `permissionRules.allow`).
- Fixed an invalid `keybindings.json` (for example a trailing comma) silently dropping every custom keybinding; interactive mode now shows `keybindings.json error: ...` at startup and after `/reload`.
- Fixed RPC `switch_session` with a path that does not exist creating a new empty session there and reporting success; it now returns `Session not found: <path>` and keeps the current session (archived `.zst` sessions still resume). `pi --session <path>` is unchanged.
- Fixed repeated compaction discarding the previous compaction summary when it split a long turn that the previous compaction had kept: the summary became `No prior history.` plus the turn prefix, so all earlier history was lost. The previous summary is now carried forward.
- Fixed large tool outputs losing their first lines before reaching the model: a full `read` of a file over 10KB, and other output truncated to the 10KB / 2000-line limit, exceeded the outer tool-result caps once the continuation notice was appended, so the caps cut the start again (a 3000-line file arrived as lines 229-1891 under a `Showing lines 1-1891` notice). The outer caps now leave 1KB / 10 lines of room for the notice.
- Fixed the `grep` notice for paths that could not be searched quoting the full ripgrep error: a deep unreadable path made the notice over 1KB, so the outer tool-result cap cut the start of the matches again. The notice now shows the last 160 characters of the error.
- Fixed the `edit` tool rejecting an `oldText` that occurs exactly once with `Found 2 occurrences` when another line differs only in trailing whitespace or Unicode quotes/dashes; uniqueness is now counted by exact text when no edit in the call needs fuzzy matching, and still by normalized text when one does (every edit then applies to normalized content).
- Fixed edits that change about 5KB or more losing their diff and patch: the tool-result cap replaced `details` over 11KB, so the diff was missing after a resume, a chat rebuild, and in HTML export. Details now have a separate 1 MiB storage cap.
- Fixed the `edit` tool accepting an `oldText` whose occurrences overlap (for example `}\n}` in `}\n}\n}`) as unique and replacing the first one; overlapping occurrences now count as duplicates.
- Fixed the `edit` tool inserting text at the start of a file when a missing whitespace-only `oldText` becomes empty after fuzzy normalization; the edit now reports text not found and leaves the file unchanged.
- Fixed Bash output losing a long newline-terminated line after rolling-buffer trimming; the result now retains the final bytes as a partial line.
- Fixed reopening compacted sessions replacing whole-session resume-list counts, first messages, and activity times with values from the retained slice; new messages now extend the authoritative metadata.
- Fixed RPC `interrupt` and interactive Escape dropping images from queued steering and follow-up messages when resubmitting them after abort.
- Fixed extension flag defaults to follow the first successfully loaded registration, including flags without defaults; failed factories no longer leave flag defaults behind. Explicit flag values still override defaults.
- Fixed `/clone` and `/fork` after `/cd` or `change_working_directory` returning the new session to the original working directory, so relative tool paths used the wrong project.
- Fixed HTML export showing a tree label that was later cleared.
- Fixed `loop` and `/loop` intervals longer than about 24.8 days firing after 1 ms (Node's timer limit); such intervals are now rejected.
- Fixed zero-output `length` responses at a full context window resetting the overflow-recovery guard and allowing repeated compaction retries; recovery now stops after one compact-and-retry attempt.
- Fixed indexed sessions disappearing from Current Folder, All, and Archived when the configured session directory contains dot segments.
- Fixed `--continue` selecting relocated sessions by their original header cwd instead of their current control-DB cwd.
- Fixed nested skill ignore rules matching only immediate children during skill and resource discovery, while preserving anchored patterns, negation, and escaped prefixes.
- Fixed `grep` context showing the wrong matching line when a file contains a bare carriage return; CRLF line endings still work.
- Fixed `/tree` branch summaries losing file-operation history from older messages excluded by the summary token budget.
- Fixed a Claude bridge tool-use turn becoming `aborted` in memory when its query failed or was aborted while the tool ran. The next request then left the turn out and sent its tool result alone, which `anthropic-messages` providers reject with `unexpected tool_use_id`.
- Fixed `close_agent` on an agent that had already finished reporting `runtime ownership unavailable`; it now says the agent already finished and has nothing to cancel.
- Fixed a resumed session with no stored model (one that never changed model) getting an arbitrary model. It ignored its transcript and used the current default model, or, when that was unavailable, the first available provider default (for example the deprecated `opencode-go/kimi-k2.6`). It now restores the model of its last model change or assistant message, else the default model. When that model is not available, the session gets no model and the reason (`Could not restore model ...`), never another model. Print and JSON modes exit with it. An RPC worker (such as a `pi server` worker, so `start_session` succeeds) starts without a model: `get_state` reports the reason as `modelError`, and `prompt` fails with it until `set_model` selects a model.
- Liveness checks now recognize a mapped native RPC worker even when its executable is not named `pi`. On POSIX Node, `pi server` no longer lets the runtime retry an invalid mapped executable through a shell.

### Changed

- Built-in `ls` calls now render as `ls` instead of `rtk ls`; execution still delegates to `rtk` when available and falls back to the filesystem implementation.
- Session persistence now caps tool-result text at 1 MiB without changing runtime messages; `pi sessions truncate-tool-output` safely migrates existing session files with timestamped backups.
- Clarified that `resume_session`'s optional `starter_prompt` accepts caller-provided instructions; runtime behavior is unchanged.
- Detached artifact cleanup now queries terminal agent records through an indexed `updatedAt` cutoff instead of traversing all session metadata and state; routine startup performs age cleanup directly and runs the full 2 GiB size-cap cleanup only when needed.
- `spawn_agent` success results now explicitly label the agent type and effective context: `Spawned <displayName> (<id>) [type: <agentType>, context: <fresh|inherit>]`.
- `spawn_agent` now inherits parent context by default when `context` is omitted; agent profiles can override that default, and the built-in reviewer profile remains isolated with fresh context.
- Changed browser agent runtimes to add the standard `read` tool alongside `browser-cli` and lifecycle tools even when a configured browser tool allowlist omits it; browser reads canonicalize every target and permit only paths whose realpath is under `~/AgentConfig/**`, allowing direct paths and in-tree symlink aliases while rejecting ordinary outside paths and symlink escapes. Spawned and attached browser sessions share the restriction; main and non-browser reads remain unchanged.
- Renamed the internal Pyrun multi-agent bridge from `createHostrunMultiAgentRequestHandler`/`HostrunMultiAgentRequestHandler` to `createMultiAgentPiRequestHandler`/`MultiAgentPiRequestHandler` without compatibility aliases.
- Highlighted the default footer's context percentage and total active `agents N` count while retaining dim styling for surrounding statistics.
- Changed Pyrun `cli.*` command guidance to use forwarding, exit-code-only `.run()` by default and explicit `.capture().run()` when structured stdout/stderr inspection is required.
- Resident Architect and Supervisor systemd services now run the installed Bun-compiled Pi binary.
- Changed Supervisor request clients on Linux and macOS to connect-or-spawn one detached resident automatically, serialize concurrent startup, reuse compatible externally managed services, and replace only incompatible Pi-managed residents; systemd remains optional.
- Resident Supervisor goal reviews now have a three-minute deadline, its file tools are limited to read/edit/write access inside the configured KB, and Bash/Pyrun remain unavailable.
- Changed built-in `read` and `grep` tools to skip generic approval prompts; Ask Me (`on-request`) now prompts only for approval-required tools.
- Resident Supervisor now awaits reload of its caller-provided resource loader before `createAgentSession`; with `noExtensions: true`, the explicit extension allowlist contains only the Supervisor mutation gate. Generic active-session compaction remains the default, and persistent Codex transcript overflow recovers through normal AgentSession compact-and-retry.
- Interactive status now shows `Streaming...` for the overall active agent run and reserves the elapsed `Thinking...` label for active provider requests; tool wait labels remain unchanged.
- Steering and terminal completion notifications from subagents or detached background jobs now interrupt an active model-thinking request and automatically continue with the new input; active tool execution remains uninterrupted and receives it before the next model call.
- `wait_agent({})` now returns a transient `wake_up` when steering is accepted for a snapshotted active agent during a live wait; persisted coordination remains detected by the three-second polling loop, the wake is not persisted or replayed, `wake_up` does not use SIGUSR2 or mailbox transport, the steering mailbox row remains persisted, and a terminal row observed at wake takes precedence.
- Main-session shared-channel delivery now wakes an active `wait_agent({})` immediately after the prompt is accepted and the recipient cursor advances; the wake returns the exact formatted coordination prompt, while terminal agent notifications take precedence.
- Approval hooks that return no decision now fall through to the configured Supervisor or human reviewer; explicit `{ block: false }` still short-circuits later approval review.
- Increased automatic backgrounding timeout for detachable Bash and Pyrun tool calls from 2 minutes to 10 minutes.
- Runtime mailbox messages now enter active turns through steering at safe checkpoints instead of accumulating as follow-ups between model calls; non-eligible messages remain durable until an eligible checkpoint or idle delivery.
- Shared-channel follow-up turns now retain extension provenance instead of entering the interactive editor's typed prompt history.
- Pyrun now renders submitted Python immediately in the tool call instead of emitting it as a synthetic tool result update.
- User rules now support runtime-scoped `rules/main/`, `rules/child/`, and resident-Architect-only `rules/architect/` directories; the public `createAgentSession({ rulesScope })` override takes precedence over runtime-role defaults, ordinary observer runtimes receive only shared rules, and the resident Architect loads shared plus `rules/architect/` rules. Architect findings are advisory hypotheses only: it does not issue commands, execution gates, stop conditions, operational sequencing, mandatory next steps, or reinterpret goal completion.
- Compaction now excludes goal-generated start, resume, and continuation reminders from summarization input while preserving them in the session log.
- Increased the selected background-agent log preview limit from 32 KiB to 64 KiB.
- The default system prompt now tells models to emit known independent tool calls together and serialize only calls with result dependencies.
- Detached runner terminal commits now retry only SQLite busy/locked contention across Node and Bun; disk-full, readonly, I/O, path, programming, and validation failures surface immediately.
- Pyrun evaluations now remain foreground executions without multi-agent rows until manual or automatic detachment; detachment creates exactly one durable runner-owned agent while preserving foreground progress and Pi bridge requests.
- Removed global multi-agent recovery leadership; each session has one supervisor owner, and dead-process recovery uses the exact persisted `(pid, startTimeTicks)` identity without cross-session contention.
- Persisted session agents now use the same recovery and shutdown behavior regardless of whether `spawn_agent` created a new session or `attach_session_agent` selected an existing session; origin remains construction provenance only.
- Replaced renewable dispatch reservations with exact Linux process ownership; lifecycle recovery checks `(pid, /proc/<pid>/stat startTimeTicks)` immediately, including PID-reuse protection, with no renewal timer or expiry takeover. Runtime ownership APIs and schema now use ownership terminology instead of lease/reservation terminology, and schema v12 migrates v11 exact identities without losing ownership.
- Renamed generic full-row agent upsert to the explicit `bootstrapMultiAgentAgent` API and made it reject owned lifecycle rows, restricting it to unowned bootstrap/migration data after production command families acquire process ownership.
- Transcript, mailbox/contact activity, and pinned-slot metadata now merge transactionally into the latest persisted agent snapshot without rewriting lifecycle/revision from stale store state; metadata updates no longer advance the lifecycle revision token, and restore no longer persists runtime worker-handle cleanup.
- Terminal completion and failure notifications now come from the delivery outbox after the agent row commits. Runtime transport uses canonical session-bound mailbox rows shared by direct tools and the Pyrun handler instead of duplicate per-dispatch and session-global mirrors. Outbox claims now expire and retry the same deduplicated notification, poison exhausted attempts, require claim-scoped acknowledgement, and clean retained delivered/poisoned rows after seven days. `wait_agent` keeps agent rows as terminal truth, supports simultaneous and late waiters, and on coordination wake returns and consumes all currently pending deliverable runtime-mailbox and shared-channel inputs with preserved sender/body formatting; mailbox rows become delivered and the shared-channel cursor advances so each distinct message is visible once.
- Lifecycle and terminal transactions now read/increment revision internally and validate exact process ownership. Tools no longer supply mutable revisions; duplicate transitions are idempotent.
- Removed attached-session recovery's direct `cancelling` to `aborted` rewrite; without exact-owner exit acknowledgement the row remains nonterminal for later ownership recovery.
- Routed selected-agent Escape, descendant cascade, and reserved-runtime shutdown cancellation through the same coordinator operation as `close_agent`; InteractiveMode no longer directly terminalizes or aborts store state. SQLite now rejects parent terminalization while any persisted descendant remains nonterminal.
- Routed `close_agent` for owned `spawn_agent` and `/bg` children through coordinator cancellation: commit `cancelling`, request runtime abort, wait up to five seconds, and commit `aborted` only after acknowledgement from the exact owner process. Hung aborts remain cancelling until dead-process recovery; foreign acknowledgements fail closed.
- Routed first-party `/bg` child-session job creation and startup through the same coordinator process-ownership path as `spawn_agent`, removing its direct store spawn/ramp authority.
- Routed production `spawn_agent` child creation and runtime startup through `LifecycleCoordinator`: child construction happens first, successful construction persists `running` revision 1 with exact process ownership, and construction interruption or failure persists `failed` revision 1 with error details. Sessionless orchestration fails closed.
- Removed store-only `spawn_agent`: spawning now fails before persistence unless an executable child-session factory or dispatcher is configured; dormant session attachment remains explicit.
- Added typed multi-agent runtime roles and constructor-entry capability validation: orchestrators require an issued execution capability, while child and non-orchestrator runtimes reject it.
- Added exact-process-owner nonterminal lifecycle transactions with legal transition checks and serialized SQLite contention semantics.
- Added an atomic exact-owner terminal lifecycle transaction that updates the agent row and inserts its pending delivery outbox row together.
- Added deterministic construction-failure and dead-owner recovery: interrupted construction persists `failed` revision 1, while a runner that dies before terminal commit becomes `failed/lost_runtime` from `running` or `aborted/lost_runtime` from `cancelling`.
- Added atomic terminal-outbox claim, retry, failure, and delivery transitions independent from agent-row wait queries.
- Added multi-agent terminal delivery outbox storage keyed by agent and terminal revision; the agent row remains the terminal source of truth.
- Added durable multi-agent runtime ownership keyed by session/agent and exact `(pid, startTimeTicks)` identity, with atomic compare-and-release and no lease ID, expiry, renewal, fencing epoch, or recovery-owner field.
- Fenced persisted multi-agent lifecycle schema activation by control-DB protocol version: newer schemas are rejected before initialization and upgrades require all Pi runtimes to be quiescent.
- Removed the multi-agent artifact registry, IDs, persistence, and `agent_artifacts` tool. Mailbox and completion attachments now use validated absolute `fileRefs` paths, and background Bash/Pyrun logs remain visible through direct file references. A durable control-DB schema migration cleans legacy persisted `artifactIds` and `artifactRefs` fields once, then installs SQLite INSERT/UPDATE triggers so older binaries cannot reintroduce them.

- Changed interactive tool result display to retain the first and last 50 logical output lines with an omission marker while preserving full model context, and to hide successful `grep` results while keeping calls and errors visible.
- Changed `wait_agent` from a per-agent `{ agentId }` call to a zero-argument wait-any tool. It immediately consumes every pending terminal notification already waiting or waits for any agent active at invocation to reach terminal state; the direct tool returns the drained completion/status set while Pyrun `pi.agents.wait()` returns `null`.
- Split agent notification waiting from notification consumption so internal callers can wait for terminal or coordination input without consuming completion delivery; `wait_agent({})` preserves its existing behavior by composing both operations.
- Changed the default interactive `Thinking...` working ticker to show elapsed duration and leave active tool-wait messages in control of the working row.
- Changed production-created `spawn_agent` children, `attach_session_agent` runtimes, and `/bg` background jobs to exclude the goal extension and goal-state seeding; attached sessions may retain existing goal metadata, but it is inert. Child prompts remain validated before dispatch and `spawn_agent` rejects blank prompts before creating an agent record.
- Split the `/approvals` LLM preset into `LLM Approved (and deny)` for autonomous denial and `LLM Approved (and ask)` for supervised human escalation.
- Changed LLM-approved tool review to use synchronous resident Supervisor decisions, with service failures escalating to native human review.
- LLM-approved presets now auto-approve inherently read-only built-in file and code-navigation tools after extension and permission hooks, without consulting the Supervisor or prompting the user.
- Changed goal completion and guarded `agent_end` continuation to require resident Supervisor `complete`, actionable `continue`, `pause`, or `error` decisions.
- Changed `/goal <objective>` to replace the active goal by default and removed the replacement flag.
- Changed the LLM-approved tool reviewer to allow bounded-risk coding-agent commands, including `/tmp` cleanup, while still denying catastrophic system, credential, irreversible data-loss, or unrelated external-side-effect actions.
- Changed the `pi -r` and `/resume` Archived session scope to preserve recent ordering instead of promoting named sessions; Current Folder and All scopes still promote named sessions first, and names remain displayed.
- Changed the `pi -r` and `/resume` session selector default sort to recent sessions.
- Changed project skill auto-discovery to include `.agents/skills/`, `.codex/skills/`, and `.claude/skills/` in ancestor directories above the git repo root.
- Changed Pyrun `run.*`/`run.cmd` to return only an integer exit code while emitting stdout/stderr through tool output; use `cli.*` when a captured `CommandResult` is required.
- Changed automatic agent-level retries for main and child sessions from fixed 10-second gaps to exponential backoff: `retry.baseDelayMs` defaults to 30,000ms, nominal delays double to the new `retry.maxBackoffMs` default of 300,000ms, then ±20% jitter is applied and clamped to that cap. Existing custom `baseDelayMs` values now set the initial exponential base rather than a fixed gap. The budget remains 30 retries after the initial request; the cap limits each wait, not total wall-clock time. `auto_retry_start.delayMs` reports the sampled wait; cancellation, success reset, interactive spinner continuity, and provider-level `Retry-After` handling remain unchanged. See [retry settings](docs/settings.md#retry).
- Cached session-derived footer statistics until session data changes, reducing repeated render work.
- Coalesced partial tool-output renders within 50ms to reduce terminal redraws during rapid updates.
- Changed interactive tool execution rendering to use `AgentEvent` start/end timestamps for elapsed durations.
- Removed per-message `runtime_mailbox_messages` state. Canonical `multi_agent_mailbox_messages` rows now own routing, exact-process claims, failures, and delivery acknowledgments; listener rows only resolve and wake runtimes. Schema v14 migrates legacy routing, preserves canonical terminal state, safely releases legacy claims, and drops the old table without a compatibility path.

### Fixed

- Fixed cwd relocation of compacted sessions rewriting only the in-memory active slice, which dropped summarized ancestors and caused `broken active parent chain` errors after restart; already-affected retained-slice files now reopen when the omitted ancestor precedes the latest compaction boundary.
- Fixed saved-session previews and title fallbacks to ignore extension-generated internal prompts and use the first actual user prompt.
- Fixed text-only `end_turn` continuations allowing the model to continue or infer a new user request; the immediate follow-up now instructs the model to terminate without repeating or continuing, and remains runtime-only.
- Fixed packed Node and Bun package CLIs failing at startup because first-party extension modules were emitted outside the published runtime tree; local release builds now smoke-test installed CLI startup and detached Pyrun runner loading.
- Fixed the selected subagent footer showing effort as off when the transcript lacks an initial thinking-level entry; it now prefers persisted child settings and agent snapshot metadata before the transcript fallback.

- Fixed repeated `manage_goal set` updates persisting duplicate copies of unchanged active scope when the Supervisor restates the current objective; exact repeated current-objective blocks now collapse before persistence.
- Fixed completed agents losing their visible `agent_viewer` summary when a tool-only `end_turn` call followed the agent's final text response.
- Fixed `pi --supervisor` accepting prompts but rendering only `Supervisor response recorded.`; advisory structured responses now expose and render their answer text in the live resident console.
- Fixed `pi --supervisor` and `pi --architect` rejecting a new console while an older client remained attached; the newest console now takes ownership and disconnects the previous client without replacing the resident service session.
- Fixed duplicate-turn recovery rendering the repeated assistant response and internal `end_turn` nudge in live InteractiveMode or resident-console chat; runtime context and persisted messages remain unchanged.
- Fixed the built-in `grep` tool allowing a single ripgrep JSON match record to grow without bound; searches now apply the existing 10KB output bound before JSON parsing.
- Fixed `search_current_session_history` matching assistant and tool content such as skill listings or clipboard paths; matching now searches user-message content only, while requested neighboring context entries may still include other entry types.
- Fixed oversized single-line tool output persisting unbounded session JSONL payloads, including fork, rewrite, relocation, and legacy migration writes.
- Fixed `manage_goal set` queuing a duplicate continuation during an active turn; `/goal set` still queues the required reminder when busy, and raw goal continuation follow-ups now render as `goal` instead of `unknown`.
- Fixed transient resident Supervisor goal-review timeouts stopping continuation after one request; goal reviews now retry with bounded exponential backoff before surfacing an error.
- Fixed setting a goal during an active turn persisting the objective without starting its required follow-up round.
- Fixed durable foreground Pyrun polling from repeatedly rereading growing partial JSONL records, which could amplify large console output into tens of GiB of resident memory after a session restart.
- Fixed session recovery after its stored cwd was deleted to use the nearest existing parent of the current cwd instead of offering a deleted path.
- Fixed attached-agent recovery passing a deleted persisted child cwd into runtime creation; recovery now reports the agent and missing path before runtime creation.
- Fixed exec-in-place Pi restarts leaving active `steering_pending` ownership tied to the prior runtime incarnation; resumed supervisors now reclaim same-PID ownership and continue steering recovery.
- Fixed session relocation from reusing detached Bash/Pyrun artifact IDs when returning to a previously used working directory.
- Fixed `spawn_agent` silently inheriting the parent model for unknown explicit agent types.
- Fixed `pi --session <id>` treating sessions from another worktree in the same Git repository as different projects; worktrees sharing a Git common directory now open directly, while different projects retain fork confirmation and an affirmative response completes without hanging.
- Fixed Pi session-shutdown indexing to run directly as detached non-blocking work and persist output under `$XDG_CACHE_HOME/claude-memory/pi-index.log`; removed the obsolete external hook configuration.
- Fixed `change_working_directory` ending the active agent turn instead of continuing it after the directory change; intermediate `agent_end` events now identify the cwd-relocation handoff so idle extensions defer until the continued turn settles, and `/run-plan` restores its active plan across the runtime rebuild.
- Fixed `change_working_directory` leaving its in-flight tool call without a terminal result when changing directories; the result is now emitted and persisted before the change takes effect.
- Fixed unsandboxed bwrap file-tool overrides retaining process startup cwd after session relocation or restart instead of resolving relative paths from current extension-context cwd.
- Fixed idle terminal-outbox claims acquiring the shared `control.sqlite` writer lock; claims now probe eligibility read-only, recover stale claims only inside the write transaction, and atomically select and claim pending rows with `UPDATE ... RETURNING`.
- Fixed idle Architect request polling acquiring the shared `control.sqlite` writer lock; polling now probes pending or stale-claimed work read-only, while stale recovery and bounded batch claiming remain one immediate transaction.
- Fixed Architect claim renewal issuing one write per request ID and allowing duplicate IDs to repeat the renewal; renewal now deduplicates IDs, uses one set-based update, and validates all requested claims atomically while accepting completed rows.
- Fixed idle Supervisor request recovery acquiring the shared `control.sqlite` writer lock; recovery now probes for expired or claimed work read-only, while expired-request completion and claimed-request requeue remain one immediate transaction.
- Fixed generic agent bootstrap acquiring the shared `control.sqlite` writer lock before rejecting process-owned rows; bootstrap now rejects those rows from read-only state and uses one ownership-guarded upsert for unowned rows.
- Fixed runtime-owned child creation acquiring the shared `control.sqlite` writer lock for pure payload, ID, lifecycle, parent-ID, and serialization validation; parent lifecycle and uniqueness now preflight read-only, while commit-time exact-parent CAS preserves atomic child-plus-ownership persistence.
- Fixed attached-agent creation acquiring the shared `control.sqlite` writer lock for pure payload, ID, origin, lifecycle, revision, and serialization validation; parent lifecycle, permission, and uniqueness now preflight read-only, while exact-parent CAS preserves atomic insertion.
- Fixed failed-child creation acquiring the shared `control.sqlite` writer lock for pure payload, lifecycle, revision, parent-ID, and serialization validation; commit-time exact-parent CAS preserves atomic failed-child-plus-terminal-outbox persistence.
- Fixed concurrent multi-agent agent and message ID allocation using a read/increment/upsert sequence that could race; allocation now uses one atomic incrementing upsert with `RETURNING`, preserving unique contiguous values under concurrent workers.
- Fixed resident Architect and Supervisor metadata rewrites growing without bound and holding the shared `control.sqlite` writer lock long enough to disrupt terminal-outbox delivery.
- Fixed multi-agent activity, transcript, and slot metadata updates reserving the shared `control.sqlite` writer lock for validation; updates now validate read-only, retry bounded exact-payload compare-and-swap writes, and guard activity writes by exact persisted ownership in the update predicate.
- Fixed agent detachment validation waiting behind an unrelated `control.sqlite` writer; detachment now rejects stale or foreign exact ownership without side effects, while valid marks commit the detached state and revision atomically and repeated marks remain idempotent.
- Fixed reopening a source session whose restored pending assistant tool-call batch contains any `resume_session` call to treat that batch as a completed terminal switch without appending a `toolResult`; ordinary batches without `resume_session` still continue.
- Fixed dead-detached-runtime reconciliation terminating Pi when another process held the shared SQLite writer lock; transient busy/locked contention now defers to a later reconciliation poll while other failures still surface.
- Fixed detached-runtime reconciliation holding the shared `control.sqlite` writer lock while scanning candidates and checking runner liveness; candidate preparation now runs read-only and each confirmed dead owner is revalidated and committed in its own short transaction.
- Fixed direct dead-runtime recovery holding the shared `control.sqlite` writer lock during supervisor, agent, owner, descendant, and process-liveness validation; recovery now preflights those checks and detached transport JSON/routing read-only, revalidates persisted supervisor/listener authority, exact owner and agent snapshots, and recursive descendant absence with commit-time CAS, then atomically persists ownership release, terminal state, the outbox row, and the prepared transport insert under the short lock.
- Fixed attached runtime ownership acquisition holding the shared `control.sqlite` writer lock during supervisor, agent, ownership, and process-liveness checks; existing exact ownership now returns read-only, while takeover revalidates snapshots before atomically updating ownership and agent revision.
- Fixed runtime mailbox listener registration holding the shared SQLite writer lock during process-liveness checks; registration now performs the check before a short revalidated listener/health commit.
- Fixed dead runtime-mailbox claim recovery holding the shared `control.sqlite` writer lock while scanning claims and checking claimant liveness; recovery now prepares candidates outside the lock and revalidates each candidate in a short per-claim commit.
- Fixed runtime-mailbox claim authority scans holding the shared `control.sqlite` writer lock; claim candidates now prepare outside the lock and revalidate exact authority and payload state in short per-candidate commits.
- Fixed unchanged runtime-mailbox routing acquiring the shared SQLite writer lock; unchanged routes now return from read-only state, while changed routes use bounded payload compare-and-swap retries before notifying the listener.
- Fixed multi-agent mailbox upserts holding the shared `control.sqlite` writer lock during parent-target, collision, and merge preparation; unchanged rows now return read-only, while changed or inserted rows revalidate exact parent and mailbox snapshots before one atomic upsert with bounded conflict retries.
- Fixed duplicate or conflicting stored runtime-mailbox enqueues acquiring the shared SQLite writer lock; existing rows now validate from read-only state, while absent rows use one conflict-safe insert and validate a concurrent winner without rewriting it.
- Fixed runtime mailbox delivery eligibility and ownership checks holding the shared SQLite writer lock; delivery now prepares candidates outside the lock and revalidates exact authority and payload state in short per-message commits.
- Fixed claimed and direct runtime-mailbox delivery updates taking an unnecessary immediate transaction; status transitions now use atomic compare-and-swap writes guarded by the observed payload and claimant identity.
- Fixed age-based session archival holding the shared SQLite writer lock while collecting candidates; archival now prechecks read-only and uses one atomic update that returns the same modified-time/path ordering.
- Fixed empty incoming-message claims acquiring the shared `control.sqlite` writer lock; the queue is checked read-only first, with the writer transaction reserved only when a pending message exists.
- Fixed process self-restart notices to persist exactly once as typed `self_restart` custom messages without being submitted as user prompts or included in session first-message, title-fallback, or search text.
- Fixed direct extension commands such as `/restart` rendering as in-transit user messages; ordinary prompt rendering is unchanged.
- Fixed restored interrupted `restart_self` tool batches masking their continuation behind the typed restart notice; `AgentSession.continue` now resumes the same session without a synthetic user prompt.
- Fixed `restart_self` recovery when the persisted session cwd was deleted; the same session now reopens at the nearest existing parent of the current cwd, preserving the typed notice and automatic continuation without a synthetic user prompt.
- Fixed `resume_session` targeting a session open in another live Pi process to reject before shutting down the caller, instead of dropping the caller back to the shell.
- Fixed goal-managed `wait_agent` wakeups to preserve visible coordination content, preventing shared-channel instructions from being discarded before Supervisor re-review.
- Fixed shared-channel deliveries being persisted and rendered as user messages; they now use the custom-message path with `customType: "shared_channel"` while retaining extension provenance and editor-history exclusion.
- Fixed consumed shared-channel follow-ups remaining in the pending queue preview after `end_turn`; the preview now clears when the custom continuation starts.
- Fixed OpenAI Responses early stream endings to trigger automatic retry instead of ending the agent run ([#6727](https://github.com/earendil-works/pi/issues/6727)).
- Fixed deterministic OpenAI Responses incomplete errors for legacy `max_output_tokens` and `content_filter` reasons to skip automatic retry, preventing repeated attempts of requests that cannot succeed unchanged.
- Fixed Escape in the branch-summary picker to cancel the picker without interrupting the active turn.
- Fixed Codex fast mode to hide footer status on unsupported provider switches while retaining its selected runtime tier, and to warn without disabling when a request payload cannot accept the selected service tier.
- Fixed runtime-mailbox-started turns that deadlocked after a tool call because post-tool coordination awaited the turn's own enclosing prompt drain.
- Fixed Supervisor compaction retaining the OpenAI cached continuation for the pre-compaction context, which could cause later approval requests to fail with context-window errors despite a small compacted transcript.
- Fixed the resident Supervisor eventually exceeding its model context window and reporting a misleading invalid response; the shared cross-request model context now compacts at 75% usage while preserving prior decisions and policies, and empty error responses surface the current provider error instead of stale prior JSON.
- Fixed resident Supervisor reviews producing invalid JSON-plus-prose responses; the model now returns decisions through one terminating structured `supervisor_response` tool call, while trailing text remains invalid.
- Fixed Supervisor goal continuations displaying both the visible provenance header and model-only XML wrapper; the TUI now shows one `[Supervisor]` header with a plain instruction body while retaining tagged model content.
- Fixed resident Supervisor idle CPU by replacing 100 ms SQLite claim polling with owner-only Unix-socket wake notifications while retaining SQLite as the durable request queue.
- Fixed Supervisor goal continuation instructions being rendered and delivered as unmarked user-authored input; they now carry visible and model-readable Supervisor provenance.
- Fixed literal resume-picker searches being buried among subsequence-only fuzzy matches; exact substring matches now appear first in Recent and Fuzzy sort modes.
- Fixed mixed quoted-phrase and fuzzy-token resume-picker searches to preserve Recent ordering.
- Fixed dead detached `running` jobs remaining active forever when their exact runner process exited while the parent session stayed live; reconciliation now commits `failed/lost_runtime` and its terminal outbox notification atomically.
- Fixed `wait_agent({})` to return and deliver every terminal notification already waiting instead of requiring one call per notification.
- Fixed Node development extension loading in clean worktrees by resolving workspace package aliases to source entries when built `dist` artifacts are absent.
- Fixed silent model inference, including post-tool continuation, being mislabeled as `Streaming...`; interactive status now remains `Thinking...` until the first visible assistant delta.
- Fixed process restarts, aborted turns, and Supervisor wait decisions incorrectly pausing active goals; only explicit goal pause actions now persist paused state, preexisting explicit pauses survive restart unchanged, and stale session metadata snapshots can no longer overwrite newer goal state.
- Fixed Pyrun console progress and final history retaining output beyond 300 actual newline lines or the 1 MiB UTF-8 byte limit (1,048,576 bytes), preserving its tail.
- Fixed `manage_goal complete` incorrectly reporting no active goal when the persisted goal was paused.
- Fixed detached Pyrun live-agent views hiding submitted source by persisting a permission-locked `script.py` artifact across running and terminal states and rendering it beside the output log in the live-agent view.
- Fixed explicit Architect requests lacking active-worktree context by accepting a validated absolute directory `project_path` (such as an active worktree), defaulting to the sender cwd, and directing Architect to read the authoritative relevant project spec.
- Fixed Supervisor idle loops by adding a typed `pause` goal decision for work that must wait instead of returning a no-op `continue` instruction.
- Fixed Supervisor goal reviews classifying recheckable external conditions as manual pauses; those conditions now use scheduled wait/re-review countdowns, while `pause` remains reserved for required user action or input that cannot advance automatically.
- Fixed Supervisor goal pauses stopping silently by appending a durable status message with the reason, including when user input is required.
- Fixed goal reviews waiting silently for up to three minutes; idle and completion reviews now show `Waiting for Supervisor…`, time out after 60 seconds, convert thrown failures into reason-bearing status, and display completion-pause reasons.
- Fixed `manage_goal pause` discarding its supplied reason; explicit pauses now persist and display a reason in tool output, startup notices, `/goal`, and the footer, reject missing tool reasons, and clear the reason on resume.
- Fixed interactive steering during an active goal so queued replacement input takes precedence over abort-driven goal pausing.
- Fixed idle runtime-mailbox polling repeatedly reopening and initializing `control.sqlite` and running terminal-outbox retention cleanup every three seconds; live sessions retain one process-local connection, run cleanup hourly, and use a thirty-second fallback poll alongside immediate signal wakes.
- Fixed foreground Pyrun monitoring synchronously reading `/proc/<pid>/stat` every 25ms; artifact polling remains responsive while fallback runner-liveness checks run every three seconds.
- Fixed `resume_session` allowing a session to resume itself, which tore down and recreated the same runtime context instead of rejecting the target.
- Fixed `resume_session` ID/name resolution repeatedly materializing the full session metadata table, causing sustained CPU and garbage-collection load on large session archives.
- Fixed opening a saved session scanning its JSONL transcript twice; cwd lookup now reads only the session header before the full transcript load.
- Fixed opening, continuing, or forking compacted sessions looping or exhausting memory when a reverse-read chunk began exactly at a newline; current-version loading now reverse-scans the active parent chain through `firstKeptEntryId`, retains only the active slice in memory, preserves the untrimmed transcript and immutable initial-cwd header on disk, restores current cwd/model/thinking from control SQLite, uses configured defaults without backfill when model/thinking metadata is absent, and rejects corrupt active JSONL while ignoring one incomplete trailing line.
- Fixed long tool loops deferring `next_model_call` steering until `agent_end`; each completed tool-result batch now delivers `after_tool_result` steering first, then `next_model_call` steering before the following provider request.
- Fixed `/debug` failing with a premature runtime-initialization error by injecting the process debug REPL into the first-party extension instead of resolving it through module-global state.
- Fixed resident Supervisor requests reusing stale or intermediate assistant text from the persistent transcript; response extraction now requires a non-empty successful terminal assistant entry produced by the current request.
- Fixed restored child runtimes leaving dead detached-job descendants stuck as running by binding child extensions and reconciling only direct persisted descendants through the normal dead-owner recovery path.
- Fixed interactive `/debug` bypassing the live-process REPL extension, replaced unsupported Bun `node:repl` usage with a runtime-neutral VM evaluator, and corrected settled audit outcomes, live session attribution, socket cleanup, listen recovery, and session-bound attachment.
- Fixed debug REPL evaluations completing after client disconnect without writing to the closed socket or crashing Pi; settlement and audit still complete.
- Fixed a stale selected-agent ID hiding main-session model-request events and leaving a static `Thinking...` label after the selected agent disappeared.
- Fixed selected agent views persisting after the selected child reached a terminal lifecycle; completed, failed, and aborted snapshots now clear the selected view automatically.
- Fixed extension UI reset/reload replacing active `Streaming...` or elapsed `Thinking...` status with a static `Thinking...` label.
- Fixed child runtimes registering the supervisor lifecycle-notification mirror, which could retain an invalidated child extension context and repeatedly break later terminal-outbox projection.
- Fixed supervisor restart corrupting an active child's context before its first assistant response: spawned child transcripts are now persisted before the agent becomes recoverable, and recovery rejects missing or session-ID-mismatched transcript files instead of creating a blank replacement session.
- Fixed idle runtime-mailbox delivery racing a newly started turn and failing with `Agent is already processing`; delivery now rechecks active-turn state under the turn-start lock and steers the message when needed.
- Fixed main and child sessions remaining in a model thinking phase indefinitely; each thinking phase now aborts after 20 minutes, with one automatic continuation per explicit prompt or continuation operation before timeout exhaustion reports failure and terminalizes child dispatches as failed; tool execution remains uncapped, and post-tool or steered model turns receive fresh deadlines without replenishing that allowance.
- Fixed compiled Bun runtimes leaking one `control.sqlite` file descriptor per database access because prepared statements survived connection close; statements are now finalized before closing so long-running detached jobs cannot exhaust descriptors and deadlock agent coordination.
- Fixed steering accepted at the completion boundary of a real tool turn remaining queued indefinitely after the agent loop had already performed its final queue check; idle steering now atomically starts a continuation without delaying RPC acknowledgment.
- Fixed owned child agents remaining in `cancelling` indefinitely when their prompt ignored runtime abort; cancellation now terminalizes them as `aborted` after the bounded settlement deadline and fences late dispatch results.
- Fixed goal continuation racing ahead of steering or follow-up input queued during asynchronous Supervisor review, which could create repeated quota-consuming goal loops.
- Fixed Escape failing to interrupt an active main LLM turn when autocomplete, an overlay, or another focused component consumed the key; queued steering messages now reach the interrupted turn replacement.
- Fixed runtime-mailbox-triggered turns deadlocking after a tool result by preventing the turn's checkpoint drain from awaiting its own enclosing mailbox delivery.
- Fixed production child and attached sessions exposing parent agent inspection and control tools, which allowed delegated workflows to mistake and cancel their own agent record.
- Fixed interactive tool elapsed ownership so pending components claim it only after timing hydration, both footer paths use the same predicate, and hydrated components render elapsed below compact or expanded call content.
- Fixed runtime mailbox messages being marked delivered after entering a volatile follow-up queue: busy or unauthenticated sessions now leave rows pending, while ready sessions select and mark rows delivered in one transaction before submitting them directly as active input.
- Fixed repeated stale extension-context failures while draining terminal agent outbox projections after session replacement or reload by making Pyrun dispose session-bound Pi request handlers during session shutdown.
- Added the RPC `interrupt` command and `RpcClient.interrupt()`, backed by the same session operation as interactive Escape: abort the active turn and resubmit preserved queued input, queueing it as steering if a background turn races in.
- Fixed redundant `detached_job_completed` supervisor notifications for attended Bash tool calls: terminal runtime-mailbox messages are now sent only for jobs explicitly detached from their waiting tool call (Ctrl+B, auto-detach, or Pyrun detach registration), tracked through a fenced `detached` lifecycle mark. Attended jobs deliver their result in-band without a mailbox wakeup.
- Fixed Escape losing queued steering messages when a background turn (e.g. runtime mailbox delivery) started before the main loop resubmitted them: main-loop input now queues as steering instead of failing with "Agent is already processing".
- Fixed resumed sessions relaunching Bash commands whose durable job was already cancelling or aborted for the same tool call.
- Fixed detached `running` and `cancelling` jobs remaining wedged after their exact runner died: startup globally reconciles rows whose dead runner identity matches the persisted worker handle, has no active descendant or replacement owner, and has no terminal outbox, regardless of parent-session liveness, without replaying artifacts, reparenting, mutating the owner agent, or duplicate terminalization.
- Fixed session-start recovery races: listener registration now completes before `session_start` (and registration failure prevents the event), a paused same-session recovery listener blocks foreign sweeps, and concurrent foreign peers serialize to one terminal commit.
- Fixed headless Pi fixture disposal skipping primary client, runner, provider, or temp cleanup when shared-session disposal failed; shared and primary cleanup now both run and failures are aggregated.
- Fixed session-load recovery never settling a wedged `cancelling` detached job: dead-owner recovery no longer requires the recorded owner session ID to match the current incarnation (every resume registers a fresh session ID, making that check unsatisfiable). Authorization rests on exact persisted runner ownership plus proof the owner process is dead, and a recovered `cancelling` agent settles as `aborted/lost_runtime`, honoring the recorded cancellation intent.
- Fixed a resumed session re-running a detached Pyrun job whose lifecycle was `cancelling`: on reload the job is now settled to `aborted` (killing any surviving runner) instead of being reattached or relaunched. The refusal also covers legacy manifests with no recorded `toolCallId`, which cannot be correlated to the replayed tool call.
- Fixed detached tool completion correlation by preserving the originating `toolCallId` in terminal job results and appending the matching completion entry after the immutable detached tool result in the caller JSONL.
- Fixed detached tools started by subagents so terminal notifications route only to their direct parent agent rather than the main thread.
- Fixed supervisor restarts leaving spawned agents stuck `running` by authorizing recovery against the process identity embedded in the registered mailbox listener.
- Fixed newly prompted attached sessions remaining `waiting_for_input` after runtime ownership was acquired; idle attachments now confirm `running` before prompt execution while recovered `running` and `steering_pending` sessions preserve their lifecycle.
- Earlier agents-core startup guarded missing session-manager context during compacted parent-journal restoration; that restoration path is superseded by the approved Control-DB-only restart contract.
- Fixed detached Pyrun cleanup leaving an orphaned `pyrun-jsonl` process by keeping the inner runner in its durable wrapper's process group.
- Fixed detached Pyrun runners reopening, configuring, and schema-checking `control.sqlite` on every 25 ms runtime-command poll; each runner now retains one process-local connection for its lifetime and releases it on exit without changing command or cancellation latency or lifecycle semantics.
- Fixed interactive Escape cancellation of a detached Bash/Pyrun agent always failing with `runtime_ownership_unavailable`; the persisted-detached cancel path no longer requires an `ExtensionContext` (which the lifecycle coordinator never used), so cancellation reaches the durable runner and settles.
- Fixed restored RPC and interactive sessions leaving interrupted post-tool model turns idle; session startup now continues from existing JSONL, and agent-loop continuation resumes a trailing unfinished tool call before requesting the model.
- Fixed restored Bash and Pyrun tool calls starting duplicate work: live durable runners are reattached, while dead runners cause the unfinished JSONL tool call to run again without recovery-specific persisted state.
- Fixed the bwrap full-access Bash override bypassing durable runner ownership and detachment support.
- Fixed terminal-outbox projection failures aborting unrelated canonical mailbox delivery.
- Fixed selected child-agent views showing a static thinking indicator without exact-runtime-owner-scoped thinking/tool phase timing.
- Fixed idle shared-channel delivery racing a newly started agent turn and logging an `Agent is already processing` coordination-drain error.
- Fixed Pyrun multi-agent lifecycle mirroring retaining a stale extension context after `/reload` replaces the session runtime.
- Fixed `RpcClient` startup/shutdown races so startup rejects when stop begins, stop rejects in-flight requests and waits for confirmed child exit, and failed forced termination retains the live child handle for safe cleanup retry.
- Fixed headless fixture cleanup to roll back partial startup, remove state even when process/server shutdown fails, preserve both scenario and cleanup errors, and reject waiters during or immediately after disposal instead of timing out or reading removed state.
- Fixed `deploy.sh` failing outside login shells when `USER`, `XDG_RUNTIME_DIR`, or `DBUS_SESSION_BUS_ADDRESS` are absent.
- Fixed completed persisted `end_turn` batches being treated as interrupted on resume; they now remain idle unless a running goal requests continuation, while unfinished interrupted turns still resume.
- Fixed interactive session resume stopping after a persisted tool result instead of continuing the interrupted assistant turn.
- Fixed detached Bash and Pyrun jobs from different supervisor sessions sharing stale artifact directories when their per-session agent IDs matched; artifacts are now session-namespaced and exclusively reserved before runner launch.
- Fixed detached Pyrun success and failure results losing the original invocation duration; durable settlement and completion notifications now use the shared tool lifecycle start timestamp.
- Fixed oversized streaming tool updates creating a new full-output temp file for every partial update; each tool call now reuses one spill file.
- Fixed lifecycle protocol migration reserving SQLite's writer before process-liveness checks: quiescence validation now runs read-only first, and the atomic migration fence revalidates the exact persisted listener, health, owner-table, and process-identity snapshot before converting legacy rows.
- Fixed same-PID `restart_self` upgrades failing lifecycle protocol activation: restart now tears down the current runtime before `execve`, and validated same-PID startup ignores only its pre-image PID while retaining quiescence checks for every other lifecycle writer.
- Fixed lifecycle ownership for one agent authorizing mutations on another agent owned by the same supervisor process; coordinator commands now bind ownership to agent ID and session path.
- Fixed dead-owner recovery terminalizing a parent while descendants remained active or stranding a dead parent after recovering its child, fixed zombie processes blocking exact-owner recovery before parent reaping, and preserved detached ownership/outbox authority across session relocation.
- Fixed dispatcher cancellation leaving the dispatcher signal live; dispatcher runtimes now register one abort handle and acknowledge exit through the normal lifecycle path.
- Fixed Pyrun activation persistence failures and supervisor crashes leaving a live runner permanently waiting after its running row was committed.
- Fixed Bash manifest persistence failures leaving a registered running row without same-call settlement, and fixed completed parents losing their terminal result while descendants remained active.
- Fixed child/attachment creation accepting terminal parents and runtime-mailbox steering discarding deferred parent terminal results; dispatcher cancellation now aborts its signal without fabricating exit acknowledgement on timeout, and cancelling parents retain their dispatch until slow descendants exit.
- Expanded lifecycle authority tests to reject direct production repository-writer calls outside coordinator and detached-runner authority modules, and removed generic production runtime-ownership acquire/release exports.
- Fixed pending steering being overwritten when a child dispatcher attempted to become `waiting_for_input`; SQLite now rejects idle/natural-completion commits from `steering_pending`, so delivery must return the agent to `running` before it can become idle or terminal.
- Fixed terminal completion delivery to use the committed agent row and exact owner identity; detached finalization now passes in-memory outcome and output metadata, while output artifacts remain diagnostic.
- Fixed dead-owner recovery and attached-runtime takeover trusting coordinator-supplied session identity alone; repository transactions now require a live registered main listener with the same supervisor session, exact process identity, and asserted session path.
- Fixed `close_agent` rejecting persisted detached Pyrun evaluations; persisted Bash and Pyrun jobs now derive their exact runner-control identity from the runtime worker and durable output label, then use the same runtime-mailbox cancellation transaction.
- Fixed detached Bash/Pyrun cancellation racing payload exit: when cancellation commits before direct exact-owner finalization, the repository treats the runner's exit acknowledgement as required and atomically records `aborted`.
- Fixed dead detached runners being reassigned to the supervisor before recovery; if a runner dies before terminal commit, exact-owner reconciliation records `failed/lost_runtime` from `running` or `aborted/lost_runtime` from `cancelling` without replaying diagnostic output.
- Fixed the interactive thinking elapsed timer to restart after each completed tool call instead of accumulating across the entire assistant turn.
- Removed Node-only SQLite lifecycle-authorization UDFs and triggers that crashed standalone Bun startup; lifecycle authority remains enforced by coordinator/repository construction, exact process-owner transaction predicates, and schema-version startup checks, with production source-scan checks retained as a static guard.
- Fixed uncaught CLI startup failures printing Node.js stack traces instead of a concise error message.
- Fixed extension-origin goal start and continuation messages appearing in the editor's typed prompt history after transcript rendering.
- Cancellation remains durably `cancelling` when a runtime abort callback throws; the failure is reported without bypassing bounded settlement or dead-owner recovery.
- Fixed GPT-5.6 Sol automatic compaction to trigger at exactly 272,000 context tokens, before requests enter the higher long-context pricing tier.
- Fixed non-supervisor agent runtimes to deny the `manage_goal` capability even when an external extension re-registers the tool; spawned, attached, `/bg`, and Architect runtimes now exclude it while supervisors retain it.
- Fixed disabled compaction handlers returning no result to fail explicitly without invoking built-in compaction.
- Fixed live session-ownership conflicts to explain that another Pi process has the session open, include its PID and verified cwd when available, and suggest starting or selecting another session.
- Fixed unknown slash commands to fail with `Unknown slash command: /name` instead of being sent to the model; idle and streaming Enter/Alt+Enter submissions render feedback inside the TUI without an uncaught stack, retaining editor history and subsequent input usability.
- Documented pending self-restart selection correction: persist current provider/model/thinking before teardown and ignore stale parsed launch selection only for validated restart handoffs; initial CLI overrides and child profile/session arguments remain unchanged. Implementation and real-process verification are pending.
- Fixed Codex paired-provider quota fallback to stay session-local without rewriting global defaults, require failed-message provider/model provenance, use narrowed quota matching, emit `model_select` source `fallback`, and continue the interrupted request without exposing retry state through the extension `agent_end` event.
- Fixed spawned child dispatches leaving steering pending when it races with end-of-turn completion; child terminalization now drains runtime coordination first.
- Fixed Ctrl+D session deletion leaving trashed sessions in metadata-backed resume lists.
- Fixed `AgentSession` prompt and continue turn-start TOCTOU races by serializing idle checks, compaction preflight, and the Agent core transition; racing steer/follow-up prompts are re-evaluated and queued instead of reaching a core busy error.
- Fixed Resident Architect requests being consumed by the ordinary shared channel, lost across service restarts, or racing the observer into `Agent is already processing` crashes: `ask_architect` now writes a dedicated durable SQLite queue, the Architect disables shared-channel draining and `broadcast`, replies through `send_agent_message`, preserves its transcript across restarts, atomically leases requests with renewal, and configures a connection-local SQLite busy timeout.
- Fixed cached session-derived footer statistics staying stale after context-recorded interactive `!` bash results.
- Fixed queued agent and shared-channel follow-up previews to show `Follow-up from <agent>: <first body line up to 50 chars>` instead of the raw `Follow-up: From:` wrapper.
- Fixed active tool elapsed timers disappearing when pending tool components are reconstructed.
- Fixed reconstructed pending child-tool cards showing a frozen elapsed duration; restored cards now continue from their persisted start time until completion.
- Fixed concurrent `./test.sh` runs destroying global Pi OAuth credentials by isolating each run with a unique temporary `PI_CODING_AGENT_DIR` instead of moving `auth.json` through a shared backup path.
- Fixed `/goal` terminal-turn handling: aborted or error turns leave the active goal intact without queuing a continuation; pending input takes silent precedence, while no-input aborts retain durable skipped status and errors use deferred skipped-status scheduling.
- Fixed `/goal` continuation after an assistant error: it now leaves the active goal intact without queuing a follow-up or showing the empty-response warning; skipped-status output is deferred until idle, canceled by retry start or pending input, and emitted once after retry exhaustion or cancellation.
- Fixed empty-response goal continuation to poll every second until the session is idle, canceling on goal changes, pending input, or shutdown.
- Fixed bwrap sandbox profiles to run Pyrun through the shared bwrap runner backend; sandboxed runners receive filtered environments, fake HOME, workspace-scoped mounts, and no Pi bridge capabilities.
- Fixed installed Pi silently preferring a mutable local Pyrun checkout over the deployed `pyrun-jsonl`; local runner use now requires the explicit command/PYTHONPATH override.
- Fixed cancelled detached Pyrun jobs leaving the evaluation and spawned commands running: background jobs now register abort handles, and runner shutdown terminates the full process group.
- Fixed selected-child views to identify the agent directly, report the selected agent or main thread after `/agents` selection, show the selected child's model and thinking level in the footer, and hide the main working loader without clearing unrelated status while a child transcript is displayed.
- Fixed active spawned-agent ghosts surviving in historical non-current supervisor stores: main listeners now freshly assert their exact session path and exact `(pid, startTimeTicks)` process identity, path relocation moves the assertion transactionally with the store, startup reconciliation retires non-Pi listener ownership before trusting asserted paths, and listener startup plus session-directory synchronization abort stores with explicitly ended (`pid: NULL`) health, replaced runtimes even after same-PID reuse, or duplicate paths differing from a trusted live assertion. Pathless and legacy timestamp-only heartbeats invalidate assertion trust and fail safe until re-registration; missing-health, attached, terminal, current live, and stale process-backed timeout records remain preserved.
- Fixed stale or future-dated heartbeat handling aborting spawned work or reviving reused PIDs: only non-future heartbeats inside the freshness window restore `ok`; inventory tools no longer claim listener or health ownership, lifecycle mutation preserves command-line-uninspectable processes while `SIGUSR2` requires verified Pi ownership, stale verified runtimes remain ineligible with `timeout` health until replacement is confirmed, concurrent replacement by a different live Pi PID is rejected, and relative source/build entrypoints are recognized as Pi runtimes.
- Fixed historical Pi sessions reappearing as live after session switch or PID reuse by retiring old main-session bindings, using runtime heartbeats instead of PID existence as positive liveness, filtering ended inventory rows, and keeping Architect/global inventory on the current session.
- Fixed multi-agent restart recovery to mark detached children `failed/lost_runtime` from `running` or `aborted/lost_runtime` from `cancelling` when their runner dies before terminal commit, restricted orchestration and supervisor-wide reconciliation to main runtimes, and prevented in-process children from replacing the same-PID supervisor listener.
- Fixed `broadcast` targeting historical session IDs after a session switch: it now selects the newest main-thread listener per PID before filters, then deduplicates historical metadata paths.
- Fixed Resident Architect snapshots to retain only the current main session per live Pi process without expiring long-running sessions or replaying historical/subagent session inventories.
- Fixed Resident Architect advice from treating a completed goal as a terminated session; `completedAt` is goal state only, and the model uses membership in its listener/health-prefiltered snapshot rather than goal fields as liveness evidence.
- Fixed shared-channel catch-up to batch all unread deliverable posts in order into one agent turn and retain them when batch delivery fails.
- Fixed shared-channel delivery to ignore and mark seen posts from subagent senders, preventing stale subagent processes from flooding main sessions.
- Fixed `pi -r` to keep the resume picker open and display the ownership error when the selected session is already open in another Pi process, instead of terminating Pi.
- Fixed `pi -r` and `/resume` to hide sessions that have no messages.
- Fixed `/continue` to submit completed assistant-ending transcripts for continuation and avoid errors on empty transcripts.
- Fixed compacted session context replay to drop retained orphan tool results when their tool-call messages were removed by the pre-compaction suffix byte cap.
- Fixed `/model` selector filtering matching unrelated models (e.g. typing `gpt-5.5` returning `gpt-5.4`, `gemini`, and `glm`): each query token is now scored against distinct candidate fields instead of one search string that duplicated the provider and id, so a token can no longer match by spanning repeated copies. Provider-priority ranking and space-separated fragment queries are preserved.
- Fixed the bwrap sandbox backend to avoid mounting host `/`, clear inherited environments, enforce workspace containment in file workers, run Pyrun inside bwrap without Pi bridge capabilities, and fail closed with a tool gate when `bwrap` is unavailable.
- Fixed `web_search` to use OpenAI's hosted search tool in the main Responses request, request live results, and abort stalled fallback requests with a clear timeout error while preserving user cancellation.
- Fixed auth migration to merge legacy `oauth.json` and `settings.json` credentials into an existing `auth.json` without overwriting current provider entries.
- Fixed self-restart in Bun binaries so the virtual `/$bunfs/root/pi` entrypoint is not replayed as a startup message.
- Fixed the required `end_turn` loop intercepting `"length"`-truncated responses before threshold compaction could compact and resume them.
- Fixed threshold auto-compaction to resume a `"length"`-truncated turn once instead of leaving the session idle with unfinished work.
- Fixed permission approval prompts to send non-expiring desktop notifications without exposing raw tool input.
- Fixed child agents waiting for input to create persistent parent notifications and non-expiring desktop notifications for Quickshell-compatible notification daemons.
- Fixed interactive terminal cwd tracking to emit OSC 7 for the active Pi session cwd, so new Ghostty tabs inherit restored or switched session directories.
- Fixed child-agent startup failures to notify the parent session instead of leaving failed spawned agents silent.
- Fixed agent inspection tool content to identify listed agents by ID, name, type, status, and lifecycle, and to show agent viewer status plus terminal summaries or errors.
- Fixed child-agent completion notifications to wake an idle parent session without waiting for another user prompt.
- Fixed child-agent completion notifications to use completed lifecycle mailbox messages instead of `waiting_for_input` idle notices.
- Fixed pending lifecycle notifications being stranded after startup or a transient mailbox enqueue failure: startup and `wait_agent({})` now retry mirroring before notification consumption.
- Fixed default extension footers to detach before session replacement invalidates their extension context.
- Fixed goal continuation to remove the numeric turn cap and stop only on completion or pending queued work; non-error empty final assistant responses now schedule one continuation after a 1-second bounded delay when the same goal remains active, the session is idle, and no messages are pending, with shutdown canceling retry timers.
- Fixed prompt history persistence to use the shared control SQLite database so concurrent Pi sessions append entries instead of overwriting each other; legacy rows are now trimmed and deduplicated read-only, blank migration input takes no writer lock, and nonblank migration uses one conditional bulk insert.
- Fixed skill invocations such as `/skill:<name>` and `/ship` appearing in Up-arrow prompt history during submission, persisted-history load, or session replay; other prompt and command history is unchanged.
- Fixed `Alt+1` through `Alt+9` agent slot switching to work while non-editor UI components have focus.
- Fixed startup model selection to skip unauthenticated saved defaults so configured local custom models can be selected instead ([#6231](https://github.com/earendil-works/pi/issues/6231)).
- Fixed Escape aborts to clear runs stuck in extension context hooks that ignore abort signals ([#6234](https://github.com/earendil-works/pi/issues/6234)).
- Fixed the question extension example to run question tool calls sequentially so multiple questions in one assistant turn remain answerable ([#6189](https://github.com/earendil-works/pi/issues/6189)).
- Fixed `/login` to report auth storage persistence failures instead of claiming credentials were saved when `auth.json` is locked ([#6223](https://github.com/earendil-works/pi/issues/6223)).
- Fixed split-turn compaction to serialize summary requests so single-concurrency local providers do not fail with 429 errors ([#5536](https://github.com/earendil-works/pi/issues/5536)).
- Fixed compaction failing as “session too small” when one active turn accumulated many ordinary-sized tool results; boundary-start turns can now split at an assistant message.
- Fixed custom session entries appended during assistant streaming to render before the live assistant message, matching persisted session order.
- Fixed registered custom session-entry renderers not appearing after live `pi.appendEntry()` calls or during interactive transcript startup, resume, and rebuild.
- Fixed oversized bash tool timeouts to fail with a clear validation error instead of being clamped to an immediate timeout ([#6181](https://github.com/earendil-works/pi/issues/6181)).
- Fixed the edit tool schema to allow model-invented extra replacement fields instead of rejecting otherwise valid edits ([#6278](https://github.com/earendil-works/pi/issues/6278)).
- Fixed Pyrun evaluation output to omit noisy `Result:` labels and null result values.
- Fixed Pyrun error tool output to omit the redundant `Session: default` label.
- Fixed `wait_agent({})` polling to read only agent IDs active when the wait began instead of restoring unrelated agent and mailbox rows; dead detached-runtime candidate lookup is indexed for the recurring check.
- Fixed `wait_agent({})` to observe terminal transitions from detached tool jobs that update the multi-agent store without a child dispatch.
- Fixed Escape while viewing an active child agent to cancel that child turn instead of only checking the main thread.
- Fixed runtime mailbox delivery races: when an idle delivery attempt races with an already-active prompt on the recipient, the claimed transport row is released back to pending for bounded redelivery instead of being marked failed. Added regression test `test/runtime-mailbox.test.ts` to prevent regressions.
- Fixed persisted multi-agent ID reuse when counter rows lagged alternate counter state or existing agent, artifact, mailbox, and runtime transport IDs: allocation now reconciles those sources before advancing, migrates and drops legacy `multi_agent_counters_v2`, and conflicting or incomplete mailbox message ID reuse fails transactionally instead of overwriting the existing message.
- Fixed the interactive retry indicator persisting after a successful retry.
- Fixed detached Pyrun jobs to record elapsed duration in `durationMs`, include `Duration: Nms` in completion/failure notifications, and made direct `wait_agent({})` consume pending completion notifications and pending failure notifications for detached Pyrun jobs, return the winning agent and message in `details`, and mark the matching runtime mailbox transport row delivered; non-Pyrun failure waits retain their existing behavior.
- Fixed speculative compaction waiting until `agent_end` to notice long tool-heavy turns crossing 70% context; persisted assistant tool-call responses now start cache generation during the active turn so the ready result is consumed at the existing safe end without a second compaction request.
- Fixed new-turn user messages waiting for slow extension preflight before appearing in the interactive transcript; the display now uses the authoritative transformed message once prepared, reconciles the later message event without duplication, and cleans up safely across transcript rebuilds and child-agent views.
- Fixed disabled reasoning for Gemini 3.7 Flash to use LOW instead of the unsupported MINIMAL thinking level on Google AI Studio and Google Vertex.
- Fixed Escape interrupting an active model turn while the built-in tree selector is open; Escape now closes the selector, while configured non-cancel interrupt bindings still interrupt.
- Fixed slow `pi server` archived-session lists by reading the main-session index and skipping active session summaries.
- Fixed `pi --resume` replacing an indexed session with a blank session when its transcript is missing. The picker stays open and preserves the original session metadata.
- Fixed `grep` ignoring directory-qualified exclusions for explicit file paths, such as `!src/*.ts` when searching `src/main.ts`.
- Fixed `read` omitting the last line from truncation metadata when its bounded read reaches the end of a file without a final newline.
- Fixed archived session switches discarding the selected working directory, and forks and in-place JSONL imports losing the explicit control DB path.
- Updated `cross-spawn` to address Windows security advisory GHSA-ghv9-86vm-4v8m.
- Fixed session summaries reporting a known session as external while a server worker reopens it before the first `get_state` reply.
- Backspace in `/tree` search now removes one whole visible character, including combining accents and emoji.
- Fixed `--theme`, `--skill`, `--prompt-template`, and `--extension`/`-e` to report a missing path at the end of the argument list. Valid supplied paths are handled as before.
- Fixed prompt-template discovery to warn with the file path and skip templates whose filenames contain spaces. Directory names may still contain spaces.
- Fixed built-in CLI options that require a value, such as `--provider`, to report a missing value at the end of the argument list instead of falling through to extension flag handling. Existing rules for values starting with `-`, optional values, and `--` are unchanged.
- Fixed prompt template defaults (`${@:-default}` and `${ARGUMENTS:-default}`) to apply when every argument is empty. Literal spaces count as content, and mixed empty and non-empty arguments are joined unchanged.
- Fixed CLI and SDK documentation examples to exclude the built-in `ask_questions` tool by its correct name.
- Fixed backslash parity before double quotes in prompt-template arguments. Each pair produces a literal backslash; an odd remainder escapes the quote, and an even count closes it. Other backslashes and single-quote handling are unchanged.
- Fixed extension inventory to display tabs in filenames as visible `\t` escapes, and a literal backslash followed by `t` as `\\t`, without changing actual extension paths.
- Fixed `pi server` leaving dialogs open on other attached clients after an answer. The server publishes a sequenced `extension_ui_dismiss` with only the dialog ID after forwarding an answer to a pending `select`, `confirm`, `input` or `editor` dialog. Unknown and duplicate answers do not generate this event.

### Removed

- Removed the Supervisor session's KB-only path restriction on `read`, `edit`, and `write`; its tool allow-list is unchanged.
- Removed the optional `openai-remote-compact` extension, its OpenAI `/responses/compact` and Codex `/codex/responses/compact` callers, endpoint-only tests, and remote-only source metadata and UI labels. Existing provider-native saved-history readers, request serialization, and `/tree` materialization/editing remain supported. Normal plaintext compaction, generic hooks, and local/generic source metadata remain unchanged.
- Removed the Hostrun extension and its Pi documentation.
- Removed default attribution headers from Vercel AI Gateway requests.
- Removed the detached Supervisor resident, `pi supervisor`, `pi --supervisor`, resident autostart, the Supervisor systemd unit, and `PI_DEPLOY_CONFIGURE_RESIDENT_SERVICES`. Linux deployment removes retired Architect and Supervisor user units.
- Removed the Claude bridge `provider.shapeTrace` diagnostic and its `claude-bridge-shapes.jsonl` trace.
- Removed the Claude bridge AskClaude tool and its `askClaude` configuration; the bridge now only provides the `claude-bridge` provider.

## [0.80.3] - 2026-06-30

### New Features

- **Anthropic Claude Sonnet 5 support** - Claude Sonnet 5 is available through inherited Anthropic-compatible and Bedrock provider catalogs with adaptive thinking enabled. See [Providers](docs/providers.md) and [Model Options](docs/usage.md#model-options).
- **Configurable output spacing** - `outputPad` controls horizontal padding for user messages, assistant messages, and thinking blocks. See [Settings](docs/settings.md#ui--display).
- **External editor configuration** - `externalEditor` lets Ctrl+G use a configured editor before `$VISUAL`/`$EDITOR` fallbacks. See [Settings](docs/settings.md#ui--display) and [Keybindings](docs/keybindings.md).
- **Richer RPC session tree access** - RPC clients can inspect session entries and tree snapshots with `get_entries` and `get_tree`. See [get_entries](docs/rpc.md#get_entries) and [get_tree](docs/rpc.md#get_tree).
- **Extension session metadata updates** - Extensions can observe session name changes through `session_info_changed`. See [session_info_changed](docs/extensions.md#session_info_changed).
- **Modern Azure Foundry endpoint support** - Azure OpenAI Responses provider setup supports current Microsoft Foundry endpoint URLs. See [Azure OpenAI](docs/providers.md#azure-openai).

### Added

- Added inherited Anthropic Claude Sonnet 5 model support.
- Added `get_entries` and `get_tree` RPC commands for reading session entries and tree snapshots over RPC ([#6078](https://github.com/earendil-works/pi/pull/6078) by [@geraschenko](https://github.com/geraschenko)).
- Added a package `./rpc-entry` export for launching Pi directly in RPC mode.
- Added session-name change events for extensions ([#6175](https://github.com/earendil-works/pi/pull/6175) by [@xl0](https://github.com/xl0)).
- Added inherited Azure OpenAI Responses support for modern Microsoft Foundry endpoint URLs ([#6004](https://github.com/earendil-works/pi/pull/6004) by [@gukoff](https://github.com/gukoff)).
- Added inherited `Usage.reasoning` token counts for providers that report reasoning/thinking token usage ([#6057](https://github.com/earendil-works/pi/issues/6057)).
- Added an `externalEditor` settings.json override for Ctrl+G external editor commands, with default fallbacks to Notepad on Windows and `nano` elsewhere ([#6122](https://github.com/earendil-works/pi/issues/6122)).
- Added an `outputPad` setting for user message, assistant message, and thinking horizontal padding ([#6168](https://github.com/earendil-works/pi/issues/6168)).

### Changed

- Changed the default OpenAI model to `gpt-5.5`.
- Changed inherited OpenAI Codex Responses SSE response-header waits to use the configured HTTP timeout instead of the previous fixed 20 second timeout, reducing false timeouts on slow connections ([#4945](https://github.com/earendil-works/pi/issues/4945)).

### Fixed

- Fixed inherited Claude Sonnet 5 metadata to use adaptive thinking payloads for Anthropic-compatible and Bedrock requests.
- Fixed inherited generated Xiaomi MiMo model pricing to match current pay-as-you-go pricing from models.dev ([#6138](https://github.com/earendil-works/pi/issues/6138)).
- Fixed inherited provider HTTP errors to include response bodies instead of opaque SDK messages ([#5832](https://github.com/earendil-works/pi/pull/5832) by [@stephanmck](https://github.com/stephanmck)).
- Fixed inherited `streamSimple()` max-token caps so providers that count input and output against one context window do not reject long requests ([#5595](https://github.com/earendil-works/pi/issues/5595)).
- Fixed inherited OpenAI Responses streams to preserve reasoning replay state when output items finish out of order ([#6009](https://github.com/earendil-works/pi/issues/6009)).
- Fixed inherited Z.AI preserved thinking requests to send `thinking.clear_thinking: false` when thinking is enabled, allowing replayed `reasoning_content` to participate in provider caching ([#6083](https://github.com/earendil-works/pi/issues/6083)).
- Fixed pre-prompt compaction to stop after compaction instead of continuing immediately ([#6074](https://github.com/earendil-works/pi/pull/6074) by [@yzhg1983](https://github.com/yzhg1983)).
- Fixed resource notifications to stay before messages when resuming sessions ([#6048](https://github.com/earendil-works/pi/pull/6048) by [@haoqixu](https://github.com/haoqixu)).
- Fixed startup benchmark timing output to print after TUI shutdown, preserve extension timings, and drain terminal-query replies before stopping benchmark mode ([#6030](https://github.com/earendil-works/pi/pull/6030) by [@xl0](https://github.com/xl0), [#6063](https://github.com/earendil-works/pi/pull/6063) by [@xl0](https://github.com/xl0)).
- Fixed extension tool changes to apply before the next provider request in the same agent run without dropping `before_agent_start` system-prompt overrides ([#6162](https://github.com/earendil-works/pi/issues/6162)).
- Fixed a crash when undici emits an internal client error while terminating a mid-stream HTTP response ([#6133](https://github.com/earendil-works/pi/issues/6133)).
- Fixed the compaction event regression test to cover status indicator cleanup and keep CI passing.
- Fixed interactive status indicators so ending work, retry, compaction, or branch-summary indicators no longer shrink the TUI when clear-on-shrink is enabled ([#6026](https://github.com/earendil-works/pi/pull/6026)).
- Fixed `--session` and `SessionManager.open()` to reject non-empty invalid session files without overwriting them ([#6002](https://github.com/earendil-works/pi/issues/6002)).
- Fixed user-message transcript rendering to keep visible backslashes in Markdown escape sequences such as `\"` ([#6105](https://github.com/earendil-works/pi/issues/6105)).
- Fixed assistant messages stopped by output length to show a visible incomplete-response error ([#4290](https://github.com/earendil-works/pi/issues/4290)).
- Fixed `--no-session --session-id` so ephemeral CLI runs can use deterministic session IDs for provider cache affinity ([#6070](https://github.com/earendil-works/pi/issues/6070)).
- Fixed disk BMP image files to be detected, converted to PNG, and attached through `read` and CLI `@file` inputs ([#6047](https://github.com/earendil-works/pi/issues/6047)).
- Fixed auto-retry for provider stream errors that explicitly tell callers to retry the request ([#6019](https://github.com/earendil-works/pi/issues/6019)).
- Fixed compaction summaries to omit assistant thinking content and avoid reasoning-mode summary requests.
- Fixed `pi-dev` restarts to exit through the development wrapper so `/restart` loads edited TypeScript modules.
- Fixed `restart_self` and `pi.restart(...)` to request a process restart instead of only reloading the session in-process.
- Fixed restart notices to persist as a single `self_restart` entry without being re-submitted as startup prompts.
- Fixed terminal `EIO` errors to use Pi's dead-terminal exit path instead of surfacing as uncaught exceptions.
- Fixed OpenAI remote compaction payloads to omit orphaned tool calls or outputs that the compact endpoint rejects.
- Fixed Codex remote compaction to accept `compaction_summary` items returned by ChatGPT's compact endpoint.

## [0.80.2] - 2026-06-23

### Changed

- Changed inherited pi-ai `ApiKeyCredential` to use the `auth.json`-compatible discriminator `type: "api_key"` and provider-scoped `env` values instead of `type: "api-key"` and metadata.
- Renamed the inherited agent-core public harness shell execution options type from `ExecutionEnvExecOptions` to `ShellExecOptions`.

### Fixed

- Fixed inherited Anthropic-compatible custom models to use explicit compatibility metadata instead of provider-name heuristics for session-affinity headers and unsupported tool-field omissions.
- Fixed inherited request-scoped `apiKey` and `env` values to participate in provider auth resolution, so providers such as Cloudflare can derive request-specific base URLs from explicit call options ([#6021](https://github.com/earendil-works/pi/issues/6021)).
- Restored inherited temporary legacy per-API stream aliases such as `streamSimpleOpenAICompletions` on the pi-ai compat entrypoint ([#6016](https://github.com/earendil-works/pi/issues/6016), [#6017](https://github.com/earendil-works/pi/issues/6017)).
- Restored inherited runtime `detectCompat` fallback in `openai-completions` for models without explicit compat metadata ([#6020](https://github.com/earendil-works/pi/issues/6020)).

## [0.80.1] - 2026-06-23

### Fixed

- Fixed inherited Amazon Bedrock scoped `AWS_PROFILE` endpoint resolution for built-in inference profile endpoints.
- Fixed inherited Fireworks Anthropic-compatible requests to apply session-affinity and unsupported tool-field defaults for custom Fireworks models.
- Fixed inherited Together MiniMax M2.7 metadata to avoid unsupported Together reasoning toggles.

## [0.80.0] - 2026-06-23

### Changed

- Added `Ctrl+J` as a default newline keybinding alongside `Shift+Enter`.
- Renamed the displayed `zai` provider label to ZAI Coding Plan (Global) for clarity ([#5965](https://github.com/earendil-works/pi/issues/5965)).
- pi-ai's old global API (`stream`/`complete`/`completeSimple`, `getModel`/`getModels`/`getProviders`, `registerApiProvider`, `getEnvApiKey`, ...) moved off the `@earendil-works/pi-ai` root entrypoint to `@earendil-works/pi-ai/compat`. Extensions are not affected at runtime: the extension loader resolves the pi-ai root to the compat entrypoint (a strict superset), so existing extensions keep working unchanged. Extension sources that typecheck against pi-ai's published types should switch those imports to `@earendil-works/pi-ai/compat` (or migrate to the new `createModels()`/provider-factory API). The compat entrypoint and the loader alias will be removed in a future release with a migration guide.

### Fixed

- Fixed session names to normalize newline characters before storing or displaying labels ([#5999](https://github.com/earendil-works/pi/pull/5999) by [@haoqixu](https://github.com/haoqixu)).
- Fixed the session selector to order threaded session trees by the latest activity anywhere in each subtree ([#5784](https://github.com/earendil-works/pi/pull/5784) by [@Perlence](https://github.com/Perlence)).
- Fixed extension-related crash and startup-failure reporting to suggest restarting with `pi -ne`.
- Fixed inherited OpenAI Responses streams to fail before missing terminal events and fixed context usage and compaction estimates to ignore malformed all-zero assistant usage after truncated responses ([#5526](https://github.com/earendil-works/pi/pull/5526) by [@dmmulroy](https://github.com/dmmulroy)).
- Fixed inherited OpenAI Codex Responses WebSocket sessions to reconnect once when OpenAI's connection limit is reached before output starts ([#5973](https://github.com/earendil-works/pi/issues/5973)).
- Fixed inherited Amazon Bedrock endpoint resolution to honor scoped `AWS_PROFILE` values.
- Fixed inherited Cloudflare providers to require account/gateway configuration and route built-in compat calls through provider auth.
- Fixed provider-scoped auth environment values to reach inherited `Models`/`ImagesModels` API calls and compat API-key injection.
- Fixed inherited OpenCode Go GLM-5.2 metadata to expose `xhigh` reasoning and send the provider's max reasoning effort ([#5967](https://github.com/earendil-works/pi/issues/5967)).
- Fixed `pi --resume` to load user package themes and resolve automatic light/dark theme settings.
- Fixed `models.json` custom providers so stored credentials can satisfy auth without a redundant provider-level `apiKey` ([#5953](https://github.com/earendil-works/pi/issues/5953)).

### Removed

- Removed inherited selective-provider `@earendil-works/pi-ai/base` and `@earendil-works/pi-agent-core/base` entrypoints; use the root packages with explicit `Models` provider factories instead.

## [0.79.10] - 2026-06-22

### New Features

- **Extension compaction event context** - Extension `session_before_compact` and `session_compact` events now include `reason` and `willRetry`, so extensions can distinguish manual `/compact`, threshold auto-compaction, and overflow retry flows. See [session_before_compact / session_compact](docs/extensions.md#session_before_compact--session_compact) and [Custom Summarization via Extensions](docs/compaction.md#custom-summarization-via-extensions).
- **Safer update flow** - `pi update` installs the exact checked Pi version, and update notices show the changelog URL, making upgrades more predictable. See [Install and Manage](docs/packages.md#install-and-manage).

### Added

- Added `reason` and `willRetry` metadata to extension `session_before_compact` and `session_compact` events so extensions can distinguish manual, threshold, and overflow compaction flows ([#5962](https://github.com/earendil-works/pi/pull/5962) by [@PizzaMarinara](https://github.com/PizzaMarinara)).

### Fixed

- Fixed the `find` tool to respect nested git repository boundaries when parent `.gitignore` rules ignore the nested repo ([#5960](https://github.com/earendil-works/pi/issues/5960)).
- Fixed the usage docs slash command table to include `/trust` and `/import` ([#5959](https://github.com/earendil-works/pi/issues/5959)).
- Fixed inherited OpenAI-compatible streaming to preserve encrypted `reasoning_details` that arrive before matching tool call deltas ([#5114](https://github.com/earendil-works/pi/issues/5114)).
- Fixed broken TUI documentation links to the plan-mode extension example ([#5957](https://github.com/earendil-works/pi/issues/5957)).
- Fixed transient extension UI and session-start messages emitted during session replacement or reload so they remain visible, and kept reload input blocked until reload completes ([#5943](https://github.com/earendil-works/pi/issues/5943)).
- Fixed the plan-mode example to preserve active custom tools, skip the action prompt when no plan is found, and queue refinement/execution follow-ups correctly from `agent_end` ([#5940](https://github.com/earendil-works/pi/issues/5940)).
- Fixed `pi update` to install the exact version returned by the Pi update check, make `--force` reinstall that checked version, fail instead of falling back to an unversioned reinstall when no version is available, and report both the old and updated versions.
- Fixed update notifications to display the actual changelog URL as the hyperlink text.

## [0.79.9] - 2026-06-20

### New Features

- **Chat-template thinking compatibility** - OpenAI-compatible custom providers can map Pi thinking levels into `chat_template_kwargs`, enabling vLLM/Hugging Face chat-template models such as DeepSeek to use provider-native thinking controls. See [Custom Provider API Types](docs/custom-provider.md#api-types) and [OpenAI Compatibility](docs/models.md#openai-compatibility).
- **GLM-5.2 provider improvements** - GLM-5.2 now has corrected Fireworks OpenAI-compatible routing and OpenRouter `xhigh` thinking support, improving `/model` behavior and high-effort reasoning for GLM-5.2 users. See [Model Options](docs/usage.md#model-options).

### Added

- Added inherited configurable `chat-template` thinking support for OpenAI-compatible providers that use `chat_template_kwargs`, such as DeepSeek models behind vLLM ([#5673](https://github.com/earendil-works/pi/issues/5673)).

### Fixed

- Fixed inherited Fireworks GLM-5.2 metadata to use the OpenAI-compatible Chat Completions endpoint with `reasoning_effort` support ([#5923](https://github.com/earendil-works/pi/issues/5923)).
- Fixed same-directory session switches to reuse imported extension modules while preserving fresh extension instances and lifecycle events ([#5905](https://github.com/earendil-works/pi/issues/5905)).
- Fixed deep session branches taking quadratic time to build context or branch paths ([#5909](https://github.com/earendil-works/pi/issues/5909)).
- Fixed inherited OpenRouter GLM-5.2 metadata to expose `xhigh` reasoning and send OpenRouter's native `xhigh` effort ([#5770](https://github.com/earendil-works/pi/issues/5770)).
- Fixed inherited Markdown streaming code fence rendering so partial closing fences no longer make code blocks shrink or flicker while content streams ([#5846](https://github.com/earendil-works/pi/pull/5846) by [@xl0](https://github.com/xl0)).
- Fixed fuzzy `edit` matches to preserve untouched line blocks instead of rewriting the whole file through normalized content ([#5899](https://github.com/earendil-works/pi/issues/5899)).
- Fixed bash commands through legacy WSL `bash.exe` to pass scripts over stdin so shell variables expand in the target bash ([#5893](https://github.com/earendil-works/pi/issues/5893)).
- Fixed `/model` to hide GitHub Copilot models that are unavailable to the authenticated account ([#5897](https://github.com/earendil-works/pi/issues/5897)).
- Fixed `/model` selector search to rank exact provider-prefixed matches before proxy-provider model ID matches ([#5892](https://github.com/earendil-works/pi/issues/5892)).

## [0.79.8] - 2026-06-19

### New Features

- **Selective provider base entry points** - SDK users can pair `@earendil-works/pi-ai/base` and `@earendil-works/pi-agent-core/base` with explicit provider registration to keep bundled applications from including unused provider transports. See [`pi-ai` Base Entry Point](../ai/README.md#base-entry-point) and [`pi-agent-core` Base Entry Point](../agent/README.md#base-entry-point).
- **Mistral prompt caching** - Mistral sessions now use provider-side prompt caching with session affinity and cached-token usage/cost accounting. See [API Keys](docs/providers.md#api-keys) and [Environment Variables](docs/usage.md#environment-variables).
- **Post-compaction token estimates** - Compact results and compaction events now include estimated post-compaction token counts so clients can show the approximate context reduction. See [RPC compact](docs/rpc.md#compact) and [compaction events](docs/rpc.md#compaction_start--compaction_end).
- **OpenRouter Fusion alias** - `openrouter/fusion` is available as a built-in OpenRouter model alias. See [API Keys](docs/providers.md#api-keys).

### Added

- Added inherited `@earendil-works/pi-ai/base` and `@earendil-works/pi-agent-core/base` entry points for selective provider registration in bundled applications ([#5348](https://github.com/earendil-works/pi/pull/5348) by [@FredKSchott](https://github.com/FredKSchott)).
- Added inherited Mistral prompt caching using the pi session ID as `prompt_cache_key`, including cached-token usage and cost accounting ([#5854](https://github.com/earendil-works/pi/issues/5854)).
- Added estimated post-compaction token counts to compact results and compaction events ([#5877](https://github.com/earendil-works/pi/issues/5877)).
- Added the inherited OpenRouter Fusion alias as `openrouter/fusion` ([#5866](https://github.com/earendil-works/pi/pull/5866) by [@dannote](https://github.com/dannote)).

### Fixed

- Updated vulnerable runtime dependencies, including `undici` and the packaged `protobufjs` transitive dependency.
- Fixed compaction to refuse sessions with no eligible messages instead of producing empty summaries ([#4811](https://github.com/earendil-works/pi/issues/4811)).
- Fixed successful overflow-triggered auto-compaction to avoid retrying completed assistant responses ([#5720](https://github.com/earendil-works/pi/issues/5720)).

## [0.79.7] - 2026-06-18

### New Features

- **Automatic theme mode** - `/settings` can choose separate light and dark themes and follow terminal color-scheme changes. See [Selecting a Theme](docs/themes.md#selecting-a-theme).
- **Self-only updates by default** - `pi update` now updates pi only, with `pi update --all` for updating pi and packages together. See [Install and Manage](docs/packages.md#install-and-manage).
- **Extension API helpers** - extensions can use `CONFIG_DIR_NAME` for project config paths and import edit diff helpers for edit-style diffs. See [`ctx.cwd`](docs/extensions.md#ctxcwd) and [SDK Exports](docs/sdk.md#exports).
- **Warp inline images** - Warp terminals now get inline image rendering through Kitty graphics detection. See [Image](docs/tui.md#image).

### Added

- Added automatic theme mode so `/settings` can use separate light and dark themes and follow terminal color-scheme changes ([#5874](https://github.com/earendil-works/pi/pull/5874)).
- Added inherited Warp terminal image capability detection so inline images render through Warp's Kitty graphics support ([#5841](https://github.com/earendil-works/pi/pull/5841) by [@dodiego](https://github.com/dodiego)).
- Exported `CONFIG_DIR_NAME` from the coding-agent public API so extensions can resolve project config paths without hardcoding `.pi` ([#5869](https://github.com/earendil-works/pi/pull/5869) by [@xl0](https://github.com/xl0)).
- Exported edit diff helpers (`generateDiffString`, `generateUnifiedPatch`, and `EditDiffResult`) from the public API for extensions that need edit-style diffs ([#5756](https://github.com/earendil-works/pi/pull/5756) by [@xl0](https://github.com/xl0)).

### Changed

- Changed bare `pi update` to update only pi, added `pi update --all` for updating pi and extensions together, and clarified extension update prompts.
- Reserved `/` in theme names for automatic light/dark theme settings.
- Updated extension docs, examples, runtime help, trust prompts, and config labels to use the configured project config directory instead of hardcoded `.pi` paths.

### Fixed

- Fixed RPC unknown-command errors to include the request id so clients do not hang waiting for a response ([#5868](https://github.com/earendil-works/pi/issues/5868)).
- Fixed `/model` autocomplete and model selection searches to match provider/model queries regardless of whether the provider or model token is typed first.
- Fixed the tree navigator to horizontally pan deep entries so the selected item remains readable ([#5830](https://github.com/earendil-works/pi/issues/5830)).

## [0.79.6] - 2026-06-16

### Fixed

- Fixed HTTP dispatcher configuration to preserve a caller's deliberate `fetch` override instead of reinstalling the undici global fetch over it.
- Fixed inherited OpenCode Go DeepSeek V4 thinking-off requests to send the provider's `thinking: { type: "disabled" }` compatibility parameter.

## [0.79.5] - 2026-06-16

### New Features

- **Provider-scoped API key environments** - `auth.json` API key entries can now include `env` overrides for provider-specific Cloudflare, Azure OpenAI, Google Vertex, Amazon Bedrock, cache retention, and proxy settings without changing the project shell. See [Auth File](docs/providers.md#auth-file).
- **Global HTTP proxy setting** - Configure `httpProxy` once in global settings to apply `HTTP_PROXY` and `HTTPS_PROXY` to Pi-managed HTTP clients. See [Network](docs/settings.md#network).
- **Vercel AI Gateway attribution** - Vercel AI Gateway requests now include Pi attribution headers by default. See [API Keys](docs/providers.md#api-keys).

### Added

- Added Vercel AI Gateway request attribution headers (`http-referer` and `x-title`) for Vercel AI Gateway models ([#5798](https://github.com/earendil-works/pi/pull/5798) by [@rwachtler](https://github.com/rwachtler)).
- Added an `xp` footer marker when experimental features are enabled.
- Added a global `httpProxy` setting that applies as `HTTP_PROXY` and `HTTPS_PROXY` for Pi-managed HTTP clients ([#5790](https://github.com/earendil-works/pi/issues/5790)).
- Added `auth.json` API key `env` values so provider-specific environment overrides can be scoped to Pi and propagated to inherited provider configuration ([#5728](https://github.com/earendil-works/pi/issues/5728)).

### Changed

- Updated the vendored Markdown parser used by HTML session exports to `marked` 18.0.5.

### Fixed

- Fixed inherited OpenAI Responses streaming to tolerate null message content from OpenAI-compatible servers before tool calls ([#5819](https://github.com/earendil-works/pi/issues/5819)).
- Fixed inherited OpenCode DeepSeek V4 thinking requests to avoid sending both `thinking` and `reasoning_effort` ([#5818](https://github.com/earendil-works/pi/issues/5818)).
- Fixed device-code login to stop opening the browser automatically.
- Fixed inherited editor Cursor Up handling so non-empty drafts jump to the start of the line before browsing input history ([#5789](https://github.com/earendil-works/pi/pull/5789) by [@4h9fbZ](https://github.com/4h9fbZ)).
- Fixed inherited Z.AI GLM-5.2 thinking requests to send `reasoning_effort` with the provider's `high`/`max` effort mapping ([#5770](https://github.com/earendil-works/pi/issues/5770)).
- Fixed successful `pi update` on Windows to exit naturally instead of calling `process.exit(0)`, avoiding a Node.js/libuv assertion after version-check network requests ([#5805](https://github.com/earendil-works/pi/issues/5805)).
- Fixed inherited Google and `google-vertex` Gemini model metadata to map `latest` aliases to the current models, add Gemini 3.5 Flash for Vertex, correct Gemini 2.5 Flash Vertex cache pricing, and remove shut-down Vertex preview models ([#5761](https://github.com/earendil-works/pi/issues/5761)).
- Fixed the session selector to stay open and show the all-sessions empty state when both current-folder and all-scope session lists are empty ([#5747](https://github.com/earendil-works/pi/issues/5747)).
- Fixed inherited Moonshot AI China model metadata to include Kimi K2.7 Code, and omitted unsupported thinking-off payloads for Kimi K2.7 Code models ([#5760](https://github.com/earendil-works/pi/issues/5760)).

## [0.79.4] - 2026-06-15

### New Features

- **Automatic first-run theme selection** - pi detects the terminal background on first run and defaults to the `dark` or `light` theme. See [Selecting a Theme](docs/themes.md#selecting-a-theme).
- **Standalone binary integrity checksums** - GitHub release assets now include `SHA256SUMS` files for verifying standalone binary downloads. See [Quickstart Install](docs/quickstart.md#install).

### Added

- Added `SHA256SUMS` integrity files to standalone binary GitHub release assets ([#5739](https://github.com/earendil-works/pi/issues/5739)).
- Added first-run interactive theme detection from the terminal background ([#5385](https://github.com/earendil-works/pi/pull/5385) by [@vegarsti](https://github.com/vegarsti)).

### Fixed

- Fixed bash tool output collection to keep draining stdout/stderr after the child exits while descendants still write, avoiding truncated late output ([#5753](https://github.com/earendil-works/pi/pull/5753) by [@Mearman](https://github.com/Mearman)).
- Fixed `/tree` help rendering to show compact wrapped controls instead of truncating them on narrow terminals ([#5055](https://github.com/earendil-works/pi/issues/5055)).
- Fixed SIGTERM/SIGHUP interactive shutdown to keep signal handlers installed until terminal cleanup completes, preventing `signal-exit` from re-sending the signal and leaving the terminal in raw/Kitty keyboard mode ([#5724](https://github.com/earendil-works/pi/issues/5724)).
- Fixed extensions documentation to clarify that `pi.getActiveTools()` returns active tool names while `pi.getAllTools()` returns tool metadata ([#5729](https://github.com/earendil-works/pi/issues/5729)).
- Fixed question and questionnaire extension examples to wrap long prompt, option, and help text instead of truncating it ([#5708](https://github.com/earendil-works/pi/pull/5708) by [@xl0](https://github.com/xl0)).
- Fixed package commands such as `pi list`, `pi install`, and `pi update` to terminate after completing even if an extension leaves background handles open ([#5687](https://github.com/earendil-works/pi/issues/5687)).
- Fixed `pi update` for pnpm global installs whose configured `global-bin-dir` no longer matches the active pnpm home ([#5689](https://github.com/earendil-works/pi/issues/5689)).
- Fixed npm package specs that use ranges or tags (for example `@^1.2.7`) so installed package resources still load instead of being treated as mismatched exact pins ([#5695](https://github.com/earendil-works/pi/issues/5695)).
- Fixed inherited Anthropic 1-hour prompt-cache write cost accounting to price 1-hour cache writes at 2x input instead of the 5-minute cache-write rate ([#5738](https://github.com/earendil-works/pi/pull/5738) by [@theBucky](https://github.com/theBucky)).
- Fixed inherited GitHub Copilot Claude adaptive-thinking effort metadata to match manually checked Copilot model capabilities ([#4637](https://github.com/earendil-works/pi/issues/4637)).
- Fixed inherited OpenCode/OpenCode Go completion model metadata to omit long-retention cache fields for routes that reject `prompt_cache_retention` ([#5702](https://github.com/earendil-works/pi/issues/5702)).
- Fixed inherited overlay compositing over CJK wide characters so borders stay aligned when an overlay starts inside a full-width cell ([#5297](https://github.com/earendil-works/pi/issues/5297)).
- Fixed inherited WezTerm inline Kitty image rendering during full redraw fallbacks so image padding rows are reserved before the placement is drawn without regressing tall-image placement ([#5618](https://github.com/earendil-works/pi/issues/5618), [#4415](https://github.com/earendil-works/pi/issues/4415)).
- Fixed custom provider config so plain uppercase API key and header values remain literals instead of being treated as legacy environment references; use explicit `$ENV_VAR` syntax for environment variables ([#5661](https://github.com/earendil-works/pi/issues/5661)).

## [0.79.3] - 2026-06-13

### Fixed

- Fixed inherited OpenAI GPT-5.4/GPT-5.5 and OpenAI Codex GPT-5.4/GPT-5.4 mini/GPT-5.5 context window metadata to use the observed 272k-token Codex backend limit, avoiding a billing hazard from prompts above Codex's accepted limit (reported by [@trethore](https://github.com/trethore)).

## [0.79.2] - 2026-06-12

### New Features

- **Clearer Bedrock validation guidance** - Amazon Bedrock data retention validation errors now link to AWS data retention documentation. See [Amazon Bedrock](docs/providers.md#amazon-bedrock).

### Added

- Added an experimental first-time setup flow behind `PI_EXPERIMENTAL=1` that asks for a dark/light theme choice (preselecting the detected appearance) and opt-in analytics data sharing on first launch with the default agent directory; opting in stores a `trackingId` in `settings.json` ([#5587](https://github.com/earendil-works/pi/pull/5587) by [@vegarsti](https://github.com/vegarsti)).
- Added AWS data retention documentation links to inherited Amazon Bedrock unsupported data retention mode validation errors ([#5561](https://github.com/earendil-works/pi/pull/5561) by [@unexge](https://github.com/unexge)).

### Fixed

- Fixed project trust detection to ignore global `~/.pi/agent` state when running from `$HOME`, and made `pi update` use only saved or explicit project trust without prompting ([#5619](https://github.com/earendil-works/pi/issues/5619)).
- Fixed experimental first-time setup to skip forked sessions instead of rerunning the setup prompts ([#5627](https://github.com/earendil-works/pi/pull/5627) by [@vegarsti](https://github.com/vegarsti)).
- Fixed inherited OpenAI-compatible context overflow detection for parenthesized `maximum context length (N)` errors ([#5677](https://github.com/earendil-works/pi/issues/5677)).
- Fixed inherited OpenAI GPT-5.4/GPT-5.5 and OpenAI Codex GPT-5.4/GPT-5.4 mini/GPT-5.5 context window metadata to match current OpenAI limits ([#5644](https://github.com/earendil-works/pi/issues/5644)).
- Fixed inherited Anthropic refusal stops to preserve provider `stop_details` explanations in error messages ([#5666](https://github.com/earendil-works/pi/pull/5666) by [@rwachtler](https://github.com/rwachtler)).
- Increased the inherited OpenAI Codex Responses SSE response-header timeout to 20 seconds to reduce false-positive stalls while retaining the bounded wait introduced for zero-event hangs ([#4945](https://github.com/earendil-works/pi/issues/4945)).
- Fixed inherited Claude Fable 5 thinking-off requests to omit Anthropic's unsupported `thinking.type: "disabled"` payload ([#5567](https://github.com/earendil-works/pi/pull/5567) by [@tmustier](https://github.com/tmustier)).
- Fixed inherited late tool progress callbacks after tool settlement to be ignored instead of emitting stale `tool_execution_update` events ([#5573](https://github.com/earendil-works/pi/issues/5573)).
- Fixed inherited user-message transcript rendering so standalone `+` messages no longer render as `-` ([#5657](https://github.com/earendil-works/pi/issues/5657)).
- Fixed inherited slash-separated fuzzy queries so provider/model completions remain matchable after insertion.
- Fixed inherited WezTerm inline Kitty image rendering so reserved row clears do not erase all but the top strip of tool image previews ([#5618](https://github.com/earendil-works/pi/issues/5618)).
- Fixed inherited editor wrapping for CJK text to break at character boundaries instead of leaving large trailing gaps ([#5585](https://github.com/earendil-works/pi/pull/5585) by [@haoqixu](https://github.com/haoqixu)).
- Fixed inherited loose Markdown list rendering to preserve blank-line separation between list items ([#5562](https://github.com/earendil-works/pi/pull/5562) by [@Perlence](https://github.com/Perlence)).
- Fixed `--model` resolution for authenticated custom model IDs whose slash prefix matches an unauthenticated built-in provider ([#5643](https://github.com/earendil-works/pi/issues/5643)).
- Fixed `/fork` to keep session parent chains connected when the forked path contains labels ([#5669](https://github.com/earendil-works/pi/issues/5669)).
- Fixed `/share` and `/export` HTML exports to use the active fallback theme when the configured custom theme no longer exists ([#5596](https://github.com/earendil-works/pi/issues/5596)).
- Fixed custom fallback model IDs with `:<thinking>` suffixes to preserve the requested thinking level when the provider template model does not advertise reasoning ([#5560](https://github.com/earendil-works/pi/pull/5560) by [@haoqixu](https://github.com/haoqixu)).

## [0.79.1] - 2026-06-09

### New Features

- **Claude Fable 5** - Claude Fable 5 is now available on the Anthropic and Amazon Bedrock providers, with adaptive thinking and `xhigh` effort support.
- **Prompt template defaults** - Prompt templates can use default positional arguments such as `${1:-7}` for optional values. See [Prompt Template Arguments](docs/prompt-templates.md#arguments).
- **Configurable project trust defaults** - `defaultProjectTrust` lets users choose whether unresolved project trust asks, always trusts, or never trusts by default, and extensions can inspect effective trust decisions. See [Project Trust](docs/security.md#project-trust) and [`ctx.isProjectTrusted()`](docs/extensions.md#ctxisprojecttrusted).
- **Natural extension autocomplete triggers** - Extension autocomplete providers can declare trigger characters such as `#` or `$` so suggestions open without slash-command prefixes. See [Autocomplete Providers](docs/extensions.md#autocomplete-providers).

### Added

- Added default-value expansion for prompt template positional arguments, e.g. `${1:-7}` ([#5553](https://github.com/earendil-works/pi/pull/5553) by [@dannote](https://github.com/dannote)).
- Added `areExperimentalFeaturesEnabled` feature guard to allow users to opt in to early features ([#5547](https://github.com/earendil-works/pi/pull/5547) by [@vegarsti](https://github.com/vegarsti)).
- Added `ctx.isProjectTrusted()` for extensions to observe the effective project trust decision, including temporary trust decisions ([#5523](https://github.com/earendil-works/pi/issues/5523)).
- Added a global `defaultProjectTrust` setting to choose whether unresolved project trust asks, always trusts, or never trusts by default.
- Added extension autocomplete trigger character support for `ctx.ui.addAutocompleteProvider()` wrappers ([#4703](https://github.com/earendil-works/pi/issues/4703)).
- Added Claude Fable 5 model support inherited from `@earendil-works/pi-ai` for the Anthropic and Amazon Bedrock providers, with adaptive thinking and `xhigh` effort support.

### Fixed

- Fixed inherited Amazon Bedrock inference profile ARN region resolution to prefer the ARN's embedded region over `AWS_REGION` ([#5527](https://github.com/earendil-works/pi/pull/5527) by [@AJM10565](https://github.com/AJM10565)).
- Fixed inherited IME hardware cursor positioning while slash-command autocomplete is visible ([#5283](https://github.com/earendil-works/pi/pull/5283) by [@smoosex](https://github.com/smoosex)).
- Fixed inherited z.ai thinking-off requests to send the provider's `thinking: { type: "disabled" }` compatibility parameter ([#5330](https://github.com/earendil-works/pi/issues/5330)).
- Fixed inherited OpenCode completions model metadata to send explicit `maxTokens` as `max_tokens` ([#5331](https://github.com/earendil-works/pi/issues/5331)).
- Fixed inherited Moonshot Kimi thinking-off requests to send the provider's `thinking: { type: "disabled" }` compatibility parameter ([#5531](https://github.com/earendil-works/pi/issues/5531)).
- Fixed inherited Azure OpenAI Responses requests to disable server-side response storage ([#5530](https://github.com/earendil-works/pi/issues/5530)).
- Fixed inherited Azure GPT-5.4 and GPT-5.5 context window metadata to 1,050,000 tokens, matching Azure Foundry deployments instead of OpenAI's 272k limit ([#5559](https://github.com/earendil-works/pi/issues/5559)).
- Fixed inherited OpenAI and Azure GPT-5 Pro `maxTokens` metadata to 128,000, correcting an upstream value that duplicated the input sub-limit as the output limit ([#5559](https://github.com/earendil-works/pi/issues/5559)).
- Fixed inherited prompt history navigation to restore the current draft when returning from history browsing ([#5494](https://github.com/earendil-works/pi/issues/5494)).
- Fixed inherited wrapping for mixed Latin and CJK text so unspaced CJK runs can break at grapheme boundaries without leaving large trailing gaps ([#5495](https://github.com/earendil-works/pi/issues/5495)).
- Fixed extension OAuth login prompts to keep previous submitted prompt rows stable instead of mirroring the active input value ([#5433](https://github.com/earendil-works/pi/issues/5433)).
- Fixed `/reload` to apply updated `steeringMode` and `followUpMode` settings to the current session ([#5377](https://github.com/earendil-works/pi/issues/5377)).
- Fixed invalid `models.json` syntax to skip startup config migrations and report the normal file-path-aware models error instead of a raw JSON parse stack trace ([#5418](https://github.com/earendil-works/pi/issues/5418)).
- Fixed GitHub release notes and interactive changelog links to resolve package-relative documentation URLs correctly ([#5516](https://github.com/earendil-works/pi/issues/5516)).
- Fixed CLI help and version output, including plain redirected `--help`/`--version` output and simplified `list`/`config` help text.
- Fixed `/new` from ephemeral sessions to keep the new session ephemeral instead of persisting it by default ([#5045](https://github.com/earendil-works/pi/issues/5045)).
- Clarified custom model docs that `name` and `modelOverrides.name` do not replace model IDs in the footer or primary model lists ([#4841](https://github.com/earendil-works/pi/issues/4841)).

## [0.79.0] - 2026-06-08

### New Features

- **Project trust for local inputs** - Pi now asks before loading project-local settings, resources, instructions, and packages, with saved decisions and `--approve` / `--no-approve` controls for non-interactive modes. See [Project Trust](README.md#project-trust).
- **Extension-controlled trust decisions** - Global and CLI extensions can handle `project_trust`, decide, remember, or defer project trust before project-local resources load. See [`project_trust`](docs/extensions.md#project_trust).
- **Cache-hit visibility in the footer** - The interactive footer now shows the latest prompt cache hit rate (`CH`). See [Interactive Mode](README.md#interactive-mode).
- **Richer SDK and RPC extension surfaces** - Public exports now include RPC extension UI request/response types and package asset path helpers. See [Extension UI Protocol](docs/rpc.md#extension-ui-protocol) and [SDK Exports](docs/sdk.md#exports).

### Added

- Added a `project_trust` extension event so global and CLI extensions can decide or defer project trust during startup and runtime cwd switches.
- Added project trust gating for project-local settings, resources, instructions, and packages ([#5332](https://github.com/earendil-works/pi/pull/5332)).
- Added the latest prompt cache hit rate to the interactive footer.
- Exported RPC extension UI request and response types from the public API ([#5455](https://github.com/earendil-works/pi/issues/5455)).
- Exported coding-agent package asset path helpers from the public API ([#5415](https://github.com/earendil-works/pi/issues/5415)).

### Fixed

- Fixed package exports by removing the stale `./hooks` subpath that pointed at non-existent build output.
- Fixed inherited TUI rendering to clear stale lines when content shrinks to zero.
- Fixed inherited autocomplete suggestions to refresh after editor cursor movement ([#5499](https://github.com/earendil-works/pi/pull/5499) by [@Roman-Galeev](https://github.com/Roman-Galeev)).
- Fixed `/reload` to persist project trust when an implicitly trusted session creates a project `.pi` directory.
- Fixed project trust input discovery to traverse parent directories portably.
- Fixed inherited intermittent Shift+Enter handling by making Kitty keyboard protocol fallback response-driven instead of timeout-driven ([#5188](https://github.com/earendil-works/pi/issues/5188)).
- Fixed the compaction summarization system prompt to use neutral AI assistant wording for non-coding agents ([#5401](https://github.com/earendil-works/pi/issues/5401)).
- Fixed `models.json` schema support and inherited OpenAI Responses custom-provider handling for `compat.supportsDeveloperRole: false` ([#5456](https://github.com/earendil-works/pi/issues/5456)).
- Fixed inherited prompt history navigation to place the cursor at the start when browsing upward and at the end when browsing downward ([#5454](https://github.com/earendil-works/pi/issues/5454)).
- Fixed tmux setup documentation to require tmux 3.5 for `extended-keys-format csi-u` and document the tmux 3.2-3.4 fallback ([#5432](https://github.com/earendil-works/pi/issues/5432)).
- Fixed inherited OpenRouter routing preferences on OpenAI-compatible custom providers to work when the custom provider base URL does not point directly at OpenRouter ([#5347](https://github.com/earendil-works/pi/issues/5347)).
- Fixed built-in tool expand hints to style closing parentheses consistently ([#5359](https://github.com/earendil-works/pi/issues/5359)).
- Fixed skill-wrapped prompts to insert spacing between skill instructions and the user message ([#5371](https://github.com/earendil-works/pi/pull/5371) by [@Perlence](https://github.com/Perlence)).

## [0.78.1] - 2026-06-04

### New Features

- **More built-in provider coverage** - Added Ant Ling and NVIDIA NIM provider setup, plus MiniMax-M3 support for the direct MiniMax providers. See [Providers](docs/providers.md).
- **Richer extension context** - Extensions can use `ctx.mode` and `ctx.getSystemPromptOptions()` to adapt behavior across TUI, RPC, JSON, and print modes and inspect base system prompt inputs. See [Extensions](docs/extensions.md).

### Added

- Added containerization documentation and a Gondolin extension example for routing built-in tools into a local micro-VM.
- Added Ant Ling provider selection and setup documentation.
- Added MiniMax-M3 model support inherited from `@earendil-works/pi-ai` for the `minimax` and `minimax-cn` direct providers ([#5313](https://github.com/earendil-works/pi/issues/5313)).
- Added NVIDIA NIM provider selection, setup documentation, and direct NIM request attribution headers.
- Added `ctx.mode` to extension contexts so extensions can distinguish TUI, RPC, JSON, and print mode.
- Added `ctx.getSystemPromptOptions()` for extension commands to inspect the current base system prompt inputs ([#5306](https://github.com/earendil-works/pi/pull/5306) by [@xl0](https://github.com/xl0)).

### Fixed

- Fixed temporary extension package installs to use a private `~/.pi/agent/tmp/extensions` directory with `0700` permissions instead of `os.tmpdir()/pi-extensions`.
- Fixed git package source handling to reject unsafe host/path components and keep managed clone paths inside install roots.
- Fixed stored XSS in HTML session exports by sanitizing Markdown link and image URLs with a scheme allow-list after stripping control characters.
- Fixed SDK embedding in bundled Node apps failing with `ENOENT` when `package.json` is not present next to the bundle entrypoint. The package metadata reader now gracefully handles missing `package.json` by using defaults, enabling `createAgentSession()` without requiring package-adjacent files at runtime ([#5226](https://github.com/earendil-works/pi/issues/5226)).
- Fixed HTTP timeout setting not being respected for non-Codex providers (e.g., llama.cpp via OpenAI-compatible API). The `httpIdleTimeoutMs` setting (set via `/settings` HTTP timeout) now applies as the default SDK request timeout for all providers that support it, not just OpenAI Codex Responses. Disabling the timeout (HTTP timeout = false) now correctly disables SDK timeouts for all supported providers by sending a maximum int32 value (effectively infinite) instead of 0, since SDKs treat timeout=0 as an immediate timeout ([#5294](https://github.com/earendil-works/pi/issues/5294)).
- Fixed inherited Amazon Bedrock requests to replace blank required user/tool-result text with a placeholder and skip blank replay text blocks ([#4975](https://github.com/earendil-works/pi/issues/4975)).
- Fixed inherited Anthropic Claude Opus 4.7+ requests to suppress deprecated temperature parameters ([#5251](https://github.com/earendil-works/pi/pull/5251) by [@yzhg1983](https://github.com/yzhg1983)).
- Fixed inherited OpenAI GPT-5.5 generated metadata to omit unsupported minimal thinking ([#5243](https://github.com/earendil-works/pi/issues/5243)).
- Fixed inherited OpenRouter Kimi K2.6 thinking replay and developer-role instruction handling ([#5309](https://github.com/earendil-works/pi/issues/5309)).
- Fixed inherited OpenRouter reasoning instruction requests to preserve the system role when required ([#5221](https://github.com/earendil-works/pi/pull/5221) by [@PriNova](https://github.com/PriNova)).
- Fixed inherited overlay focus restoration so non-capturing overlays remain interactive after UI rerenders and explicit focus release ([#5235](https://github.com/earendil-works/pi/pull/5235) by [@nicobailon](https://github.com/nicobailon)).
- Fixed inherited tab width accounting in column slicing and overlay compositing so tab-containing output cannot exceed the terminal width ([#5218](https://github.com/earendil-works/pi/issues/5218)).
- Fixed opening and listing very large JSONL session files by reading session entries line-by-line instead of materializing the full file as one string ([#5231](https://github.com/earendil-works/pi/issues/5231)).
- Fixed the footer branch display in WSL `/mnt/...` repositories to refresh after branch changes ([#5264](https://github.com/earendil-works/pi/pull/5264) by [@psoukie](https://github.com/psoukie)).
- Fixed `renderShell: "self"` tool renderers that emit no component lines leaving a blank chat row ([#5299](https://github.com/earendil-works/pi/issues/5299)).
- Restored inherited NVIDIA Qwen 3.5 122B NIM model support.

## [0.78.0] - 2026-05-29

### New Features

- **Named startup sessions** - `--name` / `-n` sets the session display name before startup across interactive, print, JSON, and RPC modes. See [Naming Sessions](docs/sessions.md#naming-sessions) and [Session Options](docs/usage.md#session-options).
- **Clickable file tool paths** - built-in file tool titles render OSC 8 `file://` hyperlinks when the terminal supports them, including supported tmux clients.

### Added

- Exported `convertToPng` for extension authors ([#5167](https://github.com/earendil-works/pi-mono/pull/5167) by [@xl0](https://github.com/xl0)).
- Exported `parseArgs` and type `Args` for extension authors ([#5202](https://github.com/earendil-works/pi-mono/pull/5202) by [@xl0](https://github.com/xl0)).
- Added `--name` / `-n` to set the session display name at startup ([#5153](https://github.com/earendil-works/pi-mono/issues/5153)).
- Added a resume command hint when exiting interactive sessions ([#5176](https://github.com/earendil-works/pi-mono/pull/5176) by [@yzhg1983](https://github.com/yzhg1983)).
- Added OSC 8 `file://` hyperlinks to file paths shown in built-in file tool titles ([#5189](https://github.com/earendil-works/pi-mono/pull/5189) by [@mpazik](https://github.com/mpazik)).
- Added custom Amazon Bedrock request header support inherited from `@earendil-works/pi-ai` ([#5178](https://github.com/earendil-works/pi-mono/pull/5178) by [@stephanmck](https://github.com/stephanmck)).

### Fixed

- Clarified the WezTerm/WSL IME hardware cursor docs to state that cursor visibility remains opt-in ([#5200](https://github.com/earendil-works/pi-mono/issues/5200)).
- Fixed the GitLab Duo custom provider example to use adaptive thinking for Claude models, expose xhigh thinking, and include newer verified model IDs ([#5201](https://github.com/earendil-works/pi-mono/issues/5201)).
- Fixed Bun release archive creation to install and copy the matching `@mariozechner/clipboard` base package and native sidecars ([#5184](https://github.com/earendil-works/pi-mono/issues/5184)).
- Fixed early interactive input typed before the prompt loop starts so it is buffered instead of dropped ([#5195](https://github.com/earendil-works/pi-mono/pull/5195) by [@yzhg1983](https://github.com/yzhg1983)).
- Fixed OpenRouter Moonshot Kimi K2.6 requests to use `system` instead of unsupported `developer` messages ([#5159](https://github.com/earendil-works/pi-mono/issues/5159)).
- Fixed OpenCode Go Kimi K2.6 thinking requests to send `thinking` objects instead of invalid string values, and fixed OpenCode Zen Grok Build thinking requests to omit unsupported `reasoning_effort` ([#5169](https://github.com/earendil-works/pi-mono/issues/5169)).
- Fixed OpenAI Codex Responses SSE streams to abort response body reads after terminal events.
- Fixed OpenCode Kimi K2.6 generated metadata to use Anthropic-style thinking metadata instead of invalid reasoning-effort parameters.
- Fixed OSC 8 hyperlinks to pass through tmux when the client supports them ([#5189](https://github.com/earendil-works/pi-mono/pull/5189) by [@mpazik](https://github.com/mpazik)).
- Fixed ANSI text wrapping to avoid stack overflows on very long wrapped lines ([#5185](https://github.com/earendil-works/pi-mono/issues/5185)).

## [0.77.0] - 2026-05-28

### New Features

- **Claude Opus 4.8 support** - Adds Anthropic Claude Opus 4.8 metadata and updates Opus adaptive-thinking coverage.
- **Selective tool disablement** - `--exclude-tools` / `-xt` disables specific built-in, extension, or custom tools while leaving the rest available. See [Tool Options](docs/usage.md#tool-options).
- **Headless Codex subscription login** - `/login` can use device-code auth for ChatGPT Plus/Pro Codex subscriptions. See [Subscriptions](docs/providers.md#subscriptions) and [OpenAI Codex](docs/providers.md#openai-codex).
- **Streaming-aware extension input** - extensions can distinguish idle prompts, mid-stream steers, and queued follow-ups with `InputEvent.streamingBehavior`. See [Input Events](docs/extensions.md#input-events).

### Added

- Added `--exclude-tools` / `-xt` to disable specific built-in, extension, or custom tools while leaving the rest available ([#5109](https://github.com/earendil-works/pi/issues/5109)).
- Added OpenAI Codex subscription device-code login as a selectable headless alternative while keeping browser login as the default ([#4911](https://github.com/earendil-works/pi/pull/4911) by [@vegarsti](https://github.com/vegarsti)).
- Added `streamingBehavior` to extension input events so extensions can distinguish idle prompts from mid-stream steers and queued follow-ups ([#5107](https://github.com/earendil-works/pi/pull/5107) by [@DanielThomas](https://github.com/DanielThomas)).
- Added Claude Opus 4.8 model metadata for Anthropic and updated Opus adaptive-thinking coverage to use it.

### Fixed

- Fixed startup timing output so `readPipedStdin` no longer includes `createAgentSessionRuntime` work ([#4829](https://github.com/earendil-works/pi/issues/4829)).
- Fixed OpenRouter DeepSeek V4 `xhigh` reasoning metadata to preserve OpenRouter's native effort instead of sending DeepSeek's `max` effort ([#4801](https://github.com/earendil-works/pi/issues/4801)).
- Fixed custom session directories so current-folder resume/continue lookups stay scoped to the active cwd while all-session listings cover the custom directory.
- Fixed SIGTERM/SIGHUP exits to run extension `session_shutdown` cleanup and restore the terminal: signal-triggered shutdown now emits `session_shutdown` before any terminal writes, and SIGHUP no longer hard-exits, so extension resources (e.g. sockets) are released even when the terminal is gone ([#5080](https://github.com/earendil-works/pi/issues/5080)).
- Fixed keyboard protocol negotiation to ignore mismatched or delayed terminal responses, avoiding false Kitty keyboard protocol detection ([#5091](https://github.com/earendil-works/pi/pull/5091) by [@mitsuhiko](https://github.com/mitsuhiko)).
- Fixed Windows startup crashes under MSYS2 ucrt64 Node.js by updating the native clipboard addon to napi-rs 3.x ([#5028](https://github.com/earendil-works/pi/issues/5028)).
- Fixed API key and header config resolution to treat plain strings as literals, support `$ENV_VAR` / `${ENV_VAR}` interpolation and `$!` bang escaping, and require explicit env syntax for config files, avoiding Windows case-insensitive env matches corrupting literal keys ([#5095](https://github.com/earendil-works/pi/issues/5095)).
- Fixed session disposal to abort in-flight agent, compaction, branch summary, retry, and bash work ([#5029](https://github.com/earendil-works/pi/pull/5029) by [@TerminallyChilI](https://github.com/TerminallyChilI)).
- Fixed `pi.getAllTools()` to expose each tool's `promptGuidelines` for extensions that need per-tool guideline attribution ([#4879](https://github.com/earendil-works/pi/issues/4879)).
- Fixed OpenAI Codex Responses replay after switching from Anthropic extended-thinking sessions by generating unique fallback message item IDs for converted thinking/text blocks ([#5148](https://github.com/earendil-works/pi/issues/5148)).
- Fixed Anthropic-compatible replay for providers that return empty thinking signatures by adding an opt-in `allowEmptySignature` compatibility flag ([#4464](https://github.com/earendil-works/pi/issues/4464)).
- Fixed OpenAI and OpenRouter GPT-5.5 Pro thinking level metadata to expose only supported medium, high, and xhigh efforts.
- Fixed OpenCode Go Kimi K2.6 thinking-off requests to send `thinking: "none"` ([#5078](https://github.com/earendil-works/pi/issues/5078)).
- Fixed Xiaomi Token Plan model metadata to omit unsupported `mimo-v2-flash` variants ([#5075](https://github.com/earendil-works/pi/issues/5075)).
- Fixed follow-up messages queued by `agent_end` extension handlers to drain before the agent becomes idle ([#5115](https://github.com/earendil-works/pi/pull/5115) by [@DanielThomas](https://github.com/DanielThomas)).
- Fixed extension input events to report `streamingBehavior` only for prompts actually queued during streaming ([#5107](https://github.com/earendil-works/pi/pull/5107) by [@DanielThomas](https://github.com/DanielThomas)).
- Fixed system prompt tool-selection guidance to avoid preferring unavailable file exploration tools ([#5132](https://github.com/earendil-works/pi/issues/5132)).
- Fixed fenced `diff` code blocks and other highlight.js scopes to keep theme-aware syntax colors after the `cli-highlight` replacement ([#5092](https://github.com/earendil-works/pi/issues/5092)).

## [0.76.0] - 2026-05-27

### New Features

- **Explicit session IDs for automation** - `--session-id <id>` lets scripts create or resume an exact project-local session. See [Sessions](docs/usage.md#sessions).
- **RPC bash output can stay out of model context** - RPC clients can pass `excludeFromContext` to `bash` for commands whose output should not be sent with the next prompt. See [RPC mode](docs/rpc.md#bash).
- **More predictable provider retries and timeouts** - Codex WebSocket/SSE waits are bounded, and `retry.provider.maxRetries` controls provider retries instead of hidden SDK defaults. See [Retry settings](docs/settings.md#retry).
- **Better terminal editing across environments** - Apple Terminal Shift+Enter, Windows/JetBrains capability detection, and Unicode-aware word navigation improve interactive editing. See [Terminal setup](docs/terminal-setup.md) and [Keybindings](docs/keybindings.md).

### Added

- Added `--session-id` to let CLI callers use an exact project-local session ID, creating it if missing ([#4874](https://github.com/earendil-works/pi/issues/4874)).
- Added `excludeFromContext` flag to the `bash` RPC command for parity with the internal `executeBash` API ([#5039](https://github.com/earendil-works/pi/issues/5039)).

### Fixed

- Fixed user message transcript rendering to preserve user-authored ordered-list markers ([#5013](https://github.com/earendil-works/pi/issues/5013)).
- Fixed self-update commands to bypass npm, pnpm, and Bun minimum release age gates for explicit `pi update` runs ([#4929](https://github.com/earendil-works/pi/issues/4929)).
- Fixed context token estimates to count user image attachments consistently with tool result images ([#4983](https://github.com/earendil-works/pi/issues/4983)).
- Fixed `httpIdleTimeoutMs` to apply to OpenAI Codex Responses WebSocket idle waits, added `websocketConnectTimeoutMs` for bounded WebSocket connect waits, and added a 10s Codex SSE response-header timeout ([#4945](https://github.com/earendil-works/pi/issues/4945)).
- Fixed `RpcClient` to reject pending requests and consume stdin pipe errors when the child process exits unexpectedly ([#4764](https://github.com/earendil-works/pi/issues/4764)).
- Fixed managed npm extension updates to avoid package managers installing or resolving pi host packages as peer dependencies ([#4907](https://github.com/earendil-works/pi/issues/4907)).
- Fixed RPC mode raw stdout writes to retry transient backpressure errors and flush queued protocol output during shutdown ([#4897](https://github.com/earendil-works/pi/issues/4897)).
- Fixed OpenAI Codex Responses cache-affinity headers to send `session-id` instead of proxy-incompatible `session_id` ([#4967](https://github.com/earendil-works/pi/issues/4967)).
- Fixed `openai-codex/gpt-5.3-codex-spark` model metadata to use its 128k context window ([#4969](https://github.com/earendil-works/pi/issues/4969)).
- Fixed OpenRouter/Poolside context overflow detection for `maximum allowed input length` errors ([#4943](https://github.com/earendil-works/pi/issues/4943)).
- Fixed provider retry controls so `retry.provider.maxRetries` is honored, SDK retries default to `0`, and quota/billing 429s are not retried behind Pi's retry handling ([#4991](https://github.com/earendil-works/pi-mono/pull/4991) by [@mitsuhiko](https://github.com/mitsuhiko)).
- Fixed Apple Terminal `Shift+Enter` by detecting local macOS modifier state when Terminal.app sends plain Return.
- Fixed Windows Terminal capability detection to enable OSC 8 hyperlinks, preserving clickable long URLs across wrapped lines ([#4923](https://github.com/earendil-works/pi/issues/4923)).
- Fixed JetBrains terminal capability detection to enable truecolor while disabling unsupported OSC 8 hyperlinks ([#5037](https://github.com/earendil-works/pi-mono/pull/5037) by [@Perlence](https://github.com/Perlence)).
- Fixed editor and input word navigation/deletion to use Unicode word boundaries while preserving ASCII punctuation boundaries ([#5022](https://github.com/earendil-works/pi-mono/pull/5022) by [@haoqixu](https://github.com/haoqixu), [#5067](https://github.com/earendil-works/pi-mono/pull/5067) by [@haoqixu](https://github.com/haoqixu), [#5068](https://github.com/earendil-works/pi-mono/pull/5068) by [@haoqixu](https://github.com/haoqixu)).
- Fixed the development docs `AGENTS.md` link to point at the pi-mono guidelines ([#5041](https://github.com/earendil-works/pi/issues/5041)).

## [0.75.5] - 2026-05-23

### New Features

- **Cleaner read tool output** - Collapsed `read` tool cards now show only the read line by default, while `Ctrl+O` still expands the full file content.
- **Faster file tools on Windows** - Built-in file tools now use async filesystem operations during streaming, and image resizes run off the main TUI thread in a worker.
- **More reliable package updates** - `pi update` and git package installs now reconcile pinned git refs and keep package settings intact. See [Packages](docs/packages.md).
- **Custom Anthropic-compatible adaptive thinking** - Custom provider model configs can opt into adaptive-thinking Claude behavior with `compat.forceAdaptiveThinking`. See [Custom providers](docs/custom-provider.md) and [Models](docs/models.md).

### Added

- Added `compat.forceAdaptiveThinking` support to custom Anthropic-compatible model configuration docs and validation ([#4797](https://github.com/earendil-works/pi-mono/pull/4797) by [@mbazso](https://github.com/mbazso)).
- Added a standard unified patch to edit tool result details for SDK consumers ([#4821](https://github.com/earendil-works/pi/issues/4821)).
- Added a Codex subscription login method selector with device-code auth for headless environments.

### Changed

- Changed collapsed read tool cards to show only the read line until expanded ([#4916](https://github.com/earendil-works/pi/issues/4916)).
- Replaced the inherited optional `koffi` dependency for Windows VT input with a tiny vendored native helper, reducing install size while preserving Shift+Tab handling ([#4480](https://github.com/earendil-works/pi/issues/4480)).
- Changed the root development install documentation to use `npm install --ignore-scripts` ([#4868](https://github.com/earendil-works/pi/issues/4868)).

### Fixed

- Fixed `pi update` to reconcile git-pinned packages to their configured ref ([#4869](https://github.com/earendil-works/pi/issues/4869)).
- Fixed package/resource path handling for Windows and glob/pattern resolution ([#4873](https://github.com/earendil-works/pi-mono/pull/4873) by [@mitsuhiko](https://github.com/mitsuhiko)).
- Fixed config pattern matching to resolve patterns from the correct base directory ([#4898](https://github.com/earendil-works/pi-mono/pull/4898) by [@haoqixu](https://github.com/haoqixu)).
- Fixed theme pickers to list themes by their content name instead of file stem ([#4830](https://github.com/earendil-works/pi-mono/pull/4830) by [@Perlence](https://github.com/Perlence)).
- Fixed OpenCode Zen/Go requests to send per-session OpenCode routing headers ([#4847](https://github.com/earendil-works/pi/issues/4847)).
- Fixed Amazon Bedrock provider loading under strict package managers by inheriting the declared `@smithy/node-http-handler` dependency from `@earendil-works/pi-ai` ([#4842](https://github.com/earendil-works/pi/issues/4842)).
- Fixed inherited Amazon Bedrock Claude requests to send the model output token cap by default, avoiding Bedrock's 4096-token default truncation ([#4848](https://github.com/earendil-works/pi/issues/4848)).
- Fixed exported session HTML to escape quote characters in attribute values ([#4832](https://github.com/earendil-works/pi/issues/4832)).
- Fixed GitHub Copilot device-code login to keep opening the verification URL in browser-capable environments while ignoring browser launch failures for headless use ([#4788](https://github.com/earendil-works/pi-mono/pull/4788) by [@vegarsti](https://github.com/vegarsti)).
- Fixed git package installs to reconcile existing checkouts to the requested ref and update package settings without losing filters ([#4870](https://github.com/earendil-works/pi/issues/4870)).
- Published a 0.74.2 rescue release that tells Node 20 users to upgrade Node before updating to newer Pi versions ([#4876](https://github.com/earendil-works/pi/issues/4876)).
- Fixed final bash tool cards to avoid rendering duplicate full-output truncation paths ([#4819](https://github.com/earendil-works/pi/issues/4819)).
- Fixed bash tool truncation line counts to ignore the trailing newline as an extra output line ([#4818](https://github.com/earendil-works/pi/issues/4818)).
- Fixed footer home-directory abbreviation to avoid shortening sibling paths that only share the same prefix ([#4878](https://github.com/earendil-works/pi/issues/4878)).
- Fixed macOS Bun release binaries to resolve the native clipboard sidecar so Ctrl+V image paste can load `@mariozechner/clipboard` ([#4307](https://github.com/earendil-works/pi/issues/4307)).
- Fixed coding-agent tools to avoid synchronous filesystem operations during streaming and moved image resizing off the main TUI thread ([#4756](https://github.com/earendil-works/pi-mono/pull/4756) by [@mitsuhiko](https://github.com/mitsuhiko)).

## [0.75.4] - 2026-05-20

### New Features

- **Hardened npm install and release path** - Pi now ships the CLI with a generated shrinkwrap for transitive dependencies, blocks accidental lockfile changes, verifies dependency pinning and lifecycle-script allowlists in checks, disables lifecycle scripts for self-update and local release installs where supported, and smoke-tests isolated npm and Bun installs before release. See [Supply-chain hardening](../../README.md#supply-chain-hardening).

### Added

- Added interactive update notes after `pi update` runs, so users can see the installed version's changelog before continuing ([#4724](https://github.com/earendil-works/pi-mono/pull/4724) by [@mitsuhiko](https://github.com/mitsuhiko)).
- Exported image resize utilities from the package root for SDK consumers ([#4775](https://github.com/earendil-works/pi-mono/pull/4775) by [@xl0](https://github.com/xl0)).

### Changed

- Changed source syntax to avoid TypeScript constructs that require JavaScript emit, keeping core sources compatible with Node.js strip-only TypeScript checks.
- Removed web UI workspace references from the CLI package and dropped the package-level development watch script.
- Published npm installs now include an `npm-shrinkwrap.json` to lock transitive dependencies for the CLI package.
- Improved terminal theme detection for light/dark and truecolor handling.
- Changed self-update package-manager commands to disable lifecycle scripts during reinstall.

### Fixed

- Fixed the system prompt to tell models to resolve pi docs and examples under the absolute package paths before reading topic-specific relative references ([#4752](https://github.com/earendil-works/pi/issues/4752)).
- Fixed extension `ctx.abort()` during tool-call preflight to stop later confirmations and restore queued interactive input like Escape ([#4276](https://github.com/earendil-works/pi/issues/4276)).
- Fixed AgentSession retry, compaction, and event settlement to use the awaited agent lifecycle instead of a separate event queue, and added `willRetry` to `agent_end` session events.
- Fixed forked session runtime state to keep the active session id aligned with the fork target ([#4799](https://github.com/earendil-works/pi-mono/pull/4799) by [@Perlence](https://github.com/Perlence)).
- Fixed the subagent extension's parallel mode to return useful per-task output and failed-task diagnostics to the parent model instead of 100-character previews ([#4710](https://github.com/earendil-works/pi/issues/4710)).
- Fixed Windows local bash execution to hide helper console windows when launched from background SDK processes ([#4699](https://github.com/earendil-works/pi/issues/4699)).
- Fixed managed npm extension folders to set cloud-sync ignore metadata where supported ([#4763](https://github.com/earendil-works/pi/issues/4763)).
- Fixed HTTP idle timeout configuration so long-running provider streams can avoid premature idle disconnects ([#4759](https://github.com/earendil-works/pi-mono/pull/4759) by [@mitsuhiko](https://github.com/mitsuhiko)).
- Fixed default system prompt boundaries to use explicit XML tags for clearer file separation ([#4709](https://github.com/earendil-works/pi-mono/pull/4709) by [@herrnel](https://github.com/herrnel)).
- Fixed HTML share/export sidebar clicks for shared tool entries to scroll to the rendered tool call ([#4664](https://github.com/earendil-works/pi-mono/pull/4664) by [@yzhg1983](https://github.com/yzhg1983)).
- Fixed theme palettes to set explicit text colors and avoid terminal-default color drift.
- Fixed truecolor detection to align terminal image rendering and interactive theme decisions.
- Fixed loader indicator startup inherited from `@earendil-works/pi-tui` so initialization cannot run before frames are available.
- Fixed OpenAI-compatible default output token requests inherited from `@earendil-works/pi-ai` to avoid reserving impossible context windows on servers such as vLLM ([#4675](https://github.com/earendil-works/pi/issues/4675)).
- Fixed OpenAI prompt cache keys inherited from `@earendil-works/pi-ai` to stay within the 64-character provider limit ([#4720](https://github.com/earendil-works/pi/issues/4720)).
- Fixed Windows npm-family package commands for fnm-managed Node.js installs that expose both extensionless Unix scripts and `.cmd` shims ([#4793](https://github.com/earendil-works/pi/issues/4793)).

## [0.75.3] - 2026-05-18

### Fixed

- Fixed undici 8 HTTP/2 destroyed-session races crashing the Node CLI by preserving the previous HTTP/1.1-only fetch dispatcher behavior ([#4681](https://github.com/earendil-works/pi/issues/4681)).

## [0.75.2] - 2026-05-18

### Fixed

- Fixed Bun-compiled release binaries failing to start when Bun's built-in undici shim lacks npm undici's `install` export ([#4661](https://github.com/earendil-works/pi-mono/pull/4661) by [@dmasiero](https://github.com/dmasiero)).
- Fixed Xiaomi MiMo generated model metadata to replay assistant tool-call messages with `reasoning_content` for thinking-mode multi-turn requests, inherited from `@earendil-works/pi-ai` ([#4678](https://github.com/earendil-works/pi/issues/4678)).
- Fixed Windows external editor handoff so vim/nvim can receive input after opening from the TUI ([#4612](https://github.com/earendil-works/pi/issues/4612)).
- Fixed Windows npm self-updates to move loaded native dependency packages out of the active install before reinstalling pi ([#4157](https://github.com/earendil-works/pi/issues/4157)).
- Fixed `pi update --self` detection for pnpm v11 global installs whose package path resolves through the pnpm store ([#4647](https://github.com/earendil-works/pi/issues/4647)).
- Fixed Windows pnpm self-updates to resolve pnpm command shims and run through pnpm instead of requiring manual updates ([#4157](https://github.com/earendil-works/pi/issues/4157)).
- Fixed Windows npm-family command execution to use cross-spawn instead of parsing `.cmd` shim internals ([#4665](https://github.com/earendil-works/pi/issues/4665)).

## [0.75.1] - 2026-05-18

### Fixed

- Fixed config selectors to scale their visible row count to terminal height ([#4243](https://github.com/earendil-works/pi-mono/pull/4243) by [@samjonester](https://github.com/samjonester)).
- Fixed Anthropic-compatible API-key requests to ignore unrelated `ANTHROPIC_AUTH_TOKEN` environment values, avoiding invalid bearer credentials for providers such as Xiaomi MiMo inherited from `@earendil-works/pi-ai` ([#4342](https://github.com/earendil-works/pi/issues/4342)).
- Fixed Amazon Bedrock message conversion to skip unknown content blocks instead of failing the stream, inherited from `@earendil-works/pi-ai` ([#4223](https://github.com/earendil-works/pi/issues/4223)).
- Fixed Azure OpenAI Responses and OpenAI Responses error formatting to prefix HTTP status codes onto `errorMessage`, so transient 5xx and 429 errors are correctly matched by the agent-level auto-retry classifier inherited from `@earendil-works/pi-ai` ([#4232](https://github.com/earendil-works/pi/issues/4232)).
- Fixed OpenCode Go Kimi reasoning replay by normalizing streamed `reasoning` fields back to `reasoning_content` for OpenCode Go only, inherited from `@earendil-works/pi-ai` ([#4251](https://github.com/earendil-works/pi/issues/4251)).
- Fixed Xiaomi MiMo model metadata to use the OpenAI-compatible endpoints and `openai-completions` API, restoring multi-turn thinking/tool-call sessions inherited from `@earendil-works/pi-ai` ([#4505](https://github.com/earendil-works/pi/issues/4505)).
- Fixed JSON parse failures for compressed fetch responses under Node 26.0 by installing undici fetch globals alongside pi's global dispatcher ([#4650](https://github.com/earendil-works/pi/issues/4650), [#4652](https://github.com/earendil-works/pi/issues/4652), [#4653](https://github.com/earendil-works/pi/issues/4653)).
- Fixed npm-family package commands on Windows to avoid shell argument splitting when install prefixes contain spaces ([#4623](https://github.com/earendil-works/pi/issues/4623)).

### Removed

- Removed non-working OpenAI Codex fast model variants inherited from `@earendil-works/pi-ai`.

## [0.75.0] - 2026-05-17

### Breaking Changes

- Raised the minimum supported Node.js version to 22.19.0.

### Fixed

- Fixed compaction summary calls to use custom agent stream functions, preserving proxy-backed LLM routing ([#4484](https://github.com/earendil-works/pi/issues/4484)).
- Fixed system prompt and context file boundaries to use explicit XML tags instead of Markdown headings, reducing inconsistent boundary ingestion by models ([#4541](https://github.com/earendil-works/pi-mono/pull/4541) by [@herrnel](https://github.com/herrnel)).
- Fixed OpenAI Codex generated model metadata to use the current upstream model list inherited from `@earendil-works/pi-ai` ([#4603](https://github.com/earendil-works/pi-mono/pull/4603) by [@mattiacerutti](https://github.com/mattiacerutti)).
- Fixed GitHub Copilot GPT model thinking metadata inherited from `@earendil-works/pi-ai` to map unsupported minimal thinking to low ([#4622](https://github.com/earendil-works/pi-mono/pull/4622) by [@mattiacerutti](https://github.com/mattiacerutti)).
- Fixed user-scoped npm pi packages to install under `~/.pi/agent/npm/` instead of npm's global package root, avoiding permission errors with system-managed Node installs ([#4587](https://github.com/earendil-works/pi/issues/4587)).
- Fixed Mistral requests failing after the global fetch proxy/timeout workaround by removing the custom fetch override and using undici 8 dispatcher support instead ([#4619](https://github.com/earendil-works/pi/issues/4619)).
- Fixed default output token requests for models whose advertised output limit is effectively their full context window, avoiding impossible provider requests inherited from `@earendil-works/pi-ai` ([#4614](https://github.com/earendil-works/pi/issues/4614)).

## [0.74.1] - 2026-05-16

### New Features

- **Image generation support** - Added image generation APIs, generated image model metadata, and built-in OpenRouter image generation support inherited from `@earendil-works/pi-ai`.
- **Together AI provider** - Added Together AI as a built-in provider with `/login` API-key auth, default model resolution, and setup docs. See [README.md#providers--models](README.md#providers--models) and [docs/providers.md](docs/providers.md).
- **Windows ARM64 standalone binaries** - Added standalone release artifacts for Windows ARM64.
- **Improved terminal and markdown rendering** - Added markdown list indentation, task-list checkbox rendering, large markdown robustness, and inline image placement fixes inherited from `@earendil-works/pi-tui`.

### Added

- Added image generation support from `@earendil-works/pi-ai`, including image generation APIs, image model metadata, and built-in OpenRouter image generation support ([#3887](https://github.com/earendil-works/pi-mono/pull/3887) by [@cristinaponcela](https://github.com/cristinaponcela)).
- Added Together AI to built-in provider setup, `/login` API-key auth, and default model resolution ([#3624](https://github.com/earendil-works/pi-mono/pull/3624) by [@Nutlope](https://github.com/Nutlope)).
- Added Windows ARM64 standalone binary release artifacts ([#4458](https://github.com/earendil-works/pi/pull/4458) by [@brianmichel](https://github.com/brianmichel)).

### Fixed

- Fixed Node 26 OpenAI-compatible streams timing out after five idle minutes by routing global fetch through pi's undici dispatcher ([#4519](https://github.com/earendil-works/pi/issues/4519)).
- Fixed pnpm global package installs by resolving the global package root from pnpm's layout.
- Fixed macOS clipboard access errors under sandboxed pasteboard denial so they do not abort the process ([#4492](https://github.com/earendil-works/pi/issues/4492)).
- Fixed the scoped model startup hint to show the configured model-cycle keybinding ([#4508](https://github.com/earendil-works/pi/issues/4508)).
- Fixed resource path display to disambiguate package/resource names that collide across package locations.
- Fixed `fd` auto-download on macOS x86_64 by pinning the last release that ships an Intel macOS binary ([#4559](https://github.com/earendil-works/pi/issues/4559)).
- Fixed skill diagnostics to stop warning when a skill name differs from its parent directory ([#4534](https://github.com/earendil-works/pi/issues/4534)).
- Fixed prompt template argument parsing to split unquoted multiline input on newlines ([#4553](https://github.com/earendil-works/pi/issues/4553)).
- Fixed `--resume` session listing to cap in-flight session metadata loads and avoid OOM on large session histories ([#4583](https://github.com/earendil-works/pi/issues/4583)).
- Fixed interactive error messages to render with trailing spacing so reload errors do not run into resource listings ([#4510](https://github.com/earendil-works/pi/issues/4510)).
- Fixed `.agents` package provenance metadata to survive package-manager scans.
- Fixed nested code fences in the Termux setup documentation so the example AGENTS.md renders correctly ([#4503](https://github.com/earendil-works/pi/issues/4503)).
- Fixed tool output expansion while extension confirmation dialogs are focused ([#4429](https://github.com/earendil-works/pi/issues/4429)).
- Fixed auto-retry for Anthropic streams that end before `message_stop` ([#4433](https://github.com/earendil-works/pi/issues/4433)).
- Fixed compaction summary calls to clamp requested output tokens to model limits.
- Fixed uncaught interactive-mode exceptions to restore the terminal before exiting ([#4426](https://github.com/earendil-works/pi-mono/pull/4426) by [@ofa1](https://github.com/ofa1)).
- Fixed ANSI stripping to match `strip-ansi` behavior after dependency removal.
- Fixed UUIDv7 sequence generation shared by session IDs after dependency removal.
- Fixed OpenRouter cached-token usage accounting, Fireworks caching compatibility, and OpenAI Codex WebSocket proxy handling inherited from `@earendil-works/pi-ai`.
- Fixed markdown list wrapping, task-list checkboxes, large markdown rendering, WezTerm Kitty keyboard escape handling, and short-viewport inline image placement inherited from `@earendil-works/pi-tui`.
- Fixed theme sharing across package scopes so extensions do not crash with `Theme not initialized` ([#4333](https://github.com/earendil-works/pi/issues/4333)).
- Fixed keybinding hints to show Option instead of Alt on macOS ([#4289](https://github.com/earendil-works/pi/issues/4289)).
- Fixed the interactive update notification to render the changelog as an OSC 8 hyperlink when the terminal supports hyperlinks ([#4280](https://github.com/earendil-works/pi/issues/4280)).

## [0.74.0] - 2026-05-07

### Changed

- Updated repository links and package references for the move to `earendil-works/pi-mono` and `@earendil-works/*` package scopes.

## [0.73.1] - 2026-05-07

### New Features

- **Self-update support for the npm scope migration**: `pi update --self` now supports the upcoming package rename from `@mariozechner/pi-coding-agent` to `@earendil-works/pi-coding-agent`. After the new package is published, existing global installs can update through the normal self-update flow; pi will uninstall the old global package and install the package name returned by the version check endpoint.
- **Interactive OAuth login selection**: OAuth providers can now present multiple login choices in `/login`, enabling provider-specific interactive authentication flows. See [Providers](docs/providers.md).
- **JSONC-style `models.json` parsing**: `models.json` now allows comments and trailing commas, making custom provider and model configuration easier to maintain. See [Providers](docs/providers.md) and [Custom Providers](docs/custom-provider.md).

### Added

- Added interactive login selection support so OAuth providers can present multiple login choices ([#4190](https://github.com/earendil-works/pi-mono/pull/4190) by [@mitsuhiko](https://github.com/mitsuhiko)).

### Changed

- Changed `pi update --self` to honor the active package name returned by the Pi version check endpoint, defaulting to the current package when omitted and uninstalling the old global package before installing a renamed package.
- Changed extension loading to use upstream `jiti` 2.7 instead of the `@mariozechner/jiti` fork ([#4244](https://github.com/earendil-works/pi-mono/pull/4244) by [@pi0](https://github.com/pi0)).
- Changed `models.json` parsing to allow comments and trailing commas ([#4162](https://github.com/earendil-works/pi-mono/pull/4162) by [@julien-c](https://github.com/julien-c)).

### Fixed

- Fixed `pi -p` treating prompts that start with YAML frontmatter as extension flags instead of user messages ([#4163](https://github.com/badlogic/pi-mono/issues/4163)).
- Fixed pending tool results not updating in the live TUI after toggling thinking block visibility while the tool is running ([#4167](https://github.com/badlogic/pi-mono/issues/4167)).
- Fixed `/copy` reporting success on Linux without writing the clipboard on Wayland-only compositors (Hyprland, Niri, ...) by skipping the X11-only native addon on Linux and routing through `wl-copy`/`xclip`/`xsel` instead ([#4177](https://github.com/badlogic/pi-mono/issues/4177)).
- Fixed HTML session exports to strip skill wrapper XML from rendered user messages ([#4234](https://github.com/earendil-works/pi-mono/pull/4234) by [@aliou](https://github.com/aliou)).
- Fixed OpenAI-compatible chat completion streams that interleave content and tool-call deltas in the same choice.
- Fixed OpenAI Codex OAuth refresh failures writing directly to stderr while the TUI is active ([#4141](https://github.com/badlogic/pi-mono/issues/4141)).
- Fixed OpenAI Codex Responses requests to send a non-empty system prompt ([#4184](https://github.com/earendil-works/pi-mono/issues/4184)).
- Fixed Kimi For Coding model resolution for the Kimi K2 P6 alias ([#4218](https://github.com/earendil-works/pi-mono/issues/4218)).
- Fixed Kitty inline image redraws to stay within TUI-owned terminal regions and avoid writing below the active viewport.
- Fixed Kitty inline image rendering by letting the terminal allocate image ids and bounding parsed image ids to valid values.
- Fixed inline image capability detection to disable inline images in cmux terminals.

## [0.73.0] - 2026-05-04

### New Features

- **Xiaomi MiMo API billing and regional Token Plan providers** - `xiaomi` now uses API billing, with separate `xiaomi-token-plan-{cn,ams,sgp}` providers. See [docs/providers.md#api-keys](docs/providers.md#api-keys) and [README.md#providers--models](README.md#providers--models). ([#4112](https://github.com/badlogic/pi-mono/pull/4112) by [@Phoen1xCode](https://github.com/Phoen1xCode))
- **Incremental bash output streaming** - Bash tool output now appears while commands run instead of only after completion. ([#4145](https://github.com/badlogic/pi-mono/issues/4145))
- **Compact read rendering** - Interactive `read` output for Pi docs, context files, and skills is collapsed by default and shows selected line ranges.

### Breaking Changes

- Switched the built-in `xiaomi` provider from Token Plan AMS to Xiaomi's API billing endpoint, and renamed its `/login` display from "Xiaomi MiMo Token Plan" to "Xiaomi MiMo". `XIAOMI_API_KEY` now refers to the API billing key from [platform.xiaomimimo.com](https://platform.xiaomimimo.com). Users on Token Plan should switch to the appropriate `xiaomi-token-plan-*` provider and set the corresponding env var ([#4112](https://github.com/badlogic/pi-mono/pull/4112) by [@Phoen1xCode](https://github.com/Phoen1xCode)).

### Added

- Added three Xiaomi MiMo Token Plan regional providers visible in `/login`: `xiaomi-token-plan-cn` (`XIAOMI_TOKEN_PLAN_CN_API_KEY`), `xiaomi-token-plan-ams` (`XIAOMI_TOKEN_PLAN_AMS_API_KEY`), `xiaomi-token-plan-sgp` (`XIAOMI_TOKEN_PLAN_SGP_API_KEY`). Each defaults to `mimo-v2.5-pro` ([#4112](https://github.com/badlogic/pi-mono/pull/4112) by [@Phoen1xCode](https://github.com/Phoen1xCode)).

### Changed

- Changed `read` tool rendering to collapse Pi documentation, AGENTS/CLAUDE context files, and `SKILL.md` contents by default in interactive output.

### Fixed

- Fixed generated OpenAI-compatible model metadata for Qwen 3.5/3.6 and MiniMax M2.7, so those models work through the built-in provider catalog ([#4110](https://github.com/badlogic/pi-mono/pull/4110) by [@jsynowiec](https://github.com/jsynowiec)).
- Fixed Bedrock Claude Opus 4.7 `xhigh` thinking requests by preserving the provider's native effort value.
- Fixed OpenAI Codex WebSocket transport to fall back to SSE when setup fails before streaming starts, and surface transport diagnostics in the assistant message ([#4133](https://github.com/badlogic/pi-mono/issues/4133)).
- Fixed OpenAI Codex WebSocket transport keeping `--print` and JSON mode processes alive after the response by closing cached WebSocket sessions during session shutdown ([#4103](https://github.com/badlogic/pi-mono/issues/4103)).
- Fixed compact `read` tool calls to render directly and include selected line ranges in interactive output.
- Fixed interactive sessions to exit when terminal input is lost instead of continuing in a broken state.
- Fixed bash tool output to stream incrementally while commands run instead of waiting for command completion ([#4145](https://github.com/badlogic/pi-mono/issues/4145)).
- Fixed selector and autocomplete fuzzy ranking to prioritize exact matches.

## [0.72.1] - 2026-05-02

## [0.72.0] - 2026-05-01

### New Features

- **Xiaomi MiMo Token Plan provider** - New Anthropic-compatible provider with `XIAOMI_API_KEY` auth, default model (`mimo-v2.5-pro`), and `/login` display. See [docs/providers.md](docs/providers.md). ([#4005](https://github.com/badlogic/pi-mono/pull/4005) by [@Phoen1xCode](https://github.com/Phoen1xCode)).
- **Model thinking level metadata** - Models can now declare which thinking levels they support via `thinkingLevelMap`, replacing the old `reasoningEffortMap`. See [docs/models.md#thinking-level-map](docs/models.md#thinking-level-map) and [docs/custom-provider.md](docs/custom-provider.md). ([#3208](https://github.com/badlogic/pi-mono/issues/3208)).
- **Custom provider base URL overrides** - `pi.registerProvider()` now respects per-model `baseUrl` settings. See [docs/custom-provider.md](docs/custom-provider.md). ([#4063](https://github.com/badlogic/pi-mono/issues/4063)).
- **Post-turn stop callback** - Agent loop can now exit gracefully after a completed turn via `shouldStopAfterTurn`. See [`packages/agent/README.md`](https://github.com/badlogic/pi-mono/blob/main/packages/agent/README.md).
- **Self-update detection fix** - `pi` now correctly identifies and applies available updates. ([#3942](https://github.com/badlogic/pi-mono/issues/3942), [#3980](https://github.com/badlogic/pi-mono/issues/3980), [#3922](https://github.com/badlogic/pi-mono/issues/3922)).

### Breaking Changes

- Replaced `compat.reasoningEffortMap` in `models.json` and `pi.registerProvider()` model definitions with model-level `thinkingLevelMap` ([#3208](https://github.com/badlogic/pi-mono/issues/3208)). Migration: move old mappings from `compat.reasoningEffortMap` to `thinkingLevelMap`. Use string values for provider-specific thinking values and `null` for unsupported pi levels that should be hidden and skipped by cycling. See `docs/models.md#thinking-level-map` and `docs/custom-provider.md`.

### Added

- Added Xiaomi MiMo Token Plan provider support with `XIAOMI_API_KEY`, default model resolution, `/login` display support, and provider documentation ([#4005](https://github.com/badlogic/pi-mono/pull/4005) by [@Phoen1xCode](https://github.com/Phoen1xCode)).
- Added model-level `thinkingLevelMap` support in `models.json` and `pi.registerProvider()`, allowing models to expose only the thinking levels they actually support ([#3208](https://github.com/badlogic/pi-mono/issues/3208)).
- Added `shouldStopAfterTurn` agent loop callback for post-turn stop control, inherited from `@mariozechner/pi-agent-core`. See [`packages/agent/README.md`](https://github.com/badlogic/pi-mono/blob/main/packages/agent/README.md).

### Fixed

- Fixed the default transport setting to use `auto`, allowing OpenAI Codex to use cached WebSocket context when available ([#4083](https://github.com/badlogic/pi-mono/issues/4083)).
- Fixed `pi.registerProvider()` to honor per-model `baseUrl` overrides ([#4063](https://github.com/badlogic/pi-mono/issues/4063)).
- Fixed self-update detection so `pi` correctly identifies when a newer version is available and applies updates ([#3942](https://github.com/badlogic/pi-mono/issues/3942), [#3980](https://github.com/badlogic/pi-mono/issues/3980), [#3922](https://github.com/badlogic/pi-mono/issues/3922)).

## [0.71.1] - 2026-05-01

### Added

- Added `websocket-cached` to the transport setting options for the OpenAI Codex provider used with ChatGPT subscription auth. This keeps the same WebSocket open for a session and, after the first request, sends only the new conversation items instead of resending the full chat history when possible.

## [0.71.0] - 2026-04-30

### Breaking Changes

- Removed built-in Google Gemini CLI and Google Antigravity support. Existing configurations using those providers must switch to another supported provider.

### New Features

- Cloudflare AI Gateway provider support with `CLOUDFLARE_API_KEY`/`CLOUDFLARE_ACCOUNT_ID`/`CLOUDFLARE_GATEWAY_ID`, default model resolution, and `/login` display. See [docs/providers.md#cloudflare-ai-gateway](docs/providers.md#cloudflare-ai-gateway). ([#3856](https://github.com/badlogic/pi-mono/pull/3856) by [@mchenco](https://github.com/mchenco)).
- Moonshot AI provider support with `MOONSHOT_API_KEY`, default model resolution, and `/login` display.
- Mistral Medium 3.5 built-in model support. See [docs/providers.md#api-keys](docs/providers.md#api-keys). ([#4009](https://github.com/badlogic/pi-mono/pull/4009) by [@technocidal](https://github.com/technocidal)).
- Extension APIs can replace finalized `message_end` messages, wrap custom editor factories via `ctx.ui.getEditorComponent()`, and observe thinking level changes. See [docs/extensions.md#message_start--message_update--message_end](docs/extensions.md#message_start--message_update--message_end), [docs/extensions.md#widgets-status-and-footer](docs/extensions.md#widgets-status-and-footer), and [docs/extensions.md#thinking_level_select](docs/extensions.md#thinking_level_select).
- `PI_CODING_AGENT_SESSION_DIR` configures session storage from the environment. See [docs/usage.md#environment-variables](docs/usage.md#environment-variables).

### Added

- Added Cloudflare AI Gateway as a built-in provider with `CLOUDFLARE_API_KEY`/`CLOUDFLARE_ACCOUNT_ID`/`CLOUDFLARE_GATEWAY_ID` setup, default model resolution, `/login` display support, and provider documentation ([#3856](https://github.com/badlogic/pi-mono/pull/3856) by [@mchenco](https://github.com/mchenco)).
- Added Moonshot AI as a built-in provider with `MOONSHOT_API_KEY` setup, default model resolution, and `/login` display support.
- Added Mistral Medium 3.5 built-in model support via `@mariozechner/pi-ai` ([#4009](https://github.com/badlogic/pi-mono/pull/4009) by [@technocidal](https://github.com/technocidal)).
- Added routed OpenAI-compatible response model metadata in assistant messages, so providers such as OpenRouter can expose the concrete model used ([#3968](https://github.com/badlogic/pi-mono/pull/3968) by [@purrgrammer](https://github.com/purrgrammer)).
- Added `PI_CODING_AGENT_SESSION_DIR` as an environment equivalent to `--session-dir` ([#4027](https://github.com/badlogic/pi-mono/issues/4027)).
- Added `message_end` extension result support for replacing finalized messages, enabling extensions to override assistant usage cost ([#3982](https://github.com/badlogic/pi-mono/issues/3982)).
- Added top-level `name` support to `pi.registerProvider()` so extension-registered providers can show a friendly name in `/login` ([#3956](https://github.com/badlogic/pi-mono/issues/3956)).
- Added `ctx.ui.getEditorComponent()` so extensions can wrap the currently configured custom editor factory ([#3935](https://github.com/badlogic/pi-mono/issues/3935)).
- Added a `thinking_level_select` extension event for observing thinking level changes ([#3888](https://github.com/badlogic/pi-mono/issues/3888)).

### Fixed

- Fixed WSL clipboard image paste by passing the PowerShell save path directly instead of through a custom environment variable ([#2469](https://github.com/badlogic/pi-mono/issues/2469)).
- Fixed Google Vertex Gemini 3 tool call replay for unsigned tool calls ([#4032](https://github.com/badlogic/pi-mono/issues/4032)).
- Fixed blocked `edit` tool results rendering the rejection reason twice after interactive extension confirmation ([#3830](https://github.com/badlogic/pi-mono/issues/3830)).
- Fixed extension-triggered thinking level changes refreshing the interactive editor border immediately ([#3888](https://github.com/badlogic/pi-mono/issues/3888)).
- Fixed the coding-agent README See Also link to point at `@mariozechner/pi-agent-core` ([#4023](https://github.com/badlogic/pi-mono/issues/4023)).
- Fixed `grep` and `find` tool argument injection for flag-like search patterns ([#4018](https://github.com/badlogic/pi-mono/issues/4018)).
- Fixed PowerShell shell command output on Windows by only spawning detached processes on Unix ([#4013](https://github.com/badlogic/pi-mono/pull/4013) by [@picasso250](https://github.com/picasso250)).
- Fixed Bun package manager `node_modules` discovery when `npmCommand` is configured to use Bun ([#3998](https://github.com/badlogic/pi-mono/pull/3998) by [@thirtythreeforty](https://github.com/thirtythreeforty)).
- Fixed edit and edit-preview access failures to report filesystem errors correctly ([#3955](https://github.com/badlogic/pi-mono/pull/3955) by [@rwachtler](https://github.com/rwachtler)).
- Fixed `ProcessTerminal` sizing to use `COLUMNS` and `LINES` before falling back to 80x24 ([#4004](https://github.com/badlogic/pi-mono/issues/4004)).
- Updated `@anthropic-ai/sdk` to clear GHSA-p7fg-763f-g4gf audit findings ([#3992](https://github.com/badlogic/pi-mono/issues/3992)).
- Updated `@mariozechner/clipboard` to an attested release so package managers with trust policies do not reject installs ([#3946](https://github.com/badlogic/pi-mono/issues/3946)).
- Fixed project context discovery to load `AGENTS.MD` files in addition to `AGENTS.md` ([#3949](https://github.com/badlogic/pi-mono/issues/3949)).
- Fixed `/handoff` to use compacted session context instead of pre-compaction raw messages ([#3945](https://github.com/badlogic/pi-mono/issues/3945)).
- Fixed DeepSeek V4 Flash `xhigh` thinking support so requests map to DeepSeek's `max` reasoning effort ([#3944](https://github.com/badlogic/pi-mono/issues/3944)).
- Fixed Anthropic streams that end before `message_stop` to be treated as errors instead of successful partial responses ([#3936](https://github.com/badlogic/pi-mono/issues/3936)).
- Fixed generated OpenAI-compatible DeepSeek V4 reasoning compatibility outside the direct DeepSeek provider ([#3940](https://github.com/badlogic/pi-mono/issues/3940)).
- Fixed idle follow-up submission to clear the editor like normal message submission ([#3926](https://github.com/badlogic/pi-mono/issues/3926)).
- Fixed editor rendering artifacts for Thai Sara Am and Lao AM vowel characters ([#3904](https://github.com/badlogic/pi-mono/issues/3904)).
- Fixed DeepSeek V4 Flash and V4 Pro pricing metadata to match current official rates ([#3910](https://github.com/badlogic/pi-mono/issues/3910)).
- Updated the sandbox extension example lockfile to resolve the vulnerable `lodash-es` transitive dependency ([#3901](https://github.com/badlogic/pi-mono/issues/3901)).
- Fixed DeepSeek prompt cache hits to be tracked from OpenAI-compatible usage responses ([#3880](https://github.com/badlogic/pi-mono/issues/3880)).

### Removed

- Removed the discontinued Qwen CLI OAuth custom provider extension example ([#3832](https://github.com/badlogic/pi-mono/pull/3832) by [@4h9fbZ](https://github.com/4h9fbZ)).
- Removed Google Gemini CLI and Google Antigravity built-in login, default model, documentation, and example extension support.

## [0.70.6] - 2026-04-28

### New Features

- Cloudflare Workers AI provider support with `CLOUDFLARE_API_KEY`/`CLOUDFLARE_ACCOUNT_ID` setup. See [docs/providers.md#api-keys](docs/providers.md#api-keys). ([#3851](https://github.com/badlogic/pi-mono/pull/3851) by [@mchenco](https://github.com/mchenco))
- Pi update checks now use `pi.dev` and identify Pi with a `pi/<version>` user agent. See [docs/packages.md](docs/packages.md). ([#3877](https://github.com/badlogic/pi-mono/pull/3877) by [@mitsuhiko](https://github.com/mitsuhiko))

### Added

- Added Cloudflare Workers AI as a built-in provider with `CLOUDFLARE_API_KEY`/`CLOUDFLARE_ACCOUNT_ID` setup, default model resolution, `/login` support, and provider documentation ([#3851](https://github.com/badlogic/pi-mono/pull/3851) by [@mchenco](https://github.com/mchenco)).

### Changed

- Changed Pi version checks to identify Pi with a `pi/<version>` user agent ([#3877](https://github.com/badlogic/pi-mono/pull/3877) by [@mitsuhiko](https://github.com/mitsuhiko)).

### Fixed

- Fixed config selector scroll indicators to show item counts instead of line counts ([#3820](https://github.com/badlogic/pi-mono/pull/3820) by [@aliou](https://github.com/aliou)).
- Fixed exported HTML to escape embedded image data and session metadata, preventing crafted session content from injecting markup ([#3819](https://github.com/badlogic/pi-mono/pull/3819) by [@justinpbarnett](https://github.com/justinpbarnett), [#3883](https://github.com/badlogic/pi-mono/pull/3883) by [@justinpbarnett](https://github.com/justinpbarnett)).
- Fixed Bun-based package manager startup by locating global `node_modules` relative to Bun's install layout ([#3861](https://github.com/badlogic/pi-mono/pull/3861) by [@thirtythreeforty](https://github.com/thirtythreeforty)).
- Fixed Bedrock inference profile capability checks by normalizing profile ARNs to the underlying model name.
- Fixed file discovery to fall back to `fdfind` when `fd` is unavailable.
- Fixed `pi update` to skip self-update reinstalls when the installed version is already current ([#3853](https://github.com/badlogic/pi-mono/issues/3853)).
- Fixed Cloudflare Workers AI attribution headers to honor the install telemetry setting.
- Fixed `pi update --self` detection and execution for Windows package-manager shim installs, including symlinked global package roots, and print the manual fallback command when self-update fails ([#3857](https://github.com/badlogic/pi-mono/issues/3857)).

## [0.70.5] - 2026-04-27

### Fixed

- Fixed HTML export preserving ANSI-renderer trailing padding as extra blank wrapped lines.

## [0.70.4] - 2026-04-27

### Fixed

- Fixed packaged `pi` startup failing because the session selector imported a source-only utility path.

## [0.70.3] - 2026-04-27

### New Features

- `pi update` can now update pi itself in addition to installed pi packages. See [docs/packages.md](docs/packages.md). ([#3680](https://github.com/badlogic/pi-mono/pull/3680) by [@mitsuhiko](https://github.com/mitsuhiko))
- Azure Cognitive Services endpoint support for Azure OpenAI Responses deployments. See [docs/providers.md#api-keys](docs/providers.md#api-keys). ([#3799](https://github.com/badlogic/pi-mono/pull/3799) by [@marcbloech](https://github.com/marcbloech))
- Suppressible Anthropic extra-usage billing warning via `warnings.anthropicExtraUsage` in `/settings`. See [docs/settings.md](docs/settings.md). ([#3808](https://github.com/badlogic/pi-mono/issues/3808))
- Extension-controlled working row visibility via `ctx.ui.setWorkingVisible()`, allowing extensions to hide the built-in loader row and render custom working state. See [docs/extensions.md](docs/extensions.md) and [examples/extensions/border-status-editor.ts](examples/extensions/border-status-editor.ts). ([#3674](https://github.com/badlogic/pi-mono/issues/3674))

### Added

- Added `pi update` support for updating pi itself in addition to installed pi packages ([#3680](https://github.com/badlogic/pi-mono/pull/3680) by [@mitsuhiko](https://github.com/mitsuhiko)).
- Added Azure Cognitive Services endpoint support for Azure OpenAI Responses base URLs ([#3799](https://github.com/badlogic/pi-mono/pull/3799) by [@marcbloech](https://github.com/marcbloech)).
- Added `warnings.anthropicExtraUsage` and a `/settings` warnings submenu to suppress the Anthropic extra usage billing warning ([#3808](https://github.com/badlogic/pi-mono/issues/3808))
- Added `ctx.ui.setWorkingVisible()` so extensions can hide the built-in interactive working loader row without reserving layout space, plus a border-status editor example that moves working state into a custom editor border ([#3674](https://github.com/badlogic/pi-mono/issues/3674))

### Fixed

- Fixed duplicate printable characters from Kitty keyboard protocol CSI-u plus raw character input on layouts such as Italian ([#3780](https://github.com/badlogic/pi-mono/issues/3780)).
- Fixed API-key environment discovery and Bun startup to fall back to `/proc/self/environ` when Bun's sandbox leaves `process.env` empty ([#3801](https://github.com/badlogic/pi-mono/pull/3801) by [@mdsjip](https://github.com/mdsjip)).
- Fixed Bun sandboxed package-manager commands when `process.env` is empty ([#3807](https://github.com/badlogic/pi-mono/pull/3807) by [@mdsjip](https://github.com/mdsjip)).
- Fixed symlinked packages, resources, skills, and sessions being duplicated in selectors and loaders ([#3818](https://github.com/badlogic/pi-mono/pull/3818) by [@aliou](https://github.com/aliou)).
- Fixed Bedrock prompt-caching and adaptive-thinking capability checks for inference profile ARNs ([#3527](https://github.com/badlogic/pi-mono/pull/3527) by [@anirudhmarc](https://github.com/anirudhmarc)).
- Fixed OpenAI Codex Responses default verbosity to `low` when no verbosity is specified.
- Stopped sending empty `tools` arrays to providers that reject them when tools are disabled ([#3650](https://github.com/badlogic/pi-mono/pull/3650) by [@HQidea](https://github.com/HQidea)).
- Fixed Anthropic SSE parsing to ignore unknown proxy events such as OpenAI-style `done` terminators ([#3708](https://github.com/badlogic/pi-mono/issues/3708)).
- Fixed provider registration with override-only `models.json` entries to preserve built-in model lists ([#3651](https://github.com/badlogic/pi-mono/issues/3651)).
- Fixed `/login` to show auth supplied by `models.json` provider definitions.
- Fixed HTML export whitespace around extension-rendered tool output and expandable output hints.
- Fixed bash executor temp output streams leaking file descriptors when output was truncated by line count ([#3786](https://github.com/badlogic/pi-mono/issues/3786))
- Fixed extension `pi.setSessionName()` updates to refresh the interactive terminal title immediately ([#3686](https://github.com/badlogic/pi-mono/issues/3686))
- Fixed `/tree` cancellation via `session_before_tree` leaving the session stuck in compaction state ([#3688](https://github.com/badlogic/pi-mono/issues/3688))
- Fixed Escape interrupt handling when extensions hide the built-in working loader row ([#3674](https://github.com/badlogic/pi-mono/issues/3674))
- Fixed coding-agent test expectations for current default models and missing-auth guidance.
- Fixed long local-LLM SSE streams aborting at 5 minutes with `UND_ERR_BODY_TIMEOUT` by disabling undici `bodyTimeout`/`headersTimeout` on the global dispatcher; provider SDKs continue to enforce their own deadlines via `retry.provider.timeoutMs` ([#3715](https://github.com/badlogic/pi-mono/issues/3715))

## [0.70.2] - 2026-04-24

### Fixed

- Fixed provider retry/timeout forwarding to omit undefined provider request controls, avoiding downstream SDK validation errors such as `timeout must be an integer` when `retry.provider.timeoutMs` is not configured ([#3627](https://github.com/badlogic/pi-mono/issues/3627))

## [0.70.1] - 2026-04-24

### New Features

- DeepSeek provider support with V4 Flash/Pro models and `DEEPSEEK_API_KEY` authentication. See [README.md#providers--models](README.md#providers--models) and [docs/providers.md#api-keys](docs/providers.md#api-keys).
- Provider request timeout/retry controls via `retry.provider.{timeoutMs,maxRetries,maxRetryDelayMs}`, useful for long-running local inference and provider SDK retry behavior. See [docs/settings.md#retry](docs/settings.md#retry). ([#3627](https://github.com/badlogic/pi-mono/issues/3627))

### Added

- Added DeepSeek to built-in provider setup, default model resolution, and provider documentation.

### Fixed

- Fixed `/copy` to avoid unbounded OSC 52 writes and clipboard races that could break terminal rendering or panic the native clipboard addon ([#3639](https://github.com/badlogic/pi-mono/issues/3639))
- Fixed extension flag docs to show `pi.getFlag()` using registered flag names without the CLI `--` prefix ([#3614](https://github.com/badlogic/pi-mono/issues/3614))
- Fixed provider retry/timeout settings wiring by adding `retry.provider.{timeoutMs,maxRetries,maxRetryDelayMs}`, migrating legacy `retry.maxDelayMs`, and forwarding provider controls into `streamSimple` request options ([#3627](https://github.com/badlogic/pi-mono/issues/3627))
- Fixed Windows git package installs to bypass `cmd.exe` for native git commands, so install paths containing spaces no longer break `pi install git:...` with `fatal: Too many arguments` ([#3642](https://github.com/badlogic/pi-mono/issues/3642))
- Fixed DeepSeek V4 session replay 400 errors by sending DeepSeek-compatible thinking controls and replayed assistant `reasoning_content` fields ([#3636](https://github.com/badlogic/pi-mono/issues/3636))
- Fixed GPT-5.5 generated context window metadata to use the observed 272k limit.
- Fixed CSI-u Ctrl+letter decoding inside bracketed paste, so pasted modified-key escape sequences no longer become literal editor text ([#3623](https://github.com/badlogic/pi-mono/pull/3623) by [@Exrun94](https://github.com/Exrun94))

## [0.70.0] - 2026-04-23

### New Features

- Searchable auth provider login flow: the `/login` provider selector now supports fuzzy search/filtering, making it faster to find providers when many are configured. See [docs/providers.md](docs/providers.md). ([#3572](https://github.com/badlogic/pi-mono/pull/3572) by [@mitsuhiko](https://github.com/mitsuhiko))
- GPT-5.5 Codex support: `openai-codex/gpt-5.5` is available as a model option, including `xhigh` reasoning support and corrected priority-tier pricing.
- Terminal progress indicators are now opt-in: OSC 9;4 progress reporting during streaming/compaction is off by default and can be toggled via `terminal.showTerminalProgress` in `/settings` ([#3588](https://github.com/badlogic/pi-mono/issues/3588))
- `--no-builtin-tools` / `createAgentSession({ noTools: "builtin" })` now correctly disables only built-in tools while keeping extension tools active. See [docs/extensions.md](docs/extensions.md) and [README.md](README.md) ([#3592](https://github.com/badlogic/pi-mono/issues/3592))

### Breaking Changes

- Disabled OSC 9;4 terminal progress indicators by default. Set `terminal.showTerminalProgress` to `true` in `/settings` to re-enable ([#3588](https://github.com/badlogic/pi-mono/issues/3588))

### Added

- Added searchable auth provider login flow with fuzzy filtering in the provider selector ([#3572](https://github.com/badlogic/pi-mono/pull/3572) by [@mitsuhiko](https://github.com/mitsuhiko))
- Added GPT-5.5 Codex model
- Added auth source labels in `/login` so provider entries can show when auth comes from `--api-key`, an environment variable, or custom provider fallback without exposing secrets.

### Changed

- Updated default model selection across providers to current recommended models.
- Improved stale extension context errors after session replacement or reload to tell extension authors to avoid captured `pi`/command `ctx` and use `withSession` for post-replacement work.

### Fixed

- Fixed `/model` selector cancellation to request render instead of incorrectly triggering login selector.
- Changed login, OAuth, and extension selectors for more consistent styling.
- Added Amazon Bedrock setup guidance to `/login` and updated `/model` copy to refer to configured providers instead of only API keys.
- Improved no-model and missing-auth warnings to point users to `/login` for OAuth or API key setup.
- Fixed `/quit` shutdown ordering to stop the TUI before extension UI teardown can repaint, preserving the final rendered frame while still emitting `session_shutdown` before process exit.
- Fixed `SettingsManager.inMemory()` initial settings being lost after reloads triggered by SDK resource loading ([#3616](https://github.com/badlogic/pi-mono/issues/3616))
- Fixed `models.json` provider compatibility to accept `compat.supportsLongCacheRetention`, allowing proxies to opt out of long-retention cache fields when needed while long retention is enabled by default when requested ([#3543](https://github.com/badlogic/pi-mono/issues/3543))
- Fixed `--thinking xhigh` for `openai-codex` `gpt-5.5` so it is no longer downgraded to `high`.
- Fixed git package installs with custom `npmCommand` values such as `pnpm` by avoiding npm-specific production flags in that compatibility path ([#3604](https://github.com/badlogic/pi-mono/issues/3604))
- Fixed first user messages rendering without spacing after existing notices such as compaction summaries or status messages ([#3613](https://github.com/badlogic/pi-mono/issues/3613))
- Fixed the handoff extension example to use the replacement-session context after creating a new session, avoiding stale `ctx` errors when it installs the generated prompt ([#3606](https://github.com/badlogic/pi-mono/issues/3606))
- Fixed session replacement and `/quit` teardown ordering to run host-owned extension UI cleanup synchronously after `session_shutdown` handlers complete but before invalidating the old extension context, preventing stale extension UI from rendering against a disposed session ([#3597](https://github.com/badlogic/pi-mono/pull/3597) by [@vegarsti](https://github.com/vegarsti))
- Fixed crash on `/quit` when an extension registers a custom footer whose `render()` accesses `ctx`, by tearing down extension-provided UI before invalidating the extension runner during shutdown ([#3595](https://github.com/badlogic/pi-mono/issues/3595))
- Fixed auto-retry to treat Bedrock/Smithy HTTP/2 transport failures like `http2 request did not get a response` as transient errors, so the agent retries automatically instead of waiting for a manual nudge ([#3594](https://github.com/badlogic/pi-mono/issues/3594))
- Fixed the CLI/SDK tool-selection split so `--no-builtin-tools` and `createAgentSession({ noTools: "builtin" })` disable only built-in default tools while keeping extension/custom tools enabled, instead of falling through to the same "disable everything" path as `--no-tools` ([#3592](https://github.com/badlogic/pi-mono/issues/3592))
- Fixed remaining hardcoded `pi` / `.pi` branding to route through `APP_NAME` and `CONFIG_DIR_NAME` extension points, so SDK rebrands get consistent naming in `/quit` description, `process.title`, and the project-local extensions directory ([#3583](https://github.com/badlogic/pi-mono/pull/3583) by [@jlaneve](https://github.com/jlaneve))
- Fixed `pi-coding-agent` shipping `uuid@11`, which triggered `npm audit` moderate vulnerability reports for downstream installs; the package now depends on `uuid@14` ([#3577](https://github.com/badlogic/pi-mono/issues/3577))
- Fixed `openai-completions` streamed tool-call assembly to coalesce deltas by stable tool index when OpenAI-compatible gateways mutate tool call IDs mid-stream, preventing malformed Kimi K2.6/OpenCode tool streams from splitting one call into multiple bogus tool calls ([#3576](https://github.com/badlogic/pi-mono/issues/3576))
- Fixed `ctx.ui.setWorkingMessage()` to persist across loader recreation, matching the behavior of `ctx.ui.setWorkingIndicator()` ([#3566](https://github.com/badlogic/pi-mono/issues/3566))
- Fixed coding-agent `fs.watch` error handling for theme and git-footer watchers to retry after transient watcher failures such as `EMFILE`, avoiding startup crashes in large repos ([#3564](https://github.com/badlogic/pi-mono/issues/3564))
- Fixed built-in `kimi-coding` model generation to attach the expected `User-Agent` header so direct Kimi Coding requests use the provider's expected client identity ([#3586](https://github.com/badlogic/pi-mono/issues/3586))
- Fixed extension shortcut conflict diagnostics to display at startup instead of only on reload, so extension authors discover reserved keybinding conflicts immediately rather than discovering them later through user feedback ([#3617](https://github.com/badlogic/pi-mono/issues/3617))
- Fixed `models.json` Anthropic-compatible provider configuration to accept `compat.supportsEagerToolInputStreaming`, allowing proxies that reject per-tool `eager_input_streaming` to use the legacy fine-grained tool streaming beta header instead ([#3575](https://github.com/badlogic/pi-mono/issues/3575))
- Fixed startup banner extension labels to strip trailing `index.js`/`index.ts` suffixes ([#3596](https://github.com/badlogic/pi-mono/pull/3596) by [@aliou](https://github.com/aliou))
- Fixed OSC 9;4 terminal progress updates to stay alive in terminals such as Ghostty during long-running agent work ([#3610](https://github.com/badlogic/pi-mono/issues/3610))
- Fixed OpenAI-compatible completion usage parsing to avoid double-counting reasoning tokens already included in `completion_tokens` ([#3581](https://github.com/badlogic/pi-mono/issues/3581))
- Fixed `openai-responses` compatibility for strict OpenAI-compatible proxies by allowing `models.json` to disable the underscore-containing `session_id` header with `compat.sendSessionIdHeader: false` ([#3579](https://github.com/badlogic/pi-mono/issues/3579))
- Fixed GPT-5.5 Codex capability handling to clamp unsupported minimal reasoning to `low` and apply the model's 2.5x priority service-tier pricing multiplier ([#3618](https://github.com/badlogic/pi-mono/pull/3618) by [@markusylisiurunen](https://github.com/markusylisiurunen))

## [0.69.0] - 2026-04-22

### New Features

- TypeBox 1.x migration for extensions and SDK integrations, including TypeBox-native tool argument validation that now works in eval-restricted runtimes such as Cloudflare Workers. See [docs/extensions.md](docs/extensions.md) and [docs/sdk.md](docs/sdk.md).
- Stacked extension autocomplete providers via `ctx.ui.addAutocompleteProvider(...)`, allowing extensions to layer custom completion logic on top of built-in slash and path completion. See [docs/extensions.md#autocomplete-providers](docs/extensions.md#autocomplete-providers) and [examples/extensions/github-issue-autocomplete.ts](examples/extensions/github-issue-autocomplete.ts).
- Terminating tool results via `terminate: true`, allowing custom tools to end on a final tool call without paying for an automatic follow-up LLM turn. See [docs/extensions.md](docs/extensions.md) and [examples/extensions/structured-output.ts](examples/extensions/structured-output.ts).
- OSC 9;4 terminal progress indicators during agent streaming and compaction for supporting terminals.

### Breaking Changes

- Migrated first-party coding-agent code, SDK/examples/docs, and package metadata from `@sinclair/typebox` 0.34.x to `typebox` 1.x. New extensions, SDK integrations, and pi packages should depend on and import from `typebox`. Legacy extension loading still aliases the root `@sinclair/typebox` package, but `@sinclair/typebox/compiler` is no longer shimmed. This migration also picks up the new `@mariozechner/pi-ai` TypeBox-native validator path, so tool argument validation now works in eval-restricted runtimes such as Cloudflare Workers instead of being skipped ([#3112](https://github.com/badlogic/pi-mono/issues/3112))
- Session-replacement commands now invalidate captured pre-replacement session-bound extension objects after `ctx.newSession()`, `ctx.fork()`, and `ctx.switchSession()`. Old `pi` and command `ctx` references now throw instead of silently targeting the replaced session. Migration: if code needs to keep working in the replacement session after one of those calls, pass `withSession` to that same method and do the post-switch work there. In practice, move post-switch `pi.sendUserMessage()`, `pi.sendMessage()`, and command-ctx/session-manager access into `withSession`, and use only the `ReplacedSessionContext` passed to that callback for session-bound operations. Footguns: `withSession` runs after the old extension instance has already received `session_shutdown`, old cleanup may already have invalidated captured state, captured old `pi` / old command `ctx` are stale, and previously extracted raw objects such as `const sm = ctx.sessionManager` remain the caller's responsibility and must not be reused after the switch.

### Added

- Added support for terminating tool results via `terminate: true`, allowing custom tools to end the current tool batch without an automatic follow-up LLM call, plus a `structured-output.ts` extension example and extension docs showing the pattern ([#3525](https://github.com/badlogic/pi-mono/issues/3525))
- Added OSC 9;4 terminal progress indicators during agent streaming and compaction, so terminals like iTerm2, WezTerm, Windows Terminal, and Kitty show activity in their tab bar
- Added `ctx.ui.addAutocompleteProvider(...)` for stacking extension autocomplete providers on top of the built-in slash/path provider, plus a `github-issue-autocomplete.ts` example and extension docs ([#2983](https://github.com/badlogic/pi-mono/issues/2983))

### Fixed

- Fixed exported session HTML to sanitize markdown link URLs before rendering them into anchor tags, blocking `javascript:`-style payloads while preserving safe links in shared/exported sessions ([#3532](https://github.com/badlogic/pi-mono/issues/3532))
- Fixed `ctx.getSystemPrompt()` inside `before_agent_start` to reflect chained system-prompt changes made by earlier `before_agent_start` handlers, and clarified the extension docs around provider-payload rewrites and what `ctx.getSystemPrompt()` does and does not report ([#3539](https://github.com/badlogic/pi-mono/issues/3539))
- Fixed built-in `google-gemini-cli` model lists and selector entries to include `gemini-3.1-flash-lite-preview`, so Cloud Code Assist users no longer need manual `--model` fallback selection to use it ([#3545](https://github.com/badlogic/pi-mono/issues/3545))
- Fixed extension session-replacement flows so `ctx.newSession()`, `ctx.fork()`, `ctx.switchSession()`, and imported-session replacements fully rebind before post-switch work runs, added `withSession` replacement callbacks with fresh `ReplacedSessionContext` helpers, and make stale pre-replacement `pi` / `ctx` session-bound accesses throw instead of silently targeting the wrong session ([#2860](https://github.com/badlogic/pi-mono/issues/2860))
- Fixed `models.json` built-in provider overrides to accept `headers` without requiring `baseUrl`, so request-header-only overrides now load and apply correctly ([#3538](https://github.com/badlogic/pi-mono/issues/3538))

## [0.68.1] - 2026-04-22

### New Features

- Fireworks provider support with built-in models and `FIREWORKS_API_KEY` auth. See [README.md#providers--models](README.md#providers--models) and [docs/providers.md](docs/providers.md).
- Configurable inline tool image width via `terminal.imageWidthCells` in `/settings`. See [docs/settings.md#terminal--images](docs/settings.md#terminal--images).

### Added

- Added built-in Fireworks provider support, including `FIREWORKS_API_KEY` setup/docs and the default Fireworks model `accounts/fireworks/models/kimi-k2p6` ([#3519](https://github.com/badlogic/pi-mono/issues/3519))

### Fixed

- Fixed interactive inline tool images to honor configurable `terminal.imageWidthCells` via `/settings`, so tool-output images are no longer hard-capped to 60 terminal cells ([#3508](https://github.com/badlogic/pi-mono/issues/3508))
- Fixed `sessionDir` in `settings.json` to expand `~`, so portable session-directory settings no longer require a shell wrapper ([#3514](https://github.com/badlogic/pi-mono/issues/3514))
- Fixed parallel tool-call rows to leave the pending state as soon as each tool is finalized, while still appending persisted tool results in assistant source order ([#3503](https://github.com/badlogic/pi-mono/issues/3503))
- Fixed exported session markdown to render Markdown while showing HTML-like message content such as `<file name="...">...</file>` verbatim, so shared sessions match the TUI instead of letting the browser interpret message text ([#3484](https://github.com/badlogic/pi-mono/issues/3484))
- Fixed exported session HTML to render `grep` and `find` output through their existing TUI renderers and `ls` output through a native template renderer, avoiding missing formatting and spacing artifacts in shared sessions ([#3491](https://github.com/badlogic/pi-mono/pull/3491) by [@aliou](https://github.com/aliou))
- Fixed `@` autocomplete fuzzy search to follow symlinked directories and include symlinked paths in results ([#3507](https://github.com/badlogic/pi-mono/issues/3507))
- Fixed proxied agent streams to preserve the proxy-safe serializable subset of stream options, including session, transport, retry-delay, metadata, header, cache-retention, and thinking-budget settings ([#3512](https://github.com/badlogic/pi-mono/issues/3512))
- Hardened Anthropic streaming against malformed tool-call JSON by owning SSE parsing with defensive JSON repair, replacing the deprecated `fine-grained-tool-streaming` beta header with per-tool `eager_input_streaming`, and updating stale test model references ([#3175](https://github.com/badlogic/pi-mono/issues/3175))
- Fixed Bedrock runtime endpoint resolution to stop pinning built-in regional endpoints over `AWS_REGION` / `AWS_PROFILE`, restoring `us.*` and `eu.*` inference profile support after v0.68.0 while preserving custom VPC/proxy endpoint overrides ([#3481](https://github.com/badlogic/pi-mono/issues/3481), [#3485](https://github.com/badlogic/pi-mono/issues/3485), [#3486](https://github.com/badlogic/pi-mono/issues/3486), [#3487](https://github.com/badlogic/pi-mono/issues/3487), [#3488](https://github.com/badlogic/pi-mono/issues/3488))

## [0.68.0] - 2026-04-20

### New Features

- Configurable streaming working indicator for extensions via `ctx.ui.setWorkingIndicator()`, including animated, static, and hidden indicators. See [docs/tui.md#working-indicator](docs/tui.md#working-indicator), [docs/extensions.md](docs/extensions.md), and [examples/extensions/working-indicator.ts](examples/extensions/working-indicator.ts).
- `before_agent_start` now exposes `systemPromptOptions` (`BuildSystemPromptOptions`) so extensions can inspect the structured system-prompt inputs without re-discovering resources. See [docs/extensions.md#before_agent_start](docs/extensions.md#before_agent_start) and [examples/extensions/prompt-customizer.ts](examples/extensions/prompt-customizer.ts).
- Configurable keybindings for scoped model selector actions and session-tree filter actions. See [docs/keybindings.md](docs/keybindings.md).
- `/clone` duplicates the current active branch into a new session, while extensions can choose whether to fork `before` or `at` an entry via `ctx.fork(..., { position })`. See [README.md](README.md), [docs/extensions.md](docs/extensions.md), and [docs/session.md](docs/session.md).

### Breaking Changes

- Changed SDK and CLI tool selection from cwd-bound built-in tool instances to tool-name allowlists. `createAgentSession({ tools })` now expects `string[]` names such as `"read"` and `"bash"` instead of `Tool[]`, `--tools` now allowlists built-in, extension, and custom tools by name, and `--no-tools` now disables all tools by default rather than only built-ins. Migrate SDK code from `tools: [readTool, bashTool]` to `tools: ["read", "bash"]` ([#2835](https://github.com/badlogic/pi-mono/issues/2835), [#3452](https://github.com/badlogic/pi-mono/issues/3452))
- Removed prebuilt cwd-bound tool and tool-definition exports from `@mariozechner/pi-coding-agent`, including `readTool`, `bashTool`, `editTool`, `writeTool`, `grepTool`, `findTool`, `lsTool`, `readOnlyTools`, `codingTools`, and the corresponding `*ToolDefinition` values. Use the explicit factory exports instead, for example `createReadTool(cwd)`, `createBashTool(cwd)`, `createCodingTools(cwd)`, and `createReadToolDefinition(cwd)` ([#3452](https://github.com/badlogic/pi-mono/issues/3452))
- Removed ambient `process.cwd()` / default agent-dir fallback behavior from public resource helpers. `DefaultResourceLoader`, `loadProjectContextFiles()`, and `loadSkills()` now require explicit cwd/agent-dir style inputs, and exported system-prompt option types now require an explicit `cwd`. Pass the session or project cwd explicitly instead of relying on process-global defaults ([#3452](https://github.com/badlogic/pi-mono/issues/3452))

### Added

- Added extension support for customizing the interactive streaming working indicator via `ctx.ui.setWorkingIndicator()`, including custom animated frames, static indicators, hidden indicators, a new `working-indicator.ts` example extension, and updated extension/TUI/RPC docs ([#3413](https://github.com/badlogic/pi-mono/issues/3413))
- Added `systemPromptOptions` (`BuildSystemPromptOptions`) to `before_agent_start` extension events, so extensions can inspect the structured inputs used to build the current system prompt ([#3473](https://github.com/badlogic/pi-mono/pull/3473) by [@dljsjr](https://github.com/dljsjr))
- Added `/clone` to duplicate the current active branch into a new session, while keeping `/fork` focused on forking from a previous user message ([#2962](https://github.com/badlogic/pi-mono/issues/2962))
- Added `ctx.fork()` support for `position: "before" | "at"` so extensions and integrations can branch before a user message or duplicate the current point in the conversation; the interactive clone/fork UX builds on that runtime support ([#3431](https://github.com/badlogic/pi-mono/pull/3431) by [@mitsuhiko](https://github.com/mitsuhiko))
- Added configurable keybinding ids for scoped model selector actions and tree filter actions, so those interactive shortcuts can be remapped in `keybindings.json` ([#3343](https://github.com/badlogic/pi-mono/pull/3343) by [@mpazik](https://github.com/mpazik))
- Added `PI_OAUTH_CALLBACK_HOST` support for built-in OAuth login flows, allowing local callback servers used by `pi auth` to bind to a custom interface instead of hardcoded `127.0.0.1` ([#3409](https://github.com/badlogic/pi-mono/pull/3409) by [@Michaelliv](https://github.com/Michaelliv))
- Added `reason` and `targetSessionFile` metadata to `session_shutdown` extension events, so extensions can distinguish quit, reload, new-session, resume, and fork teardown paths ([#2863](https://github.com/badlogic/pi-mono/issues/2863))

### Changed

- Changed `pi update` to batch npm package updates per scope and run git package updates with bounded parallelism, reducing multi-package update time while preserving skip behavior for pinned and already-current packages ([#2980](https://github.com/badlogic/pi-mono/issues/2980))
- Changed Bedrock session requests to omit `maxTokens` when model token limits are unknown and to omit `temperature` when unset, letting Bedrock use provider defaults and avoid unnecessary TPM quota reservation ([#3400](https://github.com/badlogic/pi-mono/pull/3400) by [@wirjo](https://github.com/wirjo))

### Fixed

- Fixed `AgentSession` system-prompt option initialization to avoid constructing an invalid empty `BuildSystemPromptOptions`, so `npm run check` passes after `cwd` became mandatory.
- Fixed shell-path resolution to stop consulting ambient `process.cwd()` state during bash execution, so session/project-specific `shellPath` settings now follow the active coding-agent session cwd instead of the launcher cwd ([#3452](https://github.com/badlogic/pi-mono/issues/3452))
- Fixed `ctx.ui.setWorkingIndicator()` custom frames to render verbatim instead of forcing the theme accent color, so extensions now own working-indicator coloring when they customize it ([#3467](https://github.com/badlogic/pi-mono/issues/3467))
- Fixed `pi update` reinstalling npm packages that are already at the latest published version by checking the installed package version before running `npm install <pkg>@latest` ([#3000](https://github.com/badlogic/pi-mono/issues/3000))
- Fixed `@` autocomplete plain queries to stop matching against the full cwd/base path, so path fragments in worktree names no longer crowd out intended results such as `@plan` ([#2778](https://github.com/badlogic/pi-mono/issues/2778))
- Fixed built-in tool wrapping to use the same extension-runner context path as extension tools, so built-in tools receive execution context and `read` can warn when the current model does not support images ([#3429](https://github.com/badlogic/pi-mono/issues/3429))
- Fixed `openai-completions` assistant replay to preserve `compat.requiresThinkingAsText` text-part serialization, avoiding same-model follow-up crashes when previous assistant messages mix thinking and text ([#3387](https://github.com/badlogic/pi-mono/issues/3387))
- Fixed direct OpenAI Chat Completions sessions to map `sessionId` and `cacheRetention` to prompt caching fields, sending `prompt_cache_key` when caching is enabled and `prompt_cache_retention: "24h"` for direct `api.openai.com` requests with long retention ([#3426](https://github.com/badlogic/pi-mono/issues/3426))
- Fixed OpenAI-compatible Chat Completions sessions to optionally send aligned `session_id`, `x-client-request-id`, and `x-session-affinity` headers from `sessionId` via `compat.sendSessionAffinityHeaders`, improving cache-affinity routing for backends such as Fireworks ([#3430](https://github.com/badlogic/pi-mono/issues/3430))
- Fixed threaded `/resume` session relationships and current-session detection to canonicalize symlinked session paths during selector comparisons, so shared session directories no longer break parent-child matching or active-session delete protection ([#3364](https://github.com/badlogic/pi-mono/issues/3364))
- Fixed `/session`, Sessions docs, and CLI help to consistently document that session reuse supports both file paths and session IDs, and that `/session` shows the current session ID ([#3390](https://github.com/badlogic/pi-mono/issues/3390))
- Fixed Windows pnpm global install detection to recognize `\\.pnpm\\` store paths, so update notices now suggest `pnpm install -g @mariozechner/pi-coding-agent` instead of falling back to npm ([#3378](https://github.com/badlogic/pi-mono/issues/3378))
- Fixed missing `@sinclair/typebox` runtime dependency in `@mariozechner/pi-coding-agent`, so strict pnpm installs no longer fail with `ERR_MODULE_NOT_FOUND` when starting `pi` ([#3434](https://github.com/badlogic/pi-mono/issues/3434))
- Fixed xterm uppercase typing in the interactive editor by decoding printable `modifyOtherKeys` input and normalizing shifted letter matching, so `Shift+letter` no longer disappears in `pi` ([#3436](https://github.com/badlogic/pi-mono/issues/3436))
- Fixed `/compact` to reuse the session thinking level for compaction summaries instead of forcing `high`, avoiding invalid reasoning-effort errors on `github-copilot/claude-opus-4.7` sessions configured for `medium` thinking ([#3438](https://github.com/badlogic/pi-mono/issues/3438))
- Fixed shared/exported plain-text tool output to preserve indentation instead of collapsing leading whitespace in the web share page ([#3440](https://github.com/badlogic/pi-mono/issues/3440))
- Fixed exported share pages to use browser-safe `T` and `O` shortcuts with clickable header toggles for thinking and tool visibility instead of browser-reserved `Ctrl+T` / `Ctrl+O` bindings ([#3374](https://github.com/badlogic/pi-mono/pull/3374) by [@vekexasia](https://github.com/vekexasia))
- Fixed skill resolution to dedupe symlinked aliases by canonical path, so `pi config` no longer shows duplicate skill entries when `~/.pi/agent/skills` points to `~/.agents/skills` ([#3417](https://github.com/badlogic/pi-mono/pull/3417) by [@rwachtler](https://github.com/rwachtler))
- Fixed OpenRouter request attribution to include Pi app headers (`HTTP-Referer: https://pi.dev`, `X-OpenRouter-Title: pi`, `X-OpenRouter-Categories: cli-agent`) when sessions are created through the coding-agent SDK and install telemetry is enabled ([#3414](https://github.com/badlogic/pi-mono/issues/3414))
- Fixed custom-model `compat` schema/docs to support `cacheControlFormat: "anthropic"` for OpenAI-compatible providers that expose Anthropic-style prompt caching via `cache_control` markers ([#3392](https://github.com/badlogic/pi-mono/issues/3392))
- Fixed Cloud Code Assist tool schemas to strip JSON Schema meta-declaration keys before provider translation, avoiding validation failures for tool-enabled sessions that use `$schema`, `$defs`, and related metadata ([#3412](https://github.com/badlogic/pi-mono/pull/3412) by [@vladlearns](https://github.com/vladlearns))
- Fixed direct Bedrock sessions to honor `model.baseUrl` as the runtime client endpoint, restoring support for custom Bedrock VPC or proxy routes ([#3402](https://github.com/badlogic/pi-mono/pull/3402) by [@wirjo](https://github.com/wirjo))
- Fixed the `edit` tool to coerce stringified `edits` JSON before validation, so models that send the array payload as a JSON string no longer fall back to ad-hoc shell edits ([#3370](https://github.com/badlogic/pi-mono/pull/3370) by [@dannote](https://github.com/dannote))
- Fixed package manifest positive glob entries to expand before loading packaged resources, restoring manifest patterns such as `skills/**/*.md` ([#3350](https://github.com/badlogic/pi-mono/pull/3350) by [@neonspectra](https://github.com/neonspectra))

## [0.67.68] - 2026-04-17

## [0.67.67] - 2026-04-17

### New Features

- Bedrock sessions can now authenticate with `AWS_BEARER_TOKEN_BEDROCK`, enabling Converse API access without local SigV4 credentials. See [docs/providers.md#amazon-bedrock](docs/providers.md#amazon-bedrock).

### Added

- Added Bedrock bearer-token authentication support via `AWS_BEARER_TOKEN_BEDROCK`, enabling coding-agent sessions to use Bedrock Converse without local SigV4 credentials ([#3125](https://github.com/badlogic/pi-mono/pull/3125) by [@wirjo](https://github.com/wirjo))

### Fixed

- Fixed `/scoped-models` Alt+Up/Down to stay a no-op in the implicit `all enabled` state instead of materializing a full explicit enabled-model list and marking the selector dirty ([#3331](https://github.com/badlogic/pi-mono/issues/3331))
- Fixed Mistral Small 4 default thinking requests to use the model's supported reasoning control, avoiding `400` errors when starting sessions on `mistral-small-2603` and `mistral-small-latest` ([#3338](https://github.com/badlogic/pi-mono/issues/3338))
- Fixed Qwen chat-template thinking replay to preserve prior thinking across turns, so affected OpenAI-compatible models keep multi-turn tool-call arguments instead of degrading to empty `{}` payloads ([#3325](https://github.com/badlogic/pi-mono/issues/3325))
- Fixed exported HTML transcripts so text selection no longer triggers click-based expand/collapse toggles ([#3332](https://github.com/badlogic/pi-mono/pull/3332) by [@xu0o0](https://github.com/xu0o0))
- Fixed flaky git package update notifications by waiting for captured git command stdio to fully drain before comparing local and remote commit SHAs ([#3027](https://github.com/badlogic/pi-mono/issues/3027))
- Fixed system prompt dates to use a stable `YYYY-MM-DD` format instead of locale-dependent output, keeping prompts deterministic across runtimes and locales ([#2814](https://github.com/badlogic/pi-mono/issues/2814))
- Fixed auto-retry transient error detection to treat `Network connection lost.` as retryable, so dropped provider connections retry instead of terminating the agent ([#3317](https://github.com/badlogic/pi-mono/issues/3317))
- Fixed compact interactive extension startup summaries to disambiguate package extensions and repeated local `index.ts` entries by using package-aware labels and the minimal parent path needed to make local entries unique ([#3308](https://github.com/badlogic/pi-mono/issues/3308))
- Fixed git package dependency installation to use production installs (`npm install --omit=dev`) during both install and update flows, so extension runtime dependencies must come from `dependencies` and not `devDependencies` ([#3009](https://github.com/badlogic/pi-mono/issues/3009))
- Fixed `tool_result` / `afterToolCall` extension handling for error results by forwarding `details` and `isError` overrides through `AgentSession` instead of dropping them when `isError` was already true ([#3051](https://github.com/badlogic/pi-mono/issues/3051))
- Fixed missing root exports for `RpcClient` and RPC protocol types from `@mariozechner/pi-coding-agent`, so ESM consumers can import them from the main package entrypoint ([#3275](https://github.com/badlogic/pi-mono/issues/3275))
- Fixed OpenAI Codex service-tier cost accounting to trust the explicitly requested tier when the API echoes the default tier in responses, keeping session cost displays aligned with the selected tier ([#3307](https://github.com/badlogic/pi-mono/pull/3307) by [@markusylisiurunen](https://github.com/markusylisiurunen))
- Fixed parallel tool-call finalization to convert `afterToolCall` hook throws into error tool results instead of aborting the remaining tool batch ([#3084](https://github.com/badlogic/pi-mono/issues/3084))
- Fixed Bun binary asset path resolution to honor `PI_PACKAGE_DIR` for built-in themes, HTML export templates, and interactive bundled assets ([#3074](https://github.com/badlogic/pi-mono/issues/3074))
- Fixed user-message turn spacing in interactive mode by restoring an inter-message spacer before user turns (except the first user message), preventing assistant and user blocks from rendering flush together.
- Fixed interactive `/import` handling to support quoted JSONL paths with spaces, route missing JSONL files through the non-fatal `SessionImportFileNotFoundError` path, and document the `importFromJsonl()` exceptions (`SessionImportFileNotFoundError`, `MissingSessionCwdError`).

## [0.67.6] - 2026-04-16

### New Features

- Prompt templates support an `argument-hint` frontmatter field that renders before the description in the `/` autocomplete dropdown, using `<angle>` for required and `[square]` for optional arguments. See [docs/prompt-templates.md#argument-hints](docs/prompt-templates.md#argument-hints).
- New `after_provider_response` extension hook lets extensions inspect provider HTTP status codes and headers immediately after each response is received and before stream consumption begins. See [docs/extensions.md](docs/extensions.md).
- Compact interactive startup header with a comma-separated view of loaded AGENTS.md files, prompt templates, skills, and extensions. Press `Ctrl+O` to toggle the expanded listing.
- Markdown links in assistant output now render as OSC 8 hyperlinks on terminals that advertise support; unknown terminals and tmux/screen default to plain text so URLs are never silently dropped.

### Added

- Added `argument-hint` frontmatter field for prompt templates, displayed before the description in the autocomplete dropdown ([#2780](https://github.com/badlogic/pi-mono/pull/2780) by [@andresvi94](https://github.com/andresvi94))
- Added `after_provider_response` extension hook so extensions can inspect provider HTTP status codes and headers after each provider response is received and before stream consumption begins ([#3128](https://github.com/badlogic/pi-mono/issues/3128))
- Added OSC 8 hyperlink rendering for markdown links when the terminal advertises support ([#3248](https://github.com/badlogic/pi-mono/pull/3248) by [@ofa1](https://github.com/ofa1))

### Changed

- Changed interactive startup header to a compact, comma-separated view of loaded AGENTS.md files, prompt templates, skills, and extensions, with `Ctrl+O` to toggle the expanded listing ([#3267](https://github.com/badlogic/pi-mono/pull/3267))
- Tightened hyperlink capability detection to default `hyperlinks: false` for unknown terminals and force it off under tmux/screen (including nested sessions), preventing markdown link URLs from disappearing on terminals that silently swallow OSC 8 sequences ([#3248](https://github.com/badlogic/pi-mono/pull/3248))

### Fixed

- Fixed interactive user message rendering to keep bottom padding visible in terminals affected by OSC 133 prompt markers without adding an extra blank line before the following assistant message ([#3090](https://github.com/badlogic/pi-mono/issues/3090))
- Fixed `--verbose` startup output to begin with expanded startup help and loaded resource listings after the compact startup header change ([#3147](https://github.com/badlogic/pi-mono/issues/3147))
- Fixed `find` tool returning no results for path-based glob patterns such as `src/**/*.spec.ts` or `some/parent/child/**` by switching fd into full-path mode and normalizing the pattern when it contains a `/` ([#3302](https://github.com/badlogic/pi-mono/issues/3302))
- Fixed `find` tool applying nested `.gitignore` rules across sibling directories (e.g. rules from `a/.gitignore` hiding matching files under `b/`) by dropping the manual `--ignore-file` collection and delegating to fd's hierarchical `.gitignore` handling via `--no-require-git` ([#3303](https://github.com/badlogic/pi-mono/issues/3303))
- Fixed OpenAI Responses prompt caching for non-`api.openai.com` base URLs (OpenAI-compatible proxies such as litellm, theclawbay) by sending the `session_id` and `x-client-request-id` cache-affinity headers unconditionally when a `sessionId` is provided, matching the official Codex CLI behavior ([#3264](https://github.com/badlogic/pi-mono/pull/3264) by [@vegarsti](https://github.com/vegarsti))
- Fixed the `preset` example extension to snapshot the active model, thinking level, and tool set on the first preset application and restore that state when cycling back to `(none)`, instead of falling back to a hardcoded default tool list ([#3272](https://github.com/badlogic/pi-mono/pull/3272) by [@stembi](https://github.com/stembi))

## [0.67.5] - 2026-04-16

### Fixed

- Fixed Opus 4.7 adaptive thinking configuration across Anthropic and Bedrock providers by recognizing Opus 4.7 adaptive-thinking support and mapping `xhigh` reasoning to provider-supported effort values ([#3286](https://github.com/badlogic/pi-mono/pull/3286) by [@markusylisiurunen](https://github.com/markusylisiurunen))
- Fixed Zellij `Shift+Enter` regressions by reverting the Zellij-specific Kitty keyboard query bypass and restoring the previous keyboard negotiation behavior ([#3259](https://github.com/badlogic/pi-mono/issues/3259))

## [0.67.4] - 2026-04-16

### New Features

- `--no-context-files` (`-nc`) disables automatic `AGENTS.md` / `CLAUDE.md` discovery when you need a clean run without project context injection. See [README.md#context-files](README.md#context-files).
- `loadProjectContextFiles()` is now exported as a standalone utility for extensions and SDK-style integrations that need to inspect the same context-file resolution order used by the CLI. See [README.md#context-files](README.md#context-files).
- New `after_provider_response` extension hook lets extensions inspect provider HTTP status codes and headers immediately after response creation and before stream consumption. See [docs/extensions.md](docs/extensions.md).

### Added

- Added `--no-context-files` (`-nc`) to disable `AGENTS.md` and `CLAUDE.md` context file discovery and loading ([#3253](https://github.com/badlogic/pi-mono/issues/3253))
- Exported `loadProjectContextFiles()` as a standalone utility so extensions can discover project context files without instantiating a full `DefaultResourceLoader` ([#3142](https://github.com/badlogic/pi-mono/issues/3142))
- Added `after_provider_response` extension hook so extensions can inspect provider HTTP status codes and headers after each provider response is received and before stream consumption begins ([#3128](https://github.com/badlogic/pi-mono/issues/3128))

### Changed

- Added `claude-opus-4-7` model for Anthropic.
- Changed Anthropic prompt caching to add a `cache_control` breakpoint on the last tool definition, so tool schemas can be cached independently from transcript updates while preserving existing cache retention behavior ([#3260](https://github.com/badlogic/pi-mono/issues/3260))

### Fixed

- Fixed markdown strikethrough parsing in interactive rendering and HTML export to require strict double-tilde delimiters (`~~text~~`) with non-whitespace boundaries.
- Fixed shutdown handling to kill tracked detached `bash` tool child processes on exit signals, preventing orphaned background processes.
- Fixed flaky `edit-tool-no-full-redraw` TUI tests by waiting for asynchronous preview and preflight error rendering instead of relying on fixed render ticks.
- Fixed `kimi-coding` default model selection to use `kimi-for-coding` instead of `kimi-k2-thinking` ([#3242](https://github.com/badlogic/pi-mono/issues/3242))
- Fixed `ctrl+z` on native Windows to avoid crashing interactive mode, disable the default suspend binding there, and show a status message when suspend is invoked manually ([#3191](https://github.com/badlogic/pi-mono/issues/3191))
- Fixed `find` tool cancellation and responsiveness on broad searches by making `.gitignore` discovery and `fd` execution fully abort-aware and non-blocking ([#3148](https://github.com/badlogic/pi-mono/issues/3148))
- Fixed `grep` broad-search stalls when `context=0` by formatting match lines from ripgrep JSON output instead of doing synchronous per-match file reads ([#3205](https://github.com/badlogic/pi-mono/issues/3205))

## [0.67.3] - 2026-04-15

### New Features

- `renderShell: "self"` for custom and built-in tool renderers so tools can own their outer shell instead of the default boxed shell. Useful for stable large previews such as edit diffs. See [docs/extensions.md#custom-rendering](docs/extensions.md#custom-rendering).
- Interactive auto-retry status now shows a live countdown during backoff instead of a static retry delay message.

### Added

- Added `renderShell: "self"` for custom and built-in tool renderers so tools can own their outer shell instead of using the default boxed shell. This is useful for stable large previews such as edit diffs ([#3134](https://github.com/badlogic/pi-mono/issues/3134))

### Fixed

- Fixed edit diff previews to stay visible during edit permission dialogs and session replay without reintroducing large-result redraw flicker ([#3134](https://github.com/badlogic/pi-mono/issues/3134))
- Fixed `/reload` to render a static reload status box instead of an animated spinner, avoiding redraw instability during interactive reloads.
- Fixed the `plan-mode` example extension to allow `eza` in the read-only bash allowlist instead of the deprecated `exa` command ([#3240](https://github.com/badlogic/pi-mono/pull/3240) by [@rwachtler](https://github.com/rwachtler))
- Fixed `google-vertex` API key resolution to treat `gcp-vertex-credentials` as an Application Default Credentials marker instead of a literal API key, so marker-based setups correctly fall back to ADC ([#3221](https://github.com/badlogic/pi-mono/pull/3221) by [@deepkilo](https://github.com/deepkilo))
- Fixed RPC `prompt` to wait for prompt preflight success before emitting its single authoritative response, while still treating handled and queued prompts as success ([#3049](https://github.com/badlogic/pi-mono/issues/3049))
- Fixed `/scoped-models` reordering to propagate into the `/model` scoped tab, preserving the user-defined scoped model order instead of re-sorting it ([#3217](https://github.com/badlogic/pi-mono/issues/3217))
- Fixed `session_shutdown` to fire on `SIGHUP` and `SIGTERM` in interactive, print, and RPC modes so extensions can run shutdown cleanup on those signal-driven exits ([#3212](https://github.com/badlogic/pi-mono/issues/3212))
- Fixed screenshot path parsing to handle lower case am/pm in macOS screenshot filenames ([#3194](https://github.com/badlogic/pi-mono/pull/3194) by [@jay-aye-see-kay](https://github.com/jay-aye-see-kay))
- Fixed interactive auto-retry status updates to show a live countdown during backoff instead of a static retry delay message ([#3187](https://github.com/badlogic/pi-mono/issues/3187))

## [0.67.2] - 2026-04-14

### New Features

- Support for multiple `--append-system-prompt` flags, each value is appended to the system prompt separated by double newlines. See [README.md#other-options](README.md#other-options).
- Support for passing inline extension factories to `main()` for embedded integrations and custom entrypoints.
- Interactive keybinding support for Kitty `super`-modified shortcuts such as `super+k`, `super+enter`, and `ctrl+super+k`. See [docs/keybindings.md](docs/keybindings.md).

### Added

- Added support for multiple `--append-system-prompt` flags, each value is appended to the system prompt separated by double newlines ([#3171](https://github.com/badlogic/pi-mono/pull/3171) by [@aliou](https://github.com/aliou))
- Added interactive keybinding support for Kitty `super`-modified shortcuts such as `super+k`, `super+enter`, and `ctrl+super+k` ([#3111](https://github.com/badlogic/pi-mono/pull/3111) by [@sudosubin](https://github.com/sudosubin))
- Added support for passing inline extension factories to `main()` for embedded integrations and custom entrypoints ([#3099](https://github.com/badlogic/pi-mono/pull/3099) by [@pmateusz](https://github.com/pmateusz))

### Fixed

- Fixed direct OpenAI Responses and Codex SSE requests to align `prompt_cache_key`, `session_id`, and `x-client-request-id` values with the same session-derived identifier, improving prompt cache affinity for append-only sessions ([#3018](https://github.com/badlogic/pi-mono/pull/3018) by [@steipete](https://github.com/steipete))
- Fixed streaming-only `partialJson` scratch buffers leaking into persisted OpenAI Responses tool calls, which could corrupt follow-up payloads on resumed conversations.
- Fixed Ctrl+Alt letter key matching in tmux by falling through from legacy ESC-prefixed handling to CSI-u and xterm `modifyOtherKeys` parsing when the legacy form does not match ([#2989](https://github.com/badlogic/pi-mono/pull/2989) by [@kaofelix](https://github.com/kaofelix))
- Fixed the shipped `subagent` example to avoid leaking Bun virtual filesystem script paths into subagent prompts ([#3002](https://github.com/badlogic/pi-mono/pull/3002) by [@nathyong](https://github.com/nathyong))
- Fixed bordered loaders to stop their animation timer when disposed, preventing stale loader updates after teardown.

## [0.67.1] - 2026-04-13

### Telemetry

Interactive mode now sends a lightweight anonymous install/update telemetry ping to `https://pi.dev/install?version=x.y.z` after it writes `lastChangelogVersion` in `settings.json`.

Why this exists:
- Pi needs a reliable per-version usage signal to understand whether releases are being adopted and to help justify funding continued development.
- npm download counts are not a reliable proxy for actual Pi usage.

How it works:
- It only runs in interactive mode.
- It does not run in RPC mode, print mode, JSON mode, or SDK mode.
- On a fresh interactive install, Pi writes `lastChangelogVersion`, then sends the ping.
- On later interactive startups, if the local changelog contains entries newer than the previously stored `lastChangelogVersion`, Pi writes the new `lastChangelogVersion`, then sends the ping.
- The request is fire-and-forget. Startup does not wait for it, and any errors are ignored.

What data is collected:
- Only the Pi version in the request path, for example `https://pi.dev/install?version=0.67.1`.
- The server stores only aggregate per-version counters such as `{ "0.67.1": 3 }`.
- It does not store IP addresses, client identifiers, prompts, paths, models, auth state, or any other per-user data. It literally only increments a counter for that version.

How to disable it:
- `/settings` → disable `Install telemetry`
- `settings.json` → set `enableInstallTelemetry` to `false`
- `PI_OFFLINE=1`
- `PI_TELEMETRY=0`

### New Features

- Full `openRouterRouting` support in `models.json`, including fallbacks, parameter requirements, data collection, ZDR, ignore lists, quantizations, provider sorting, max price, and preferred throughput and latency constraints. See [docs/models.md](docs/models.md).
- `PI_CODING_AGENT=true` environment variable set at startup so subprocesses can detect they are running inside the coding agent.
- Updated `antigravity-image-gen.ts` example extension to use User-Agent version `1.21.9` ([#2901](https://github.com/badlogic/pi-mono/pull/2901) by [@aadishv](https://github.com/aadishv))
- Fixed `--list-models` silently swallowing `models.json` load errors; errors are now printed to stderr ([#3072](https://github.com/badlogic/pi-mono/issues/3072))
- Fixed custom models for built-in providers (e.g. `openrouter`) being silently dropped from `--list-models` by inheriting `api`/`baseUrl` from built-in model definitions and no longer requiring `apiKey` for providers with existing auth ([#2921](https://github.com/badlogic/pi-mono/issues/2921) and [#3072](https://github.com/badlogic/pi-mono/issues/3072))
### Added

- Added full `openRouterRouting` field support in `models.json`, including fallbacks, parameter requirements, data collection, ZDR, ignore lists, quantizations, provider sorting, max price, and preferred throughput and latency constraints ([#2904](https://github.com/badlogic/pi-mono/pull/2904) by [@zmberber](https://github.com/zmberber))
- Set `PI_CODING_AGENT=true` environment variable at startup so sub-processes can detect they are running inside the coding agent ([#2868](https://github.com/badlogic/pi-mono/issues/2868))

### Fixed

- Fixed interactive changelog rendering for the telemetry notes by moving the section under a `### Telemetry` heading, so startup shows the full release notes instead of only the version header.
- Updated `antigravity-image-gen.ts` example extension to use User-Agent version `1.21.9` ([#2901](https://github.com/badlogic/pi-mono/pull/2901) by [@aadishv](https://github.com/aadishv))
- Bumped default Antigravity User-Agent version to `1.21.9` ([#2901](https://github.com/badlogic/pi-mono/pull/2901) by [@aadishv](https://github.com/aadishv))
- Fixed Gemma 4 thinking level mapping to route between `MINIMAL` and `HIGH`, and map Pi reasoning levels to the model's supported thinking levels ([#2903](https://github.com/badlogic/pi-mono/pull/2903) by [@aadishv](https://github.com/aadishv))
- Fixed Gemini 2.5 Flash Lite minimal thinking budget to use the model's supported 512-token minimum instead of the regular Flash 128-token minimum, avoiding invalid thinking budget errors ([#2861](https://github.com/badlogic/pi-mono/pull/2861) by [@JasonOA888](https://github.com/JasonOA888))
- Fixed OpenAI Codex Responses requests to forward configured `serviceTier` values, restoring service-tier selection for Codex sessions ([#2996](https://github.com/badlogic/pi-mono/pull/2996) by [@markusylisiurunen](https://github.com/markusylisiurunen))
- Fixed newly generated session IDs to use UUIDv7, improving time locality for session-based request routing ([#3018](https://github.com/badlogic/pi-mono/pull/3018) by [@steipete](https://github.com/steipete))
- Fixed `Container.render()` stack overflow on long sessions by replacing `Array.push(...spread)` with a loop-based push, preventing `RangeError: Maximum call stack size exceeded` when child output exceeds the V8 call stack argument limit ([#2651](https://github.com/badlogic/pi-mono/issues/2651))
- Fixed editor sticky-column tracking around paste markers so vertical cursor navigation restores the column from before the cursor entered a paste marker instead of jumping inside or past pasted content ([#3092](https://github.com/badlogic/pi-mono/pull/3092) by [@Perlence](https://github.com/Perlence))
- Fixed queued messages typed during `/tree` branch summarization to flush automatically after navigation completes, so they no longer remain stuck in the steering queue ([#3091](https://github.com/badlogic/pi-mono/pull/3091) by [@Perlence](https://github.com/Perlence))
- Fixed npm package update check to work with packages on non-default registries by using `npm view` instead of hardcoded `registry.npmjs.org` fetch ([#3164](https://github.com/badlogic/pi-mono/pull/3164) by [@aliou](https://github.com/aliou))

## [0.67.0] - 2026-04-13

See [0.67.1]. Version 0.67.0 shipped with a changelog formatting error that caused interactive startup to show only the version header instead of the full release notes.

## [0.66.1] - 2026-04-08

### Changed

- Changed the Earendil announcement from an automatic startup notice to the hidden `/dementedelves` slash command.

## [0.66.0] - 2026-04-08

### New Features

- Earendil startup announcement with bundled inline image rendering and a linked blog post for April 8 and 9, 2026.
- Interactive Anthropic subscription auth warning when Anthropic subscription auth is active, clarifying that Anthropic third-party usage draws from extra usage and is billed per token.

### Fixed

- Fixed bare `readline` import to use `node:readline` prefix for Deno compatibility ([#2885](https://github.com/badlogic/pi-mono/issues/2885) by [@milosv-vtool](https://github.com/milosv-vtool))
- Fixed auto-retry to treat stream failures like `request ended without sending any chunks` as transient errors ([#2892](https://github.com/badlogic/pi-mono/issues/2892))
- Fixed interactive startup notices to render after the initial resource listing, and added a bundled Earendil startup announcement with inline image rendering for April 8 and 9, 2026. Moved the blog link above the image to avoid overlap with terminal image rendering.
- Fixed interactive mode to warn when Anthropic subscription auth is active, so users know Anthropic third-party usage draws from extra usage and is billed per token.

## [0.65.2] - 2026-04-06

## [0.65.1] - 2026-04-05

### Fixed

- Fixed bash output truncation by line count to always persist full output to a temp file, preventing data loss when output exceeds 2000 lines but stays under the byte threshold ([#2852](https://github.com/badlogic/pi-mono/issues/2852))
- RpcClient now forwards subprocess stderr to parent process in real-time ([#2805](https://github.com/badlogic/pi-mono/issues/2805))
- Theme file watcher now handles async `fs.watch` error events instead of crashing the process ([#2791](https://github.com/badlogic/pi-mono/issues/2791))
- Fixed stored session cwd handling so resuming or importing a session whose original working directory no longer exists now prompts interactive users to continue in the current cwd, while non-interactive modes fail with a clear error.
- Fixed resource collision precedence so project and user skills, prompt templates, and themes override package resources consistently, and CLI-provided paths take precedence over discovered resources ([#2781](https://github.com/badlogic/pi-mono/issues/2781))
- Fixed OpenAI-compatible completions streaming usage accounting to preserve `prompt_tokens_details.cache_write_tokens` and normalize OpenRouter `cached_tokens`, preventing incorrect cache read/write token and cost reporting in pi ([#2802](https://github.com/badlogic/pi-mono/issues/2802))
- Fixed CLI extension paths like `git:gist.github.com/...` being incorrectly resolved against cwd instead of being passed through to the package manager ([#2845](https://github.com/badlogic/pi-mono/pull/2845) by [@aliou](https://github.com/aliou))
- Fixed piped stdin runs with `--mode json` to preserve JSONL output instead of falling back to plain text ([#2848](https://github.com/badlogic/pi-mono/pull/2848) by [@aliou](https://github.com/aliou))
- Fixed interactive command docs to stop listing removed `/exit` as a supported quit command ([#2850](https://github.com/badlogic/pi-mono/issues/2850))

## [0.65.0] - 2026-04-03

### New Features

- **Session runtime API**: `createAgentSessionRuntime()` and `AgentSessionRuntime` provide a closure-based runtime that recreates cwd-bound services and session config on every session switch. Startup, `/new`, `/resume`, `/fork`, and import all use the same creation path. See [docs/sdk.md](docs/sdk.md) and [examples/sdk/13-session-runtime.ts](examples/sdk/13-session-runtime.ts).
- **Label timestamps in `/tree`**: Toggle timestamps on tree entries with `Shift+T`, with smart date formatting and timestamp preservation through branching ([#2691](https://github.com/badlogic/pi-mono/pull/2691) by [@w-winter](https://github.com/w-winter))
- **`defineTool()` helper**: Create standalone custom tool definitions with full TypeScript parameter type inference, no manual casts needed ([#2746](https://github.com/badlogic/pi-mono/issues/2746)). See [docs/extensions.md](docs/extensions.md).
- **Unified diagnostics**: Arg parsing, service creation, session option resolution, and resource loading all return structured diagnostics (`info`/`warning`/`error`) instead of logging or exiting. The app layer decides presentation and exit behavior.

### Breaking Changes

- Removed extension post-transition events `session_switch` and `session_fork`. Use `session_start` with `event.reason` (`"startup" | "reload" | "new" | "resume" | "fork"`). For `"new"`, `"resume"`, and `"fork"`, `session_start` includes `previousSessionFile`.
- Removed session-replacement methods from `AgentSession`. Use `AgentSessionRuntime` for `newSession()`, `switchSession()`, `fork()`, and `importFromJsonl()`. Cross-cwd session replacement rebuilds all cwd-bound runtime state and replaces the live `AgentSession` instance.
- Removed `session_directory` from extension and settings APIs.
- Unknown single-dash CLI flags (e.g. `-s`) now produce an error instead of being silently ignored.

#### Migration: Extensions

Before:

```ts
pi.on("session_switch", async (event, ctx) => { ... });
pi.on("session_fork", async (_event, ctx) => { ... });
```

After:

```ts
pi.on("session_start", async (event, ctx) => {
  // event.reason: "startup" | "reload" | "new" | "resume" | "fork"
  // event.previousSessionFile: set for "new", "resume", "fork"
});
```

#### Migration: SDK session replacement

Before:

```ts
await session.newSession();
await session.switchSession("/path/to/session.jsonl");
```

After:

```ts
import {
  type CreateAgentSessionRuntimeFactory,
  createAgentSessionFromServices,
  createAgentSessionRuntime,
  createAgentSessionServices,
  getAgentDir,
  SessionManager,
} from "@mariozechner/pi-coding-agent";

const createRuntime: CreateAgentSessionRuntimeFactory = async ({ cwd, sessionManager, sessionStartEvent }) => {
  const services = await createAgentSessionServices({ cwd });
  return {
    ...(await createAgentSessionFromServices({ services, sessionManager, sessionStartEvent })),
    services,
    diagnostics: services.diagnostics,
  };
};

const runtime = await createAgentSessionRuntime(createRuntime, {
  cwd: process.cwd(),
  agentDir: getAgentDir(),
  sessionManager: SessionManager.create(process.cwd()),
});

await runtime.newSession();
await runtime.switchSession("/path/to/session.jsonl");
await runtime.fork("entry-id");

// After replacement, runtime.session is the new live session.
// Rebind any session-local subscriptions or extension bindings.
```

### Added

- Added `createAgentSessionRuntime()` and `AgentSessionRuntime` for runtime-backed session replacement. The runtime takes a `CreateAgentSessionRuntimeFactory` closure that closes over process-global fixed inputs and recreates cwd-bound services and session config for each effective cwd. Startup and later `/new`, `/resume`, `/fork`, import all use the same factory.
- Added unified diagnostics model (`info`/`warning`/`error`) for arg parsing, service creation, session option resolution, and resource loading. Creation logic no longer logs or exits. The app layer decides presentation and exit behavior.
- Added error diagnostics for missing explicit CLI resource paths (`-e`, `--skill`, `--prompt-template`, `--theme`)

- Added `defineTool()` so standalone and array-based custom tool definitions keep inferred parameter types without manual casts ([#2746](https://github.com/badlogic/pi-mono/issues/2746))

- Added label timestamps to the session tree with a `Shift+T` toggle in `/tree`, smart date formatting, and timestamp preservation through branching ([#2691](https://github.com/badlogic/pi-mono/pull/2691) by [@w-winter](https://github.com/w-winter))

### Fixed

- Fixed startup resource loading to reuse the initial `ResourceLoader` for the first runtime, so extensions are not loaded twice before session startup and `session_start` handlers still fire for singleton-style extensions ([#2766](https://github.com/badlogic/pi-mono/issues/2766))
- Fixed retry settlement so retried agent runs wait for the full retry cycle to complete before declaring idle, preventing stale state after transient errors
- Fixed theme `export` colors to resolve theme variables the same way as `colors`, so `/export` HTML backgrounds now honor entries like `pageBg: "base"` instead of requiring inline hex values ([#2707](https://github.com/badlogic/pi-mono/issues/2707))
- Fixed Bedrock throttling errors being misidentified as context overflow, causing unnecessary compaction instead of retry ([#2699](https://github.com/badlogic/pi-mono/pull/2699) by [@xu0o0](https://github.com/xu0o0))
- Added tool streaming support for newer Z.ai models ([#2732](https://github.com/badlogic/pi-mono/pull/2732) by [@kaofelix](https://github.com/kaofelix))

## [0.64.0] - 2026-03-29

### New Features

- Extensions and SDK callers can attach a `prepareArguments` hook to any tool definition, letting them normalize or migrate raw model arguments before schema validation. The built-in `edit` tool uses this to transparently support sessions created with the old single-edit schema. See [docs/extensions.md](docs/extensions.md)
- Extensions can customize the collapsed thinking block label via `ctx.ui.setHiddenThinkingLabel()`. See [examples/extensions/hidden-thinking-label.ts](examples/extensions/hidden-thinking-label.ts) ([#2673](https://github.com/badlogic/pi-mono/issues/2673))

### Breaking Changes

- `ModelRegistry` no longer has a public constructor. SDK callers and tests must use `ModelRegistry.create(authStorage, modelsJsonPath?)` for file-backed registries or `ModelRegistry.inMemory(authStorage)` for built-in-only registries. Direct `new ModelRegistry(...)` calls no longer compile.

### Added

- Added `ToolDefinition.prepareArguments` hook to prepare raw tool call arguments before schema validation, enabling compatibility shims for resumed sessions with outdated tool schemas
- Built-in `edit` tool now uses `prepareArguments` to silently fold legacy top-level `oldText`/`newText` into `edits[]` when resuming old sessions
- Added `ctx.ui.setHiddenThinkingLabel()` so extensions can customize the collapsed thinking label in interactive mode, with a no-op in RPC mode and a runnable example extension in `examples/extensions/hidden-thinking-label.ts` ([#2673](https://github.com/badlogic/pi-mono/issues/2673))

### Fixed

- Fixed extension-queued user messages to refresh the interactive pending-message list so messages submitted while a turn is active are no longer silently dropped ([#2674](https://github.com/badlogic/pi-mono/pull/2674) by [@mrexodia](https://github.com/mrexodia))
- Fixed monorepo `tsconfig.json` path mappings to resolve `@mariozechner/pi-ai` subpath exports to source files in development checkouts ([#2625](https://github.com/badlogic/pi-mono/pull/2625) by [@ferologics](https://github.com/ferologics))
- Fixed TUI cell size response handling to consume only exact `CSI 6 ; height ; width t` replies, so bare `Escape` is no longer swallowed while waiting for terminal image metadata ([#2661](https://github.com/badlogic/pi-mono/issues/2661))
- Fixed Kitty keyboard protocol keypad functional keys to normalize to logical digits, symbols, and navigation keys, so numpad input in terminals such as iTerm2 no longer inserts Private Use Area gibberish or gets ignored ([#2650](https://github.com/badlogic/pi-mono/issues/2650))

## [0.63.2] - 2026-03-29

### New Features

- Extension handlers can now use `ctx.signal` to forward cancellation into nested model calls, `fetch()`, and other abort-aware work. See [docs/extensions.md#ctxsignal](docs/extensions.md#ctxsignal) ([#2660](https://github.com/badlogic/pi-mono/issues/2660))
- Built-in `edit` tool input now uses `edits[]` as the only replacement shape, reducing invalid tool calls caused by mixed single-edit and multi-edit schemas ([#2639](https://github.com/badlogic/pi-mono/issues/2639))
- Large multi-edit results no longer trigger full-screen redraws in the interactive TUI when the final diff is rendered ([#2664](https://github.com/badlogic/pi-mono/issues/2664))

### Added

- Added `ctx.signal` to `ExtensionContext` and wired it to the active agent turn so extension handlers can forward cancellation into nested model calls, `fetch()`, and other abort-aware work ([#2660](https://github.com/badlogic/pi-mono/issues/2660))

### Fixed

- Fixed built-in `edit` tool input to use `edits[]` as the only replacement shape, eliminating the mixed single-edit and multi-edit modes that caused repeated invalid tool calls and retries ([#2639](https://github.com/badlogic/pi-mono/issues/2639))
- Fixed edit tool TUI rendering to defer large multi-edit diffs to the settled result, avoiding full-screen redraws when the tool completes ([#2664](https://github.com/badlogic/pi-mono/issues/2664))

## [0.63.1] - 2026-03-27

### Added

- Added `gemini-3.1-pro-preview-customtools` model availability for the `google-vertex` provider ([#2610](https://github.com/badlogic/pi-mono/pull/2610) by [@gordonhwc](https://github.com/gordonhwc))

### Fixed

- Documented `tool_call` input mutation as supported extension API behavior, clarified that post-mutation inputs are not re-validated, and added regression coverage for executing mutated tool arguments ([#2611](https://github.com/badlogic/pi-mono/issues/2611))
- Fixed repeated compactions dropping messages that were kept by an earlier compaction by re-summarizing from the previous kept boundary and recalculating `tokensBefore` from the rebuilt session context ([#2608](https://github.com/badlogic/pi-mono/issues/2608))
- Fixed interactive compaction UI updates so `ctx.compact()` rebuilds the chat through unified compaction events, manual compaction no longer duplicates the summary block, and the `trigger-compact` example only fires when context usage crosses its threshold ([#2617](https://github.com/badlogic/pi-mono/issues/2617))
- Fixed interactive compaction completion to append a synthetic compaction summary after rebuilding the chat so the latest compaction remains visible at the bottom
- Fixed skill discovery to stop recursing once a directory contains `SKILL.md`, and to ignore root `*.md` files in `.agents/skills` while keeping root markdown skill files supported in `~/.pi/agent/skills`, `.pi/skills`, and package `skills/` directories ([#2603](https://github.com/badlogic/pi-mono/issues/2603))
- Fixed edit tool diff rendering for multi-edit operations with large unchanged gaps so distant edits collapse intermediate context instead of dumping the full unchanged middle block
- Fixed edit tool error rendering to avoid repeating the same exact-match failure in both the preview and result blocks
- Fixed auto-compaction overflow recovery for Ollama models when the backend returns explicit `prompt too long; exceeded max context length ...` errors instead of silently truncating input ([#2626](https://github.com/badlogic/pi-mono/issues/2626))
- Fixed built-in tool overrides that reuse built-in parameter schemas to still honor custom `renderCall` and `renderResult` renderers in the interactive TUI, restoring the `minimal-mode` example ([#2595](https://github.com/badlogic/pi-mono/issues/2595))

## [0.63.0] - 2026-03-27

### Breaking Changes

- `ModelRegistry.getApiKey(model)` has been replaced by `getApiKeyAndHeaders(model)` because `models.json` auth and header values can now resolve dynamically on every request. Extensions and SDK integrations that previously fetched only an API key must now fetch request auth per call and forward both `apiKey` and `headers`. Use `getApiKeyForProvider(provider)` only when you explicitly want provider-level API key lookup without model headers or `authHeader` handling ([#1835](https://github.com/badlogic/pi-mono/issues/1835))
- Removed deprecated direct `minimax` and `minimax-cn` model IDs, keeping only `MiniMax-M2.7` and `MiniMax-M2.7-highspeed`. Update pinned model IDs to one of those supported direct MiniMax models, or use another provider route that still exposes the older IDs ([#2596](https://github.com/badlogic/pi-mono/pull/2596) by [@liyuan97](https://github.com/liyuan97))

#### Migration Notes

Before:

```ts
const apiKey = await ctx.modelRegistry.getApiKey(model);
return streamSimple(model, messages, { apiKey });
```

After:

```ts
const auth = await ctx.modelRegistry.getApiKeyAndHeaders(model);
if (!auth.ok) throw new Error(auth.error);
return streamSimple(model, messages, {
  apiKey: auth.apiKey,
  headers: auth.headers,
});
```

### Added

- Added `sessionDir` setting support in global and project `settings.json` so session storage can be configured without passing `--session-dir` on every invocation ([#2598](https://github.com/badlogic/pi-mono/pull/2598) by [@smcllns](https://github.com/smcllns))
- Added a startup onboarding hint in the interactive header telling users pi can explain its own features and documentation ([#2620](https://github.com/badlogic/pi-mono/pull/2620) by [@ferologics](https://github.com/ferologics))
- Added `edit` tool multi-edit support so one call can update multiple separate, disjoint regions in the same file while matching all replacements against the original file content
- Added support for `PI_TUI_WRITE_LOG` directory paths, creating a unique log file (`tui-<timestamp>-<pid>.log`) per instance for easier debugging of multiple pi sessions ([#2508](https://github.com/badlogic/pi-mono/pull/2508) by [@mrexodia](https://github.com/mrexodia))

### Changed

### Fixed

- Fixed file mutation queue ordering so concurrent `edit` and `write` operations targeting the same file stay serialized in request order instead of being reordered during queue-key resolution
- Fixed `models.json` shell-command auth and headers to resolve at request time instead of being cached into long-lived model state. pi now leaves TTL, caching, and recovery policy to user-provided wrapper commands because arbitrary shell commands need provider-specific strategies ([#1835](https://github.com/badlogic/pi-mono/issues/1835))
- Fixed Google and Vertex cost calculation to subtract cached prompt tokens from billable input tokens instead of double-counting them when providers report `cachedContentTokenCount` ([#2588](https://github.com/badlogic/pi-mono/pull/2588) by [@sparkleMing](https://github.com/sparkleMing))
- Added missing `ajv` direct dependency; previously relied on transitive install via `@mariozechner/pi-ai` which broke standalone installs ([#2252](https://github.com/badlogic/pi-mono/issues/2252))
- Fixed `/export` HTML backgrounds to honor `theme.export.pageBg`, `cardBg`, and `infoBg` instead of always deriving them from `userMessageBg` ([#2565](https://github.com/badlogic/pi-mono/issues/2565))
- Fixed interactive bash execution collapsed previews to recompute visual line wrapping at render time, so previews respect the current terminal width after resizes and split-pane width changes ([#2569](https://github.com/badlogic/pi-mono/issues/2569))
- Fixed RPC `get_session_stats` to expose `contextUsage`, so headless clients can read actual current context-window usage instead of deriving it from token totals ([#2550](https://github.com/badlogic/pi-mono/issues/2550))
- Fixed `pi update` for git packages to fetch only the tracked target branch with `--no-tags`, reducing unrelated branch and tag noise while preserving force-push-safe updates ([#2548](https://github.com/badlogic/pi-mono/issues/2548))
- Fixed print and JSON modes to emit `session_shutdown` before exit, so extensions can release long-lived resources and non-interactive runs terminate cleanly ([#2576](https://github.com/badlogic/pi-mono/issues/2576))
- Fixed GitHub Copilot OpenAI Responses requests to omit the `reasoning` field entirely when no reasoning effort is requested, avoiding `400` errors from Copilot `gpt-5-mini` rejecting `reasoning: { effort: "none" }` during internal summary calls ([#2567](https://github.com/badlogic/pi-mono/issues/2567))
- Fixed blockquote text color breaking after inline links (and other inline elements) due to missing style restoration prefix
- Fixed slash-command Tab completion from immediately chaining into argument autocomplete after completing the command name, restoring flows like `/model` that submit into a selector dialog ([#2577](https://github.com/badlogic/pi-mono/issues/2577))
- Fixed stale content and incorrect viewport tracking after TUI content shrinks or transient components inflate the working area ([#2126](https://github.com/badlogic/pi-mono/pull/2126) by [@Perlence](https://github.com/Perlence))
- Fixed `@` autocomplete to debounce editor-triggered searches, cancel in-flight `fd` lookups cleanly, and keep suggestions visible while results refresh ([#1278](https://github.com/badlogic/pi-mono/issues/1278))

## [0.62.0] - 2026-03-23

### New Features

- Built-in tools as extensible ToolDefinitions. Extension authors can now override rendering of built-in read/write/edit/bash/grep/find/ls tools with custom `renderCall`/`renderResult` components. See [docs/extensions.md](docs/extensions.md).
- Unified source provenance via `sourceInfo`. All resources, commands, tools, skills, and prompt templates now carry structured `sourceInfo` with path, scope, and source metadata. Visible in autocomplete, RPC discovery, and SDK introspection. See [docs/extensions.md](docs/extensions.md).
- AWS Bedrock cost allocation tagging. New `requestMetadata` option on `BedrockOptions` forwards key-value pairs to the Bedrock Converse API for AWS Cost Explorer split cost allocation.

### Breaking Changes

- Changed `ToolDefinition.renderCall` and `renderResult` semantics. Fallback rendering now happens only when a renderer is not defined for that slot. If `renderCall` or `renderResult` is defined, it must return a `Component`.
- Changed slash command provenance to use `sourceInfo` consistently. RPC `get_commands`, `RpcSlashCommand`, and SDK `SlashCommandInfo` no longer expose `location` or `path`. Use `sourceInfo` instead ([#1734](https://github.com/badlogic/pi-mono/issues/1734))
- Removed legacy `source` fields from `Skill` and `PromptTemplate`. Use `sourceInfo.source` for provenance instead ([#1734](https://github.com/badlogic/pi-mono/issues/1734))
- Removed `ResourceLoader.getPathMetadata()`. Resource provenance is now attached directly to loaded resources via `sourceInfo` ([#1734](https://github.com/badlogic/pi-mono/issues/1734))
- Removed `extensionPath` from `RegisteredCommand` and `RegisteredTool`. Use `sourceInfo.path` for provenance instead ([#1734](https://github.com/badlogic/pi-mono/issues/1734))

#### Migration Notes

Resource, command, and tool provenance now use `sourceInfo` consistently.

Common updates:
- RPC `get_commands`: replace `path` and `location` with `sourceInfo.path`, `sourceInfo.scope`, and `sourceInfo.source`
- `SlashCommandInfo`: replace `command.path` and `command.location` with `command.sourceInfo`
- `Skill` and `PromptTemplate`: replace `.source` with `.sourceInfo.source`
- `RegisteredCommand` and `RegisteredTool`: replace `.extensionPath` with `.sourceInfo.path`
- Custom `ResourceLoader` implementations: remove `getPathMetadata()` and read provenance from loaded resources directly

Examples:
- `command.path` -> `command.sourceInfo.path`
- `command.location === "user"` -> `command.sourceInfo.scope === "user"`
- `skill.source` -> `skill.sourceInfo.source`
- `tool.extensionPath` -> `tool.sourceInfo.path`

### Changed

- Built-in tools now work like custom tools in extensions. To get built-in tool definitions, import `readToolDefinition` / `createReadToolDefinition()` and the equivalent `bash`, `edit`, `write`, `grep`, `find`, and `ls` exports from `@mariozechner/pi-coding-agent`.
- Cleaned up `buildSystemPrompt()` so built-in tool snippets and tool-local guidelines come from built-in `ToolDefinition` metadata, while cross-tool and global prompt rules stay in system prompt construction.
- Added structured `sourceInfo` to `pi.getAllTools()` results for built-in, SDK, and extension tools ([#1734](https://github.com/badlogic/pi-mono/issues/1734))

### Fixed

- Fixed extension command name conflicts so extensions with duplicate command names can load together. Conflicting extension commands now get numeric invocation suffixes in load order, for example `/review:1` and `/review:2` ([#1061](https://github.com/badlogic/pi-mono/issues/1061))
- Fixed slash command source attribution for extension commands, prompt templates, and skills in autocomplete and command discovery ([#1734](https://github.com/badlogic/pi-mono/issues/1734))
- Fixed auto-resized image handling to enforce the inline image size limit on the final base64 payload, return text-only fallbacks when resizing cannot produce a safe image, and avoid falling back to the original image in `read` and `@file` auto-resize paths ([#2055](https://github.com/badlogic/pi-mono/issues/2055))
- Fixed `pi update` for git packages to skip destructive reset, clean, and reinstall steps when the fetched target already matches the local checkout ([#2503](https://github.com/badlogic/pi-mono/issues/2503))
- Fixed print and JSON mode to take over stdout during non-interactive startup, keeping package-manager and other incidental chatter off protocol/output stdout ([#2482](https://github.com/badlogic/pi-mono/issues/2482))
- Fixed cli-highlight auto-detection for languageless code blocks that misidentified prose as programming languages and colored random English words as keywords
- Fixed Anthropic thinking disable handling to send `thinking: { type: "disabled" }` for reasoning-capable models when thinking is explicitly off ([#2022](https://github.com/badlogic/pi-mono/issues/2022))
- Fixed explicit thinking disable handling across Google, Google Vertex, Gemini CLI, OpenAI Responses, Azure OpenAI Responses, and OpenRouter-backed OpenAI-compatible completions ([#2490](https://github.com/badlogic/pi-mono/issues/2490))
- Fixed OpenAI Responses replay for foreign tool-call item IDs by hashing foreign IDs into bounded `fc_<hash>` IDs
- Fixed OpenAI-compatible completions streams to ignore null chunks instead of crashing ([#2466](https://github.com/badlogic/pi-mono/pull/2466) by [@Cheng-Zi-Qing](https://github.com/Cheng-Zi-Qing))
- Fixed `truncateToWidth()` performance for very large strings by streaming truncation ([#2447](https://github.com/badlogic/pi-mono/issues/2447))
- Fixed markdown heading styling being lost after inline code spans within headings

## [0.61.1] - 2026-03-20

### New Features

- Typed `tool_call` handler return values via `ToolCallEventResult` exports from the top-level package and core extension entry. See [docs/extensions.md](docs/extensions.md).
- Updated default models for `zai`, `cerebras`, `minimax`, and `minimax-cn`, and aligned MiniMax catalog coverage and limits with the current provider lineup. See [docs/models.md](docs/models.md) and [docs/providers.md](docs/providers.md).

### Added

- Added `ToolCallEventResult` to the `@mariozechner/pi-coding-agent` top-level and core extension exports so extension authors can type explicit `tool_call` handler return values ([#2458](https://github.com/badlogic/pi-mono/issues/2458))

### Changed

- Changed the default models for `zai`, `cerebras`, `minimax`, and `minimax-cn` to match the current provider lineup, and added missing `MiniMax-M2.1-highspeed` model entries with normalized MiniMax context limits ([#2445](https://github.com/badlogic/pi-mono/pull/2445) by [@1500256797](https://github.com/1500256797))

### Fixed

- Fixed `ctrl+z` suspend and `fg` resume reliability by keeping the process alive until the `SIGCONT` handler restores the TUI, avoiding immediate process exit in environments with no other live event-loop handles ([#2454](https://github.com/badlogic/pi-mono/issues/2454))
- Fixed `createAgentSession({ agentDir })` to derive the default persisted session path from the provided `agentDir`, keeping session storage aligned with settings, auth, models, and resource loading ([#2457](https://github.com/badlogic/pi-mono/issues/2457))
- Fixed shared keybinding resolution to stop user overrides from evicting unrelated default shortcuts such as selector confirm and editor cursor keys ([#2455](https://github.com/badlogic/pi-mono/issues/2455))
- Fixed Termux software keyboard height changes from forcing full-screen redraws and replaying TUI history on every toggle ([#2467](https://github.com/badlogic/pi-mono/issues/2467))
- Fixed project-local npm package updates to install npm `latest` instead of reusing stale saved dependency ranges, and added `Did you mean ...?` suggestions when `pi update <source>` omits the configured npm or git source prefix ([#2459](https://github.com/badlogic/pi-mono/issues/2459))

## [0.61.0] - 2026-03-20

### New Features

- Namespaced keybinding ids and a unified keybinding manager across the app and TUI. See [docs/keybindings.md](docs/keybindings.md) and [docs/extensions.md](docs/extensions.md).
- JSONL session export and import via `/export <path.jsonl>` and `/import <path.jsonl>`. See [README.md](README.md) and [docs/session.md](docs/session.md).
- Resizable sidebar in HTML share and export views. See [README.md](README.md).

### Breaking Changes

- Interactive keybinding ids are now namespaced, and `keybindings.json` now uses those same canonical namespaced ids. Older config files are migrated automatically on startup. Custom editors and extension UI components still receive an injected `keybindings: KeybindingsManager`. They do not call `getKeybindings()` or `setKeybindings()` themselves. Declaration merging applies to that injected type ([#2391](https://github.com/badlogic/pi-mono/issues/2391))
- Extension author migration: update `keyHint()`, `keyText()`, and injected `keybindings.matches(...)` calls from old built-in names like `"expandTools"`, `"selectConfirm"`, and `"interrupt"` to namespaced ids like `"app.tools.expand"`, `"tui.select.confirm"`, and `"app.interrupt"`. See [docs/keybindings.md](docs/keybindings.md) for the full list. `pi.registerShortcut("ctrl+shift+p", ...)` is unchanged because extension shortcuts still use raw key combos, not keybinding ids.

### Added

- Added `gpt-5.4-mini` to the `openai-codex` model catalog ([#2334](https://github.com/badlogic/pi-mono/pull/2334) by [@justram](https://github.com/justram))
- Added JSONL session export and import via `/export <path.jsonl>` and `/import <path.jsonl>` ([#2356](https://github.com/badlogic/pi-mono/pull/2356) by [@hjanuschka](https://github.com/hjanuschka))
- Added a resizable sidebar to HTML share and export views ([#2435](https://github.com/badlogic/pi-mono/pull/2435) by [@dmmulroy](https://github.com/dmmulroy))

### Fixed

- Tests for session-selector-rename and tree-selector are now keybinding-agnostic, resetting editor keybindings to defaults before each test so user `keybindings.json` cannot cause failures ([#2360](https://github.com/badlogic/pi-mono/issues/2360))
- Fixed custom `keybindings.json` overrides to shadow conflicting default shortcuts globally, so bindings such as `cursorUp: ["up", "ctrl+p"]` no longer leave default actions like model cycling active ([#2391](https://github.com/badlogic/pi-mono/issues/2391))
- Fixed concurrent `edit` and `write` mutations targeting the same file to run serially, preventing interleaved file writes from overwriting each other ([#2327](https://github.com/badlogic/pi-mono/issues/2327))
- Fixed RPC mode to redirect unexpected stdout writes to stderr so JSONL responses remain parseable ([#2388](https://github.com/badlogic/pi-mono/issues/2388))
- Fixed auto-retry with tool-using retry responses so `session.prompt()` waits for the full retry loop, including tool execution, before returning ([#2440](https://github.com/badlogic/pi-mono/pull/2440) by [@pasky](https://github.com/pasky))
- Fixed `/model` to refresh scoped model lists after `models.json` changes, avoiding stale selector contents ([#2408](https://github.com/badlogic/pi-mono/pull/2408) by [@Perlence](https://github.com/Perlence))
- Fixed `validateToolArguments()` to fall back gracefully when AJV schema compilation is blocked in restricted runtimes such as Cloudflare Workers, allowing tool execution to proceed without schema validation ([#2395](https://github.com/badlogic/pi-mono/issues/2395))
- Fixed CLI startup to suppress process warnings from leaking into terminal, print, and RPC output ([#2404](https://github.com/badlogic/pi-mono/issues/2404))
- Fixed bash tool rendering to show elapsed time at the bottom of the tool block ([#2406](https://github.com/badlogic/pi-mono/issues/2406))
- Fixed custom theme file watching to reload updated theme contents from disk instead of keeping stale cached theme data ([#2417](https://github.com/badlogic/pi-mono/issues/2417), [#2003](https://github.com/badlogic/pi-mono/issues/2003))
- Fixed footer Git branch refreshes to run asynchronously so branch watcher updates do not block the UI ([#2418](https://github.com/badlogic/pi-mono/issues/2418))
- Fixed invalid extension provider registrations to surface an extension error without preventing other providers from loading ([#2431](https://github.com/badlogic/pi-mono/issues/2431))
- Fixed Windows bash execution hanging for commands that spawn detached descendants inheriting stdout/stderr handles, which caused `agent-browser` and similar commands to spin forever ([#2389](https://github.com/badlogic/pi-mono/pull/2389) by [@mrexodia](https://github.com/mrexodia))
- Fixed `google-vertex` API key resolution to ignore placeholder auth markers like `<authenticated>` and fall back to ADC instead of sending them as literal API keys ([#2335](https://github.com/badlogic/pi-mono/issues/2335))
- Fixed desktop clipboard text copy to prefer native OS clipboard integration before shell fallbacks, improving reliability on macOS and Windows ([#2347](https://github.com/badlogic/pi-mono/issues/2347))
- Fixed Bun Bedrock provider registration to survive provider resets and session reloads in compiled binaries ([#2350](https://github.com/badlogic/pi-mono/pull/2350) by [@unexge](https://github.com/unexge))
- Fixed OpenRouter reasoning requests to use the provider's nested reasoning payload, restoring thinking level support for OpenRouter models and custom compat settings ([#2298](https://github.com/badlogic/pi-mono/pull/2298) by [@PriNova](https://github.com/PriNova))
- Fixed Bedrock application inference profiles to support prompt caching when `AWS_BEDROCK_FORCE_CACHE=1` is set, covering profile ARNs that do not expose the underlying Claude model name ([#2346](https://github.com/badlogic/pi-mono/pull/2346) by [@haoqixu](https://github.com/haoqixu))

## [0.60.0] - 2026-03-18

### New Features

- Fork existing sessions directly from the CLI with `--fork <path|id>`, which copies a source session into a new session in the current project. See [README.md](README.md).
- Extensions and SDK callers can reuse pi's built-in local bash backend via `createLocalBashOperations()` for `user_bash` interception and custom bash integrations. See [docs/extensions.md#user_bash](docs/extensions.md#user_bash).
- Startup no longer updates unpinned npm and git packages automatically. Use `pi update` explicitly, while interactive mode checks for updates in the background and notifies you when newer packages are available. See [README.md](README.md).

### Breaking Changes

- Changed package startup behavior so installed unpinned packages are no longer checked or updated during startup. Use `pi update` to apply npm/git package updates, while interactive mode now checks for available package updates in the background and notifies you when updates are available ([#1963](https://github.com/badlogic/pi-mono/issues/1963))

### Added

- Added `--fork <path|id>` CLI flag to fork an existing session file or partial session UUID directly into a new session ([#2290](https://github.com/badlogic/pi-mono/issues/2290))
- Added `createLocalBashOperations()` export so extensions and SDK callers can wrap pi's built-in local bash backend for `user_bash` handling and other custom bash integrations ([#2299](https://github.com/badlogic/pi-mono/issues/2299))

### Fixed

- Fixed active model selection to refresh immediately after dynamic provider registrations or updates change the available model set ([#2291](https://github.com/badlogic/pi-mono/issues/2291))
- Fixed tmux xterm `modifyOtherKeys` matching for `Backspace`, `Escape`, and `Space`, and resolved raw `\x08` backspace ambiguity by treating Windows Terminal sessions differently from legacy terminals ([#2293](https://github.com/badlogic/pi-mono/issues/2293))
- Fixed Gemini 3 and Antigravity image tool results to stay inline as multimodal tool responses instead of being rerouted through separate follow-up messages ([#2052](https://github.com/badlogic/pi-mono/issues/2052))
- Fixed bundled Bedrock Claude 4.6 model metadata to use the correct 200K context window instead of 1M ([#2305](https://github.com/badlogic/pi-mono/issues/2305))
- Fixed `/reload` to reload keybindings from disk so changes in `keybindings.json` apply immediately ([#2309](https://github.com/badlogic/pi-mono/issues/2309))
- Fixed lazy built-in provider registration so compiled Bun binaries can still load providers on first use without eagerly bundling provider SDKs ([#2314](https://github.com/badlogic/pi-mono/issues/2314))
- Fixed built-in OAuth login flows to use aligned callback handling across Anthropic, Gemini CLI, Antigravity, and OpenAI Codex, and fixed OpenAI Codex login to complete immediately once the browser callback succeeds ([#2316](https://github.com/badlogic/pi-mono/issues/2316))
- Fixed OpenAI-compatible z.ai `network_error` responses to trigger error handling and retries instead of being treated as successful assistant output ([#2313](https://github.com/badlogic/pi-mono/issues/2313))
- Fixed print mode to merge piped stdin into the initial prompt when both stdin and an explicit prompt are provided ([#2315](https://github.com/badlogic/pi-mono/issues/2315))
- Fixed OpenAI Responses replay in coding-agent to normalize oversized resumed tool call IDs before sending them back to OpenAI Codex and other Responses-compatible targets ([#2328](https://github.com/badlogic/pi-mono/issues/2328))
- Fixed tmux extended-keys warning to stay hidden when the tmux server is unreachable, avoiding false startup warnings in sandboxed environments ([#2311](https://github.com/badlogic/pi-mono/pull/2311) by [@kaffarell](https://github.com/kaffarell))

## [0.59.0] - 2026-03-17

### New Features

- Faster startup by lazy-loading `@mariozechner/pi-ai` provider SDKs on first use instead of import time ([#2297](https://github.com/badlogic/pi-mono/issues/2297))
- Better provider retry behavior when providers return error messages as responses ([#2264](https://github.com/badlogic/pi-mono/issues/2264))
- Better terminal integration via OSC 133 command-executed markers ([#2242](https://github.com/badlogic/pi-mono/issues/2242))
- Better Git footer branch detection for repositories using reftable storage ([#2300](https://github.com/badlogic/pi-mono/issues/2300))

### Breaking Changes

- Changed custom tool system prompt behavior so extension and SDK tools are included in the default `Available tools` section only when they provide `promptSnippet`. Omitting `promptSnippet` now leaves the tool out of that section instead of falling back to `description` ([#2285](https://github.com/badlogic/pi-mono/issues/2285))

### Changed

- Lazy-load built-in `@mariozechner/pi-ai` provider modules and root provider wrappers so coding-agent startup no longer eagerly loads provider SDKs before first use ([#2297](https://github.com/badlogic/pi-mono/issues/2297))

### Fixed

- Fixed session title handling in `/tree`, compaction, and branch summarization so empty title clears render correctly and `session_info` entries stay out of summaries ([#2304](https://github.com/badlogic/pi-mono/pull/2304) by [@aliou](https://github.com/aliou))
- Fixed footer branch detection for Git repositories using reftable storage so branch names still appear correctly in the footer ([#2300](https://github.com/badlogic/pi-mono/issues/2300))
- Fixed rendered user messages to emit an OSC 133 command-executed marker after command output, improving terminal prompt integration ([#2242](https://github.com/badlogic/pi-mono/issues/2242))
- Fixed provider retry handling to treat provider-returned error messages as retryable failures instead of successful responses ([#2264](https://github.com/badlogic/pi-mono/issues/2264))
- Fixed Claude 4.6 context window overrides in bundled model metadata so coding-agent sees the intended model limits after generated catalogs are rebuilt ([#2286](https://github.com/badlogic/pi-mono/issues/2286))

## [0.58.4] - 2026-03-16

### Fixed

- Fixed steering messages to wait until the current assistant message's tool-call batch fully finishes instead of skipping pending tool calls.

## [0.58.3] - 2026-03-15

## [0.58.2] - 2026-03-15

### Added

- Improved settings, theme, thinking, and show-images selector layouts by using configurable select-list primary column sizing ([#2154](https://github.com/badlogic/pi-mono/pull/2154) by [@markusylisiurunen](https://github.com/markusylisiurunen))

### Fixed

- Fixed fuzzy `edit` matching to normalize Unicode compatibility variants before comparison, reducing false "oldText not found" failures for text such as CJK and full-width characters ([#2044](https://github.com/badlogic/pi-mono/issues/2044))
- Fixed `/model <ref>` exact matching and picker search to recognize canonical `provider/model` references when model IDs themselves contain `/`, such as LM Studio models like `unsloth/qwen3.5-35b-a3b` ([#2174](https://github.com/badlogic/pi-mono/issues/2174))
- Fixed Anthropic OAuth manual login and token refresh by using the localhost callback URI for pasted redirect/code flows and omitting `scope` from refresh-token requests ([#2169](https://github.com/badlogic/pi-mono/issues/2169))
- Fixed stale scrollback remaining after session switches by clearing the screen before wiping scrollback ([#2155](https://github.com/badlogic/pi-mono/pull/2155) by [@Perlence](https://github.com/Perlence))
- Fixed extra blank lines after markdown block elements in rendered output ([#2152](https://github.com/badlogic/pi-mono/pull/2152) by [@markusylisiurunen](https://github.com/markusylisiurunen))

## [0.58.1] - 2026-03-14

### Added

- Added `pi uninstall` alias for `pi install --uninstall` convenience

### Fixed

- Fixed OpenAI Codex websocket protocol to include required headers and properly terminate SSE streams on connection close ([#1961](https://github.com/badlogic/pi-mono/issues/1961))
- Fixed WSL clipboard image fallback to properly handle missing clipboard utilities and permission errors ([#1722](https://github.com/badlogic/pi-mono/issues/1722))
- Fixed extension `session_start` hook firing before TUI was ready, causing UI operations in `session_start` handlers to fail ([#2035](https://github.com/badlogic/pi-mono/issues/2035))
- Fixed Windows shell and path handling for package manager operations and autocomplete to properly handle drive letters and mixed path separators
- Fixed Bedrock prompt caching being enabled for non-Claude models, causing API errors ([#2053](https://github.com/badlogic/pi-mono/issues/2053))
- Fixed Qwen models via OpenAI-compatible providers by adding `qwen-chat-template` compat mode that uses Qwen's native chat template format ([#2020](https://github.com/badlogic/pi-mono/issues/2020))
- Fixed Bedrock unsigned thinking replay to handle edge cases with empty or malformed thinking blocks ([#2063](https://github.com/badlogic/pi-mono/issues/2063))
- Fixed headless clipboard fallback logging spurious errors in non-interactive environments ([#2056](https://github.com/badlogic/pi-mono/issues/2056))
- Fixed `models.json` provider compat flags not being honored when loading custom model definitions ([#2062](https://github.com/badlogic/pi-mono/issues/2062))
- Fixed xhigh reasoning effort detection for Claude Opus 4.6 to match by model ID instead of requiring explicit capability flag ([#2040](https://github.com/badlogic/pi-mono/issues/2040))
- Fixed prompt cwd containing Windows backslashes breaking bash tool execution by normalizing to forward slashes ([#2080](https://github.com/badlogic/pi-mono/issues/2080))
- Fixed editor paste to preserve literal content instead of normalizing newlines, preventing content corruption for text with embedded escape sequences ([#2064](https://github.com/badlogic/pi-mono/issues/2064))
- Fixed skill discovery recursing past skill root directories when nested SKILL.md files exist ([#2075](https://github.com/badlogic/pi-mono/issues/2075))
- Fixed tab completion to preserve `./` prefix when completing relative paths ([#2087](https://github.com/badlogic/pi-mono/issues/2087))
- Fixed npm package installs and lookups being tied to the active repository Node version by adding `npmCommand` as an argv-style settings override for package manager operations ([#2072](https://github.com/badlogic/pi-mono/issues/2072))
- Fixed `ctx.ui.getEditorText()` in the extension API returning paste markers (e.g., `[paste #1 +24 lines]`) instead of the actual pasted content ([#2084](https://github.com/badlogic/pi-mono/issues/2084))
- Fixed startup crash when downloading `fd`/`ripgrep` on first run by using `pipeline()` instead of `finished(readable.pipe(writable))` so stream errors from timeouts are caught properly, and increased the download timeout from 10s to 120s ([#2066](https://github.com/badlogic/pi-mono/issues/2066))

## [0.58.0] - 2026-03-14

### New Features

- Claude Opus 4.6, Sonnet 4.6, and related Bedrock models now use a 1M token context window (up from 200K) ([#2135](https://github.com/badlogic/pi-mono/pull/2135) by [@mitsuhiko](https://github.com/mitsuhiko)).
- Extension tool calls now execute in parallel by default, with sequential `tool_call` preflight preserved for extension interception.
- `GOOGLE_CLOUD_API_KEY` environment variable support for the `google-vertex` provider as an alternative to Application Default Credentials ([#1976](https://github.com/badlogic/pi-mono/pull/1976) by [@gordonhwc](https://github.com/gordonhwc)).
- Extensions can supply deterministic session IDs via `newSession()` ([#2130](https://github.com/badlogic/pi-mono/pull/2130) by [@zhahaoyu](https://github.com/zhahaoyu)).

### Added

- Added `GOOGLE_CLOUD_API_KEY` environment variable support for the `google-vertex` provider as an alternative to Application Default Credentials ([#1976](https://github.com/badlogic/pi-mono/pull/1976) by [@gordonhwc](https://github.com/gordonhwc))
- Added custom session ID support in `newSession()` for extensions that need deterministic session paths ([#2130](https://github.com/badlogic/pi-mono/pull/2130) by [@zhahaoyu](https://github.com/zhahaoyu))

### Changed

- Changed extension tool interception to use agent-core `beforeToolCall` and `afterToolCall` hooks instead of wrapper-based interception. Tool calls now execute in parallel by default, extension `tool_call` preflight still runs sequentially, and final tool results are emitted in assistant source order.
- Raised Claude Opus 4.6, Sonnet 4.6, and related Bedrock model context windows from 200K to 1M tokens ([#2135](https://github.com/badlogic/pi-mono/pull/2135) by [@mitsuhiko](https://github.com/mitsuhiko))

### Fixed

- Fixed `tool_call` extension handlers observing stale `sessionManager` state during multi-tool turns by draining queued agent events before each `tool_call` preflight. In parallel tool mode this guarantees state through the current assistant tool-calling message, but not sibling tool results from the same assistant message.
- Fixed interactive input fields backed by the TUI `Input` component to scroll by visual column width for wide Unicode text (CJK, fullwidth characters), preventing rendered line overflow and TUI crashes in places like search and filter inputs ([#1982](https://github.com/badlogic/pi-mono/issues/1982))
- Fixed `shift+tab` and other modified Tab bindings in tmux when `extended-keys-format` is left at the default `xterm`
- Fixed EXIF orientation not being applied during image convert and resize, causing JPEG and WebP images from phone cameras to display rotated or mirrored ([#2105](https://github.com/badlogic/pi-mono/pull/2105) by [@melihmucuk](https://github.com/melihmucuk))
- Fixed the default coding-agent system prompt to include only the current date in ISO format, not the current time, so prompt prefixes stay cacheable across reloads and resumed sessions ([#2131](https://github.com/badlogic/pi-mono/issues/2131))
- Fixed retry regex to match `server_error` and `internal_error` error types from providers, improving automatic retry coverage ([#2117](https://github.com/badlogic/pi-mono/pull/2117) by [@MadKangYu](https://github.com/MadKangYu))
- Fixed example extensions to support `PI_CODING_AGENT_DIR` environment variable for custom agent directory paths ([#2009](https://github.com/badlogic/pi-mono/pull/2009) by [@smithbm2316](https://github.com/smithbm2316))
- Fixed tool result images not being sent in `function_call_output` items for OpenAI Responses API providers, causing image data to be silently dropped in tool results ([#2104](https://github.com/badlogic/pi-mono/issues/2104))
- Fixed assistant content being sent as structured content blocks instead of plain strings in the `openai-completions` provider, causing errors with some OpenAI-compatible backends ([#2008](https://github.com/badlogic/pi-mono/pull/2008) by [@geraldoaax](https://github.com/geraldoaax))
- Fixed error details in OpenAI Responses `response.failed` handler to include status code, error code, and message instead of a generic failure ([#1956](https://github.com/badlogic/pi-mono/pull/1956) by [@drewburr](https://github.com/drewburr))
- Fixed GitHub Copilot device-code login polling to respect OAuth slow-down intervals, wait before the first token poll, and include a clearer clock-drift hint in WSL/VM environments when repeated slow-downs lead to timeout
- Fixed usage statistics not being captured for OpenAI-compatible providers that return usage in `choice.usage` instead of the standard `chunk.usage` (e.g., Moonshot/Kimi) ([#2017](https://github.com/badlogic/pi-mono/issues/2017))
- Fixed editor scroll indicator rendering crash in narrow terminal widths ([#2103](https://github.com/badlogic/pi-mono/pull/2103) by [@haoqixu](https://github.com/haoqixu))
- Fixed tab characters in editor and input paste not being normalized to spaces ([#2027](https://github.com/badlogic/pi-mono/pull/2027), [#1975](https://github.com/badlogic/pi-mono/pull/1975) by [@haoqixu](https://github.com/haoqixu))
- Fixed `wordWrapLine` overflow when wide characters (CJK, fullwidth) fall exactly at the wrap boundary ([#2082](https://github.com/badlogic/pi-mono/pull/2082) by [@haoqixu](https://github.com/haoqixu))
- Fixed paste markers not being treated as atomic segments in editor word wrapping and cursor navigation ([#2111](https://github.com/badlogic/pi-mono/pull/2111) by [@haoqixu](https://github.com/haoqixu))

## [0.57.1] - 2026-03-07

### New Features
- Tree branch folding and segment-jump navigation in `/tree`, with `Ctrl+←`/`Ctrl+→` and `Alt+←`/`Alt+→` shortcuts while `←`/`→` and `Page Up`/`Page Down` remain available for paging. See [docs/tree.md](docs/tree.md) and [docs/keybindings.md](docs/keybindings.md).
- `session_directory` extension event for customizing session directory paths before session manager creation. See [docs/extensions.md](docs/extensions.md).
- Digit keybindings (`0-9`) in the TUI keybinding system, including modified combos like `ctrl+1`. See [docs/keybindings.md](docs/keybindings.md).

### Added
- Added `/tree` branch folding and segment-jump navigation with `Ctrl+←`/`Ctrl+→` and `Alt+←`/`Alt+→`, while keeping `←`/`→` and `Page Up`/`Page Down` for paging ([#1724](https://github.com/badlogic/pi-mono/pull/1724) by [@Perlence](https://github.com/Perlence))
- Added `session_directory` extension event that fires before session manager creation, allowing extensions to customize the session directory path based on cwd and other factors. CLI `--session-dir` flag takes precedence over extension-provided paths ([#1730](https://github.com/badlogic/pi-mono/pull/1730) by [@hjanuschka](https://github.com/hjanuschka)).
- Added digit keys (`0-9`) to the keybinding system, including Kitty CSI-u and xterm `modifyOtherKeys` support for bindings like `ctrl+1` ([#1905](https://github.com/badlogic/pi-mono/issues/1905))

### Fixed
- Fixed custom tool collapsed/expanded rendering in HTML exports. Custom tools that define different collapsed vs expanded displays now render correctly in exported HTML, with expandable sections when both states differ and direct display when only expanded exists ([#1934](https://github.com/badlogic/pi-mono/pull/1934) by [@aliou](https://github.com/aliou))
- Fixed tmux startup guidance and keyboard setup warnings for modified key handling, including Ghostty `shift+enter=text:\n` remap guidance and tmux `extended-keys-format` detection ([#1872](https://github.com/badlogic/pi-mono/issues/1872))
- Fixed z.ai context overflow recovery so `model_context_window_exceeded` errors trigger auto-compaction instead of surfacing as unhandled stop reason failures ([#1937](https://github.com/badlogic/pi-mono/issues/1937))
- Fixed autocomplete selection ignoring typed text: highlight now follows the first prefix match as the user types, and exact matches are always selected on Enter ([#1931](https://github.com/badlogic/pi-mono/pull/1931) by [@aliou](https://github.com/aliou))
- Fixed slash-command Tab completion to immediately open argument completions when available ([#1481](https://github.com/badlogic/pi-mono/pull/1481) by [@barapa](https://github.com/barapa))
- Fixed explicit `pi -e <path>` extensions losing command and tool conflicts to discovered extensions by giving CLI-loaded extensions higher precedence ([#1896](https://github.com/badlogic/pi-mono/issues/1896))
- Fixed Windows external editor launch for `Ctrl+G` and `ctx.ui.editor()` so shell-based commands like `EDITOR="code --wait"` work correctly ([#1925](https://github.com/badlogic/pi-mono/issues/1925))

## [0.57.0] - 2026-03-07

### New Features

- Extensions can intercept and modify provider request payloads via `before_provider_request`. See [docs/extensions.md#before_provider_request](docs/extensions.md#before_provider_request).
- Extension UIs can use non-capturing overlays with explicit focus control via `OverlayOptions.nonCapturing` and `OverlayHandle.focus()` / `unfocus()` / `isFocused()`. See [docs/extensions.md](docs/extensions.md) and [../tui/README.md](../tui/README.md).
- RPC mode now uses strict LF-only JSONL framing for robust payload handling. See [docs/rpc.md](docs/rpc.md).

### Breaking Changes

- RPC mode now uses strict LF-delimited JSONL framing. Clients must split records on `\n` only instead of using generic line readers such as Node `readline`, which also split on Unicode separators inside JSON payloads ([#1911](https://github.com/badlogic/pi-mono/issues/1911))

### Added

- Added `before_provider_request` extension hook so extensions can inspect or replace provider payloads before requests are sent, with an example in `examples/extensions/provider-payload.ts`
- Added non-capturing overlay focus control for extension UIs via `OverlayOptions.nonCapturing` and `OverlayHandle.focus()` / `unfocus()` / `isFocused()` ([#1916](https://github.com/badlogic/pi-mono/pull/1916) by [@nicobailon](https://github.com/nicobailon))

### Changed

- Overlay compositing in extension UIs now uses focus order so focused overlays render on top while preserving stack semantics for show/hide behavior ([#1916](https://github.com/badlogic/pi-mono/pull/1916) by [@nicobailon](https://github.com/nicobailon))

### Fixed

- Fixed RPC mode stdin/stdout framing to use strict LF-delimited JSONL instead of `readline`, so payloads containing `U+2028` or `U+2029` no longer corrupt command or event streams ([#1911](https://github.com/badlogic/pi-mono/issues/1911))
- Fixed automatic overlay focus restoration in extension UIs to skip non-capturing overlays, and fixed overlay hide behavior to only reassign focus when the hidden overlay had focus ([#1916](https://github.com/badlogic/pi-mono/pull/1916) by [@nicobailon](https://github.com/nicobailon))
- Fixed `pi config` misclassifying `~/.agents/skills` as project-scoped in non-git directories under `$HOME`, so toggling those skills no longer writes project overrides to `.pi/settings.json` ([#1915](https://github.com/badlogic/pi-mono/issues/1915))

## [0.56.3] - 2026-03-06

### New Features

- `claude-sonnet-4-6` model available via the `google-antigravity` provider ([#1859](https://github.com/badlogic/pi-mono/issues/1859))
- Custom editors can now define their own `onEscape`/`onCtrlD` handlers without being overwritten by app defaults, enabling vim-mode extensions ([#1838](https://github.com/badlogic/pi-mono/issues/1838))
- Shift+Enter and Ctrl+Enter now work inside tmux via xterm modifyOtherKeys fallback ([docs/tmux.md](docs/tmux.md), [#1872](https://github.com/badlogic/pi-mono/issues/1872))
- Auto-compaction is now resilient to persistent API errors (e.g. 529 overloaded) and no longer retriggers spuriously after compaction ([#1834](https://github.com/badlogic/pi-mono/issues/1834), [#1860](https://github.com/badlogic/pi-mono/issues/1860))

### Added

- Added `claude-sonnet-4-6` model for the `google-antigravity` provider ([#1859](https://github.com/badlogic/pi-mono/issues/1859)).
- Added [tmux setup documentation](docs/tmux.md) for modified enter key support ([#1872](https://github.com/badlogic/pi-mono/issues/1872))

### Fixed

- Fixed custom editors having their `onEscape`/`onCtrlD` handlers unconditionally overwritten by app-level defaults, making vim-style escape handling impossible ([#1838](https://github.com/badlogic/pi-mono/issues/1838))
- Fixed auto-compaction retriggering on the first prompt after compaction due to stale pre-compaction assistant usage ([#1860](https://github.com/badlogic/pi-mono/issues/1860) by [@joelhooks](https://github.com/joelhooks))
- Fixed sessions never auto-compacting when hitting persistent API errors (e.g. 529 overloaded) by estimating context size from the last successful response ([#1834](https://github.com/badlogic/pi-mono/issues/1834))
- Fixed compaction summarization requests exceeding context limits by truncating tool results to 2k chars ([#1796](https://github.com/badlogic/pi-mono/issues/1796))
- Fixed `/new` leaving startup header content, including the changelog, visible after starting a fresh session ([#1880](https://github.com/badlogic/pi-mono/issues/1880))
- Fixed misleading docs and example implying that returning `{ isError: true }` from a tool's `execute` function marks the execution as failed; errors must be signaled by throwing ([#1881](https://github.com/badlogic/pi-mono/issues/1881))
- Fixed model switches through non-reasoning models to preserve the saved default thinking level instead of persisting a capability-forced `off` clamp ([#1864](https://github.com/badlogic/pi-mono/issues/1864))
- Fixed parallel pi processes failing with false "No API key found" errors due to immediate lockfile contention on `auth.json` and `settings.json` ([#1871](https://github.com/badlogic/pi-mono/issues/1871))
- Fixed OpenAI Responses reasoning replay regression that broke multi-turn reasoning continuity ([#1878](https://github.com/badlogic/pi-mono/issues/1878))

## [0.56.2] - 2026-03-05

### New Features

- GPT-5.4 support across `openai`, `openai-codex`, `azure-openai-responses`, and `opencode`, with `gpt-5.4` now the default for `openai` and `openai-codex` ([README.md](README.md), [docs/providers.md](docs/providers.md)).
- `treeFilterMode` setting to choose the default `/tree` filter mode (`default`, `no-tools`, `user-only`, `labeled-only`, `all`) ([docs/settings.md](docs/settings.md), [#1852](https://github.com/badlogic/pi-mono/pull/1852) by [@lajarre](https://github.com/lajarre)).
- Mistral native conversations integration with SDK-backed provider behavior, preserving Mistral-specific thinking and replay semantics ([README.md](README.md), [docs/providers.md](docs/providers.md), [#1716](https://github.com/badlogic/pi-mono/issues/1716)).

### Added

- Added `gpt-5.4` model availability for `openai`, `openai-codex`, `azure-openai-responses`, and `opencode` providers.
- Added `gpt-5.3-codex` fallback model availability for `github-copilot` until upstream model catalogs include it ([#1853](https://github.com/badlogic/pi-mono/issues/1853)).
- Added `treeFilterMode` setting to choose the default `/tree` filter mode (`default`, `no-tools`, `user-only`, `labeled-only`, `all`) ([#1852](https://github.com/badlogic/pi-mono/pull/1852) by [@lajarre](https://github.com/lajarre)).

### Changed

- Updated the default models for the `openai` and `openai-codex` providers to `gpt-5.4`.

### Fixed

- Fixed GPT-5.3 Codex follow-up turns dropping OpenAI Responses assistant `phase` metadata by preserving replayable signatures in session history and forwarding `phase` back to the Responses API ([#1819](https://github.com/badlogic/pi-mono/issues/1819)).
- Fixed OpenAI Responses replay to omit empty thinking blocks, avoiding invalid no-op reasoning items in follow-up turns.
- Updated Mistral integration to use the native SDK-backed provider and conversations API, including coding-agent model/provider wiring and Mistral setup documentation ([#1716](https://github.com/badlogic/pi-mono/issues/1716)).
- Fixed Antigravity reliability: endpoint cascade on 403/404, added autopush sandbox fallback, removed extra fingerprint headers ([#1830](https://github.com/badlogic/pi-mono/issues/1830)).
- Fixed `@mariozechner/pi-ai/oauth` extension imports in published installs by resolving the subpath directly from built `dist` files instead of package-root wrapper shims ([#1856](https://github.com/badlogic/pi-mono/issues/1856)).
- Fixed Gemini 3 multi-turn tool use losing structured context by using `skip_thought_signature_validator` sentinel for unsigned function calls instead of text fallback ([#1829](https://github.com/badlogic/pi-mono/issues/1829)).
- Fixed model selector filter not accepting typed characters in VS Code 1.110+ due to missing Kitty CSI-u printable decoding in the `Input` component ([#1857](https://github.com/badlogic/pi-mono/issues/1857))
- Fixed editor/footer visibility drift during terminal resize by forcing full redraws when terminal width or height changes ([#1844](https://github.com/badlogic/pi-mono/pull/1844) by [@ghoulr](https://github.com/ghoulr)).
- Fixed footer width truncation for wide Unicode text (session name, model, provider) to prevent TUI crashes from rendered lines exceeding terminal width ([#1833](https://github.com/badlogic/pi-mono/issues/1833)).
- Fixed Windows write preview background artifacts by normalizing CRLF content (`\r\n`) to LF for display rendering in tool output previews ([#1854](https://github.com/badlogic/pi-mono/issues/1854)).

## [0.56.1] - 2026-03-05

### Fixed

- Fixed extension alias fallback resolution to use ESM-aware resolution for `jiti` aliases in global installs ([#1821](https://github.com/badlogic/pi-mono/pull/1821) by [@Perlence](https://github.com/Perlence))
- Fixed markdown blockquote rendering to isolate blockquote styling from default text style, preventing style leakage.

## [0.56.0] - 2026-03-04

### New Features

- Added OpenCode Go provider support with `opencode-go` model defaults and `OPENCODE_API_KEY` environment variable support ([docs/providers.md](docs/providers.md), [#1757](https://github.com/badlogic/pi-mono/issues/1757)).
- Added `branchSummary.skipPrompt` setting to skip branch summarization prompts during tree navigation ([docs/settings.md](docs/settings.md), [#1792](https://github.com/badlogic/pi-mono/issues/1792)).
- Added `gemini-3.1-flash-lite-preview` fallback model availability for Google provider catalogs when upstream model metadata lags ([README.md](README.md), [#1785](https://github.com/badlogic/pi-mono/issues/1785)).

### Breaking Changes

- Changed scoped model thinking semantics. Scoped entries without an explicit `:<thinking>` suffix now inherit the current session thinking level when selected, instead of applying a startup-captured default.
- Moved Node OAuth runtime exports off the top-level `@mariozechner/pi-ai` entry. OAuth login and refresh must be imported from `@mariozechner/pi-ai/oauth` ([#1814](https://github.com/badlogic/pi-mono/issues/1814)).

### Added

- Added `branchSummary.skipPrompt` setting to skip the summary prompt when navigating branches ([#1792](https://github.com/badlogic/pi-mono/issues/1792)).
- Added OpenCode Go provider support with `opencode-go` model defaults and `OPENCODE_API_KEY` environment variable support ([#1757](https://github.com/badlogic/pi-mono/issues/1757)).
- Added `gemini-3.1-flash-lite-preview` fallback model availability in provider catalogs when upstream catalogs lag ([#1785](https://github.com/badlogic/pi-mono/issues/1785)).

### Changed

- Updated Antigravity Gemini 3.1 model metadata and request headers to match upstream behavior.

### Fixed

- Fixed IME hardware cursor positioning in the custom extension editor (`ctx.ui.editor()` / extension editor dialog) by propagating focus to the internal `Editor`, preventing the terminal cursor from getting stuck at the bottom-right during composition.
- Added OSC 133 semantic zone markers around rendered user messages to support terminal navigation between prompts in iTerm2, WezTerm, Kitty, Ghostty, and other compatible terminals ([#1805](https://github.com/badlogic/pi-mono/issues/1805)).
- Fixed markdown blockquotes dropping nested list content in the TUI renderer ([#1787](https://github.com/badlogic/pi-mono/issues/1787)).
- Fixed TUI width handling for regional indicator symbols to prevent wrap drift and stale characters during streaming ([#1783](https://github.com/badlogic/pi-mono/issues/1783)).
- Fixed Kitty CSI-u handling to ignore unsupported modifiers so modifier-only events do not insert printable characters ([#1807](https://github.com/badlogic/pi-mono/issues/1807)).
- Fixed single-line paste handling to insert text atomically and avoid repeated `@` autocomplete scans on large pastes ([#1812](https://github.com/badlogic/pi-mono/issues/1812)).
- Fixed extension loading with the new `@mariozechner/pi-ai/oauth` export path by aliasing the oauth subpath in the extension loader and development path mapping ([#1814](https://github.com/badlogic/pi-mono/issues/1814)).
- Fixed browser-safe provider loading regressions by preloading the Bedrock provider module in compiled Bun binaries and rebuilding binaries against fresh workspace dependencies ([#1814](https://github.com/badlogic/pi-mono/issues/1814)).
- Fixed GNU screen terminal detection by downgrading theme output to 256-color mode for `screen*` TERM values ([#1809](https://github.com/badlogic/pi-mono/issues/1809)).
- Fixed branch summarization queue handling so messages typed while summaries are generated are processed correctly ([#1803](https://github.com/badlogic/pi-mono/issues/1803)).
- Fixed compaction summary requests to avoid reasoning output for non-reasoning models ([#1793](https://github.com/badlogic/pi-mono/issues/1793)).
- Fixed overflow auto-compaction cascades so a single overflow does not trigger repeated compaction loops.
- Fixed `models.json` to allow provider-scoped custom model ids and model-level `baseUrl` overrides ([#1759](https://github.com/badlogic/pi-mono/issues/1759), [#1777](https://github.com/badlogic/pi-mono/issues/1777)).
- Fixed session selector display sanitization by stripping control characters from session display text ([#1747](https://github.com/badlogic/pi-mono/issues/1747)).
- Fixed Groq Qwen3 reasoning effort mapping for OpenAI-compatible models ([#1745](https://github.com/badlogic/pi-mono/issues/1745)).
- Fixed Bedrock `AWS_PROFILE` region resolution by honoring profile `region` values ([#1800](https://github.com/badlogic/pi-mono/issues/1800)).
- Fixed Gemini 3.1 thinking-level detection for `google` and `google-vertex` providers ([#1785](https://github.com/badlogic/pi-mono/issues/1785)).
- Fixed browser bundling compatibility for `@mariozechner/pi-ai` by removing Node-only side effects from default browser import paths ([#1814](https://github.com/badlogic/pi-mono/issues/1814)).
## [0.55.4] - 2026-03-02

### New Features

- Runtime tool registration now applies immediately in active sessions. Tools registered via `pi.registerTool()` after startup are available to `pi.getAllTools()` and the LLM without `/reload` ([docs/extensions.md](docs/extensions.md), [examples/extensions/dynamic-tools.ts](examples/extensions/dynamic-tools.ts), [#1720](https://github.com/badlogic/pi-mono/issues/1720)).
- Tool definitions can customize the default system prompt with `promptSnippet` (`Available tools`) and `promptGuidelines` (`Guidelines`) while the tool is active ([docs/extensions.md](docs/extensions.md), [#1720](https://github.com/badlogic/pi-mono/issues/1720)).
- Custom tool renderers can suppress transcript output without leaving extra spacing or empty transcript footprint in interactive rendering ([docs/extensions.md](docs/extensions.md), [#1719](https://github.com/badlogic/pi-mono/pull/1719)).

### Added

- Added optional `promptSnippet` to `ToolDefinition` for one-line entries in the default system prompt's `Available tools` section. Active extension tools appear there when registered and active ([#1237](https://github.com/badlogic/pi-mono/pull/1237) by [@semtexzv](https://github.com/semtexzv)).
- Added optional `promptGuidelines` to `ToolDefinition` so active tools can append tool-specific bullets to the default system prompt `Guidelines` section ([#1720](https://github.com/badlogic/pi-mono/issues/1720)).

### Fixed

- Fixed `pi.registerTool()` dynamic registration after session initialization. Tools registered in `session_start` and later handlers now refresh immediately, become active, and are visible to the LLM without `/reload` ([#1720](https://github.com/badlogic/pi-mono/issues/1720))
- Fixed session message persistence ordering by serializing `AgentSession` event processing, preventing `toolResult` entries from being written before their corresponding assistant tool-call messages when extension handlers are asynchronous ([#1717](https://github.com/badlogic/pi-mono/issues/1717))
- Fixed spacing artifacts when custom tool renderers intentionally suppress per-call transcript output, including extra blank rows in interactive streaming and non-zero transcript footprint for empty custom renders ([#1719](https://github.com/badlogic/pi-mono/pull/1719) by [@alasano](https://github.com/alasano))
- Fixed `session.prompt()` returning before retry completion by creating the retry promise synchronously at `agent_end` dispatch, which closes a race when earlier queued event handlers are async ([#1726](https://github.com/badlogic/pi-mono/pull/1726) by [@pasky](https://github.com/pasky))

## [0.55.3] - 2026-02-27

### Fixed

- Changed the default image paste keybinding on Windows to `alt+v` to avoid `ctrl+v` conflicts with terminal paste behavior ([#1682](https://github.com/badlogic/pi-mono/pull/1682) by [@mrexodia](https://github.com/mrexodia)).

## [0.55.2] - 2026-02-27

### New Features

- Extensions can dynamically remove custom providers via `pi.unregisterProvider(name)`, restoring any built-in models that were overridden, without requiring `/reload` ([docs](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/docs/custom-provider.md)).
- `pi.registerProvider()` now takes effect immediately when called outside the initial extension load phase (e.g. from a command handler), removing the need for `/reload` after late registrations.

### Added

- `pi.unregisterProvider(name)` removes a dynamically registered provider and its models from the registry without requiring `/reload`. Built-in models that were overridden by the provider are restored ([#1669](https://github.com/badlogic/pi-mono/pull/1669) by [@aliou](https://github.com/aliou)).

### Fixed

- `pi.registerProvider()` now takes effect immediately when called after the initial extension load phase (e.g. from a command handler). Previously the registration sat in a pending queue that was never flushed until the next `/reload` ([#1669](https://github.com/badlogic/pi-mono/pull/1669) by [@aliou](https://github.com/aliou)).
- Fixed duplicate session headers when forking from a point before any assistant message. `createBranchedSession` now defers file creation to `_persist()` when the branched path has no assistant message, matching the `newSession()` contract ([#1672](https://github.com/badlogic/pi-mono/pull/1672) by [@w-winter](https://github.com/w-winter)).
- Fixed SIGINT being delivered to pi while the process is suspended (e.g. via `ctrl+z`), which could corrupt terminal state on resume ([#1668](https://github.com/badlogic/pi-mono/pull/1668) by [@aliou](https://github.com/aliou)).
- Fixed Z.ai thinking control using wrong parameter name, causing thinking to always be enabled and wasting tokens/latency ([#1674](https://github.com/badlogic/pi-mono/pull/1674) by [@okuyam2y](https://github.com/okuyam2y))
- Fixed `redacted_thinking` blocks being silently dropped during Anthropic streaming, and related issues with interleaved-thinking beta headers and temperature being sent alongside extended thinking ([#1665](https://github.com/badlogic/pi-mono/pull/1665) by [@tctev](https://github.com/tctev))
- Fixed `(external, cli)` user-agent flag causing 401 errors on Anthropic setup-token endpoint ([#1677](https://github.com/badlogic/pi-mono/pull/1677) by [@LazerLance777](https://github.com/LazerLance777))
- Fixed crash when OpenAI-compatible provider returns a chunk with no `choices` array ([#1671](https://github.com/badlogic/pi-mono/issues/1671))

## [0.55.1] - 2026-02-26

### New Features

- Added offline startup mode via `--offline` (or `PI_OFFLINE`) to disable startup network operations, with startup network timeouts to avoid hangs in restricted or offline environments.
- Added `gemini-3.1-pro-preview` model support to the `google-gemini-cli` provider ([#1599](https://github.com/badlogic/pi-mono/pull/1599) by [@audichuang](https://github.com/audichuang)).

### Fixed

- Fixed offline startup hangs by adding offline startup behavior and network timeouts during managed tool setup ([#1631](https://github.com/badlogic/pi-mono/pull/1631) by [@mcollina](https://github.com/mcollina))
- Fixed Windows VT input initialization in ESM by loading koffi via createRequire, avoiding runtime and bundling issues in end-user environments ([#1627](https://github.com/badlogic/pi-mono/pull/1627) by [@kaste](https://github.com/kaste))
- Fixed managed `fd`/`rg` bootstrap on Windows in Git Bash by using `extract-zip` for `.zip` archives, searching extracted layouts more robustly, and isolating extraction temp directories to avoid concurrent download races ([#1348](https://github.com/badlogic/pi-mono/issues/1348))
- Fixed extension loading on Windows when resolving `@sinclair/typebox` aliases so subpath imports like `@sinclair/typebox/compiler` resolve correctly.
- Fixed adaptive thinking for Claude Sonnet 4.6 in Anthropic and Bedrock providers, and clamped unsupported `xhigh` effort values to supported levels ([#1548](https://github.com/badlogic/pi-mono/pull/1548) by [@tctev](https://github.com/tctev))
- Fixed Vertex ADC credential detection race by avoiding caching a false negative during async import initialization ([#1550](https://github.com/badlogic/pi-mono/pull/1550) by [@jeremiahgaylord-web](https://github.com/jeremiahgaylord-web))
- Fixed subagent extension example to resolve user agents from the configured agent directory instead of hardcoded paths ([#1559](https://github.com/badlogic/pi-mono/pull/1559) by [@tianshuwang](https://github.com/tianshuwang))

## [0.55.0] - 2026-02-24

### Breaking Changes

- Resource precedence for extensions, skills, prompts, themes, and slash-command name collisions is now project-first (`cwd/.pi`) before user-global (`~/.pi/agent`). If you relied on global resources overriding project resources with the same names, rename or reorder your resources.
- Extension registration conflicts no longer unload the entire later extension. All extensions stay loaded, and conflicting command/tool/flag names are resolved by first registration in load order.

## [0.54.2] - 2026-02-23

### Fixed

- Fixed `.pi` folder being created unnecessarily when only reading settings. The folder is now only created when writing project-specific settings.
- Fixed extension-driven runtime theme changes to persist in settings so `/settings` reflects the active `currentTheme` after `ctx.ui.setTheme(...)` ([#1483](https://github.com/badlogic/pi-mono/pull/1483) by [@ferologics](https://github.com/ferologics))
- Fixed interactive mode freezes during large streaming `write` tool calls by using incremental syntax highlighting while partial arguments stream, with a final full re-highlight after tool-call arguments complete.

## [0.54.1] - 2026-02-22

### Fixed

- Externalized koffi from bun binary builds, reducing archive sizes by ~15MB per platform (e.g. darwin-arm64: 43MB -> 28MB). Koffi's Windows-only `.node` file is now shipped alongside the Windows binary only.

## [0.54.0] - 2026-02-19

### Added

- Added default skill auto-discovery for `.agents/skills` locations. Pi now discovers project skills from `.agents/skills` in `cwd` and ancestor directories (up to git repo root, or filesystem root when not in a repo), and global skills from `~/.agents/skills`, in addition to existing `.pi` skill paths.

## [0.53.1] - 2026-02-19

### Changed

- Added Gemini 3.1 model catalog entries for all built-in providers that currently expose it: `google`, `google-vertex`, `opencode`, `openrouter`, and `vercel-ai-gateway`.
- Added Claude Opus 4.6 Thinking to the `google-antigravity` model catalog.

## [0.53.0] - 2026-02-17

### Breaking Changes

- `SettingsManager` persistence semantics changed for SDK consumers. Setters now update in-memory state immediately and queue disk writes. Code that requires durable on-disk settings must call `await settingsManager.flush()`.
- `AuthStorage` constructor is no longer public. Use static factories (`AuthStorage.create(...)`, `AuthStorage.fromStorage(...)`, `AuthStorage.inMemory(...)`). This breaks code that used `new AuthStorage(...)` directly.

### Added

- Added `SettingsManager.drainErrors()` for caller-controlled settings I/O error handling without manager-side console output.
- Added auth storage backends (`FileAuthStorageBackend`, `InMemoryAuthStorageBackend`) and `AuthStorage.fromStorage(...)` for storage-first auth persistence wiring.
- Added Anthropic `claude-sonnet-4-6` model fallback entry to generated model definitions.

### Changed

- `SettingsManager` now uses scoped storage abstraction with per-scope locked read/merge/write persistence for global and project settings.

### Fixed

- Fixed project settings persistence to preserve unrelated external edits via merge-on-write, while still applying in-memory changes for modified keys.
- Fixed auth credential persistence to preserve unrelated external edits to `auth.json` via locked read/merge/write updates.
- Fixed auth load/persist error surfacing by buffering errors and exposing them via `AuthStorage.drainErrors()`.

## [0.52.12] - 2026-02-13

### Added

- Added `transport` setting (`"sse"`, `"websocket"`, `"auto"`) to `/settings` and `settings.json` for providers that support multiple transports (currently `openai-codex` via OpenAI Codex Responses).

### Changed

- Interactive mode now applies transport changes immediately to the active agent session.
- Settings migration now maps legacy `websockets: boolean` to the new `transport` setting.

## [0.52.11] - 2026-02-13

### Added

- Added MiniMax M2.5 model entries for `minimax`, `minimax-cn`, `openrouter`, and `vercel-ai-gateway` providers, plus `minimax-m2.5-free` for `opencode`.

## [0.52.10] - 2026-02-12

### New Features

- Extension terminal input interception via `terminal_input`, allowing extensions to consume or transform raw input before normal TUI handling. See [docs/extensions.md](docs/extensions.md).
- Expanded CLI model selection: `--model` now supports `provider/id`, fuzzy matching, and `:<thinking>` suffixes. See [README.md](README.md) and [docs/models.md](docs/models.md).
- Safer package source handling with stricter git source parsing and improved local path normalization. See [docs/packages.md](docs/packages.md).
- New built-in model definition `gpt-5.3-codex-spark` for OpenAI and OpenAI Codex providers.
- Improved OpenAI stream robustness for malformed trailing tool-call JSON in partial chunks.
- Added built-in GLM-5 model support via z.ai and OpenRouter provider catalogs.

### Breaking Changes

- `ContextUsage.tokens` and `ContextUsage.percent` are now `number | null`. After compaction, context token count is unknown until the next LLM response, so these fields return `null`. Extensions that read `ContextUsage` must handle the `null` case. Removed `usageTokens`, `trailingTokens`, and `lastUsageIndex` fields from `ContextUsage` (implementation details that should not have been public) ([#1382](https://github.com/badlogic/pi-mono/pull/1382) by [@ferologics](https://github.com/ferologics))
- Git source parsing is now strict without `git:` prefix: only protocol URLs are treated as git (`https://`, `http://`, `ssh://`, `git://`). Shorthand sources like `github.com/org/repo` and `git@github.com:org/repo` now require the `git:` prefix. ([#1426](https://github.com/badlogic/pi-mono/issues/1426))

### Added

- Added extension event forwarding for message and tool execution lifecycles (`message_start`, `message_update`, `message_end`, `tool_execution_start`, `tool_execution_update`, `tool_execution_end`) ([#1375](https://github.com/badlogic/pi-mono/pull/1375) by [@sumeet](https://github.com/sumeet))
- Added `terminal_input` extension event to intercept, consume, or transform raw terminal input before normal TUI handling.
- Added `gpt-5.3-codex-spark` model definition for OpenAI and OpenAI Codex providers (research preview).

### Changed

- Routed GitHub Copilot Claude 4.x models through Anthropic Messages API, with updated Copilot header handling for Claude model requests.

### Fixed

- Fixed context usage percentage in footer showing stale pre-compaction values. After compaction the footer now shows `?/200k` until the next LLM response provides accurate usage ([#1382](https://github.com/badlogic/pi-mono/pull/1382) by [@ferologics](https://github.com/ferologics))
- Fixed `_checkCompaction()` using the first compaction entry instead of the latest, which could cause incorrect overflow detection with multiple compactions ([#1382](https://github.com/badlogic/pi-mono/pull/1382) by [@ferologics](https://github.com/ferologics))
- `--model` now works without `--provider`, supports `provider/id` syntax, fuzzy matching, and `:<thinking>` suffix (e.g., `--model sonnet:high`, `--model openai/gpt-4o`) ([#1350](https://github.com/badlogic/pi-mono/pull/1350) by [@mitsuhiko](https://github.com/mitsuhiko))
- Fixed local package path normalization for extension sources while tightening git source parsing rules ([#1426](https://github.com/badlogic/pi-mono/issues/1426))
- Fixed extension terminal input listeners not being cleared during session resets, which could leave stale handlers active.
- Fixed Termux bootstrap package name for `fd` installation ([#1433](https://github.com/badlogic/pi-mono/pull/1433))
- Fixed `@` file autocomplete fuzzy matching to prioritize path-prefix and segment matches for nested paths ([#1423](https://github.com/badlogic/pi-mono/issues/1423))
- Fixed OpenAI streaming tool-call parsing to tolerate malformed trailing JSON in partial chunks ([#1424](https://github.com/badlogic/pi-mono/issues/1424))

## [0.52.9] - 2026-02-08

### New Features

- Extensions can trigger a full runtime reload via `ctx.reload()`, useful for hot-reloading configuration or restarting the agent. See [docs/extensions.md](docs/extensions.md) and the [`reload-runtime` example](examples/extensions/reload-runtime.ts) ([#1371](https://github.com/badlogic/pi-mono/issues/1371))
- Short CLI disable aliases: `-ne` (`--no-extensions`), `-ns` (`--no-skills`), and `-np` (`--no-prompt-templates`) for faster interactive usage and scripting.
- `/export` HTML now includes collapsible tool input schemas (parameter names, types, and descriptions), improving session review and sharing workflows ([#1416](https://github.com/badlogic/pi-mono/pull/1416) by [@marchellodev](https://github.com/marchellodev)).
- `pi.getAllTools()` now exposes tool parameters in addition to name and description, enabling richer extension integrations ([#1416](https://github.com/badlogic/pi-mono/pull/1416) by [@marchellodev](https://github.com/marchellodev)).

### Added

- Added `ctx.reload()` to the extension API for programmatic runtime reload ([#1371](https://github.com/badlogic/pi-mono/issues/1371))
- Added short aliases for disable flags: `-ne` for `--no-extensions`, `-ns` for `--no-skills`, `-np` for `--no-prompt-templates`
- `/export` HTML now includes tool input schema (parameter names, types, descriptions) in a collapsible section under each tool ([#1416](https://github.com/badlogic/pi-mono/pull/1416) by [@marchellodev](https://github.com/marchellodev))
- `pi.getAllTools()` now returns tool parameters in addition to name and description ([#1416](https://github.com/badlogic/pi-mono/pull/1416) by [@marchellodev](https://github.com/marchellodev))

### Fixed

- Fixed extension source parsing so dot-prefixed local paths (for example `.pi/extensions/foo.ts`) are treated as local paths instead of git URLs
- Fixed fd/rg download failing on Windows due to `unzip` not being available; now uses `tar` for both `.tar.gz` and `.zip` extraction, with proper error reporting ([#1348](https://github.com/badlogic/pi-mono/issues/1348))
- Fixed RPC mode documentation incorrectly stating `ctx.hasUI` is `false`; it is `true` because dialog and fire-and-forget UI methods work via the RPC sub-protocol. Also documented missing unsupported/degraded methods (`pasteToEditor`, `getAllThemes`, `getTheme`, `setTheme`) ([#1411](https://github.com/badlogic/pi-mono/pull/1411) by [@aliou](https://github.com/aliou))
- Fixed `rg` not available in bash tool by downloading it at startup alongside `fd` ([#1348](https://github.com/badlogic/pi-mono/issues/1348))
- Fixed `custom-compaction` example to use `ModelRegistry` ([#1387](https://github.com/badlogic/pi-mono/issues/1387))
- Google providers now support full JSON Schema in tool declarations (anyOf, oneOf, const, etc.) ([#1398](https://github.com/badlogic/pi-mono/issues/1398) by [@jarib](https://github.com/jarib))
- Reverted incorrect Antigravity model change: `claude-opus-4-6-thinking` back to `claude-opus-4-5-thinking` (model does not exist on Antigravity endpoint)
- Updated the Antigravity system instruction to a more compact version for Google Gemini CLI compatibility
- Corrected opencode context windows for Claude Sonnet 4 and 4.5 ([#1383](https://github.com/badlogic/pi-mono/issues/1383))
- Fixed subagent example unknown-agent errors to include available agent names ([#1414](https://github.com/badlogic/pi-mono/pull/1414) by [@dnouri](https://github.com/dnouri))

## [0.52.8] - 2026-02-07

### New Features

- Emacs-style kill ring (`ctrl+k`/`ctrl+y`/`alt+y`) and undo (`ctrl+z`) in the editor input ([#1373](https://github.com/badlogic/pi-mono/pull/1373) by [@Perlence](https://github.com/Perlence))
- OpenRouter `auto` model alias (`openrouter:auto`) for automatic model routing ([#1361](https://github.com/badlogic/pi-mono/pull/1361) by [@yogasanas](https://github.com/yogasanas))
- Extensions can programmatically paste content into the editor via `pasteToEditor` in the extension UI context. See [docs/extensions.md](docs/extensions.md) ([#1351](https://github.com/badlogic/pi-mono/pull/1351) by [@kaofelix](https://github.com/kaofelix))
- `pi <package> --help` and invalid subcommands now show helpful output instead of failing silently ([#1347](https://github.com/badlogic/pi-mono/pull/1347) by [@ferologics](https://github.com/ferologics))

### Added

- Added `pasteToEditor` to extension UI context for programmatic editor paste ([#1351](https://github.com/badlogic/pi-mono/pull/1351) by [@kaofelix](https://github.com/kaofelix))
- Added package subcommand help and friendly error messages for invalid commands ([#1347](https://github.com/badlogic/pi-mono/pull/1347) by [@ferologics](https://github.com/ferologics))
- Added OpenRouter `auto` model alias for automatic model routing ([#1361](https://github.com/badlogic/pi-mono/pull/1361) by [@yogasanas](https://github.com/yogasanas))
- Added kill ring (ctrl+k/ctrl+y/alt+y) and undo (ctrl+z) support to the editor input ([#1373](https://github.com/badlogic/pi-mono/pull/1373) by [@Perlence](https://github.com/Perlence))

### Changed

- Replaced Claude Opus 4.5 with Opus 4.6 as default model ([#1345](https://github.com/badlogic/pi-mono/pull/1345) by [@calvin-hpnet](https://github.com/calvin-hpnet))

### Fixed

- Fixed temporary git package caches (`-e <git-url>`) to refresh on cache hits for unpinned sources, including detached/no-upstream checkouts
- Fixed aborting retries when an extension customizes the editor ([#1364](https://github.com/badlogic/pi-mono/pull/1364) by [@Perlence](https://github.com/Perlence))
- Fixed autocomplete not propagating to custom editors created by extensions ([#1372](https://github.com/badlogic/pi-mono/pull/1372) by [@Perlence](https://github.com/Perlence))
- Fixed extension shutdown to use clean TUI shutdown path, preventing orphaned processes

## [0.52.7] - 2026-02-06

### New Features

- Per-model overrides in `models.json` via `modelOverrides`, allowing customization of built-in provider models without replacing provider model lists. See [docs/models.md#per-model-overrides](docs/models.md#per-model-overrides).
- `models.json` provider `models` now merge with built-in models by `id`, so custom models can be added or replace matching built-ins without full provider replacement. See [docs/models.md#overriding-built-in-providers](docs/models.md#overriding-built-in-providers).
- Bedrock proxy support for unauthenticated endpoints via `AWS_BEDROCK_SKIP_AUTH` and `AWS_BEDROCK_FORCE_HTTP1`. See [docs/providers.md](docs/providers.md).

### Breaking Changes

- Changed `models.json` provider `models` behavior from full replacement to merge-by-id with built-in models. Built-in models are now kept by default, and custom models upsert by `id`.

### Added

- Added `modelOverrides` in `models.json` to customize individual built-in models per provider without full provider replacement ([#1332](https://github.com/badlogic/pi-mono/pull/1332) by [@charles-cooper](https://github.com/charles-cooper))
- Added `AWS_BEDROCK_SKIP_AUTH` and `AWS_BEDROCK_FORCE_HTTP1` environment variables for connecting to unauthenticated Bedrock proxies ([#1320](https://github.com/badlogic/pi-mono/pull/1320) by [@virtuald](https://github.com/virtuald))

### Fixed

- Fixed extra spacing between thinking-only assistant content and subsequent tool execution blocks when assistant messages contain no text
- Fixed queued steering/follow-up/custom messages remaining stuck after threshold auto-compaction by resuming the agent loop when Agent-level queues still contain pending messages ([#1312](https://github.com/badlogic/pi-mono/pull/1312) by [@ferologics](https://github.com/ferologics))
- Fixed `tool_result` extension handlers to chain result patches across handlers instead of last-handler-wins behavior ([#1280](https://github.com/badlogic/pi-mono/issues/1280))
- Fixed compromised auth lock files being handled gracefully instead of crashing auth storage initialization ([#1322](https://github.com/badlogic/pi-mono/issues/1322))
- Fixed Bedrock adaptive thinking handling for Claude Opus 4.6 with interleaved thinking beta responses ([#1323](https://github.com/badlogic/pi-mono/pull/1323) by [@markusylisiurunen](https://github.com/markusylisiurunen))
- Fixed OpenAI Responses API requests to use `store: false` by default to avoid server-side history logging ([#1308](https://github.com/badlogic/pi-mono/issues/1308))
- Fixed interactive mode startup by initializing autocomplete after resources are loaded ([#1328](https://github.com/badlogic/pi-mono/issues/1328))
- Fixed `modelOverrides` merge behavior for nested objects and documented usage details ([#1062](https://github.com/badlogic/pi-mono/issues/1062))

## [0.52.6] - 2026-02-05

### Breaking Changes

- Removed `/exit` command handling. Use `/quit` to exit ([#1303](https://github.com/badlogic/pi-mono/issues/1303))

### Fixed

- Fixed `/quit` being shadowed by fuzzy slash command autocomplete matches from skills by adding `/quit` to built-in command autocomplete ([#1303](https://github.com/badlogic/pi-mono/issues/1303))
- Fixed local package source parsing and settings normalization regression that misclassified relative paths as git URLs and prevented globally installed local packages from loading after restart ([#1304](https://github.com/badlogic/pi-mono/issues/1304))

## [0.52.5] - 2026-02-05

### Fixed

- Fixed thinking level capability detection so Anthropic Opus 4.6 models expose `xhigh` in selectors and cycling

## [0.52.4] - 2026-02-05

### Fixed

- Fixed extensions setting not respecting `package.json` `pi.extensions` manifest when directory is specified directly ([#1302](https://github.com/badlogic/pi-mono/pull/1302) by [@hjanuschka](https://github.com/hjanuschka))

## [0.52.3] - 2026-02-05

### Fixed

- Fixed git package parsing fallback for unknown hosts so enterprise git sources like `git:github.tools.sap/org/repo` are treated as git packages instead of local paths
- Fixed git package `@ref` parsing for shorthand, HTTPS, and SSH source formats, including branch refs with slashes
- Fixed Bedrock default model ID from `us.anthropic.claude-opus-4-6-v1:0` to `us.anthropic.claude-opus-4-6-v1`
- Fixed Bedrock Opus 4.6 model metadata (IDs, cache pricing) and added missing EU profile
- Fixed Claude Opus 4.6 context window metadata to 200000 for Anthropic and OpenCode providers

## [0.52.2] - 2026-02-05

### Changed

- Updated default model for `anthropic` provider to `claude-opus-4-6`
- Updated default model for `openai-codex` provider to `gpt-5.3-codex`
- Updated default model for `amazon-bedrock` provider to `us.anthropic.claude-opus-4-6-v1:0`
- Updated default model for `vercel-ai-gateway` provider to `anthropic/claude-opus-4-6`
- Updated default model for `opencode` provider to `claude-opus-4-6`

## [0.52.1] - 2026-02-05

## [0.52.0] - 2026-02-05

### New Features

- Claude Opus 4.6 model support.
- GPT-5.3 Codex model support (OpenAI Codex provider only).
- SSH URL support for git packages. See [docs/packages.md](docs/packages.md).
- `auth.json` API keys now support shell command resolution (`!command`) and environment variable lookup. See [docs/providers.md](docs/providers.md).
- Model selectors now display the selected model name.

### Added

- API keys in `auth.json` now support shell command resolution (`!command`) and environment variable lookup, matching the behavior in `models.json`
- Added `minimal-mode.ts` example extension demonstrating how to override built-in tool rendering for a minimal display mode
- Added Claude Opus 4.6 model to the model catalog
- Added GPT-5.3 Codex model to the model catalog (OpenAI Codex provider only)
- Added SSH URL support for git packages ([#1287](https://github.com/badlogic/pi-mono/pull/1287) by [@markusn](https://github.com/markusn))
- Model selectors now display the selected model name ([#1275](https://github.com/badlogic/pi-mono/pull/1275) by [@haoqixu](https://github.com/haoqixu))

### Fixed

- Fixed HTML export losing indentation in ANSI-rendered tool output (e.g. JSON code blocks in custom tool results) ([#1269](https://github.com/badlogic/pi-mono/pull/1269) by [@aliou](https://github.com/aliou))
- Fixed images being silently dropped when `prompt()` is called with both `images` and `streamingBehavior` during streaming. `steer()`, `followUp()`, and the corresponding RPC commands now accept optional images. ([#1271](https://github.com/badlogic/pi-mono/pull/1271) by [@aliou](https://github.com/aliou))
- CLI `--help`, `--version`, `--list-models`, and `--export` now exit even if extensions keep the event loop alive ([#1285](https://github.com/badlogic/pi-mono/pull/1285) by [@ferologics](https://github.com/ferologics))
- Fixed crash when models send malformed tool arguments (objects instead of strings) ([#1259](https://github.com/badlogic/pi-mono/issues/1259))
- Fixed custom message expand state not being respected ([#1258](https://github.com/badlogic/pi-mono/pull/1258) by [@Gurpartap](https://github.com/Gurpartap))
- Fixed skill loader to respect .gitignore, .ignore, and .fdignore when scanning directories

## [0.51.6] - 2026-02-04

### New Features

- Configurable resume keybinding action for opening the session resume selector. See [docs/keybindings.md](docs/keybindings.md). ([#1249](https://github.com/badlogic/pi-mono/pull/1249) by [@juanibiapina](https://github.com/juanibiapina))

### Added

- Added `resume` as a configurable keybinding action, allowing users to bind a key to open the session resume selector (like `newSession`, `tree`, and `fork`) ([#1249](https://github.com/badlogic/pi-mono/pull/1249) by [@juanibiapina](https://github.com/juanibiapina))

### Changed

- Slash command menu now triggers on the first line even when other lines have content, allowing commands to be prepended to existing text ([#1227](https://github.com/badlogic/pi-mono/pull/1227) by [@aliou](https://github.com/aliou))

### Fixed

- Ignored unknown skill frontmatter fields when loading skills
- Fixed `/reload` not picking up changes in global settings.json ([#1241](https://github.com/badlogic/pi-mono/issues/1241))
- Fixed forked sessions to persist the user message after forking
- Fixed forked sessions to write to new session files instead of the parent ([#1242](https://github.com/badlogic/pi-mono/issues/1242))
- Fixed local package removal to normalize paths before comparison ([#1243](https://github.com/badlogic/pi-mono/issues/1243))
- Fixed OpenAI Codex Responses provider to respect configured baseUrl ([#1244](https://github.com/badlogic/pi-mono/issues/1244))
- Fixed `/settings` crashing in narrow terminals by handling small widths in the settings list ([#1246](https://github.com/badlogic/pi-mono/pull/1246) by [@haoqixu](https://github.com/haoqixu))
- Fixed Unix bash detection to fall back to PATH lookup when `/bin/bash` is unavailable, including Termux setups ([#1230](https://github.com/badlogic/pi-mono/pull/1230) by [@VaclavSynacek](https://github.com/VaclavSynacek))

## [0.51.5] - 2026-02-04

### Changed

- Changed Bedrock model generation to drop legacy workarounds now handled upstream ([#1239](https://github.com/badlogic/pi-mono/pull/1239) by [@unexge](https://github.com/unexge))

### Fixed

- Fixed Windows package installs regression by using shell execution instead of `.cmd` resolution ([#1220](https://github.com/badlogic/pi-mono/issues/1220))

## [0.51.4] - 2026-02-03

### New Features

- Share URLs now default to pi.dev, graciously donated by exe.dev.

### Changed

- Share URLs now use pi.dev by default while pi.dev and buildwithpi.ai continue to work.

### Fixed

- Fixed input scrolling to avoid splitting emoji sequences ([#1228](https://github.com/badlogic/pi-mono/pull/1228) by [@haoqixu](https://github.com/haoqixu))

## [0.51.3] - 2026-02-03

### New Features

- Command discovery for extensions via `ExtensionAPI.getCommands()`, with `commands.ts` example for invocation patterns. See [docs/extensions.md#pigetcommands](docs/extensions.md#pigetcommands) and [examples/extensions/commands.ts](examples/extensions/commands.ts).
- Local path support for `pi install` and `pi remove`, with relative path resolution against the settings file. See [docs/packages.md#local-paths](docs/packages.md#local-paths).

### Breaking Changes

- RPC `get_commands` response and `SlashCommandSource` type: renamed `"template"` to `"prompt"` for consistency with the rest of the codebase

### Added

- Added `ExtensionAPI.getCommands()` to let extensions list available slash commands (extensions, prompt templates, skills) for invocation via `prompt` ([#1210](https://github.com/badlogic/pi-mono/pull/1210) by [@w-winter](https://github.com/w-winter))
- Added `commands.ts` example extension and exported `SlashCommandInfo` types for command discovery integrations ([#1210](https://github.com/badlogic/pi-mono/pull/1210) by [@w-winter](https://github.com/w-winter))
- Added local path support for `pi install` and `pi remove` with relative paths stored against the target settings file ([#1216](https://github.com/badlogic/pi-mono/issues/1216))

### Fixed

- Fixed default thinking level persistence so settings-derived defaults are saved and restored correctly
- Fixed Windows package installs by resolving `npm.cmd` when `npm` is not directly executable ([#1220](https://github.com/badlogic/pi-mono/issues/1220))
- Fixed xhigh thinking level support check to accept gpt-5.2 model IDs ([#1209](https://github.com/badlogic/pi-mono/issues/1209))

## [0.51.2] - 2026-02-03

### New Features

- Extension tool output expansion controls via ExtensionUIContext getToolsExpanded and setToolsExpanded. See [docs/extensions.md](docs/extensions.md) and [docs/rpc.md](docs/rpc.md).

### Added

- Added ExtensionUIContext getToolsExpanded and setToolsExpanded for controlling tool output expansion ([#1199](https://github.com/badlogic/pi-mono/pull/1199) by [@academo](https://github.com/academo))
- Added install method detection to show package manager specific update instructions ([#1203](https://github.com/badlogic/pi-mono/pull/1203) by [@Itsnotaka](https://github.com/Itsnotaka))

### Fixed

- Fixed Kitty key release events leaking to parent shell over slow SSH connections by draining stdin for up to 1s on exit ([#1204](https://github.com/badlogic/pi-mono/issues/1204))
- Fixed legacy newline handling in the editor to preserve previous newline behavior
- Fixed @ autocomplete to include hidden paths
- Fixed submit fallback to honor configured keybindings
- Fixed extension commands conflicting with built-in commands by skipping them ([#1196](https://github.com/badlogic/pi-mono/pull/1196) by [@haoqixu](https://github.com/haoqixu))
- Fixed @-prefixed tool paths failing to resolve by stripping the prefix ([#1206](https://github.com/badlogic/pi-mono/issues/1206))
- Fixed install method detection to avoid stale cached results

## [0.51.1] - 2026-02-02

### New Features

- **Extension API switchSession**: Extensions can now programmatically switch sessions via `ctx.switchSession(sessionPath)`. See [docs/extensions.md](docs/extensions.md). ([#1187](https://github.com/badlogic/pi-mono/issues/1187))
- **Clear on shrink setting**: New `terminal.clearOnShrink` setting keeps the editor and footer pinned to the bottom of the terminal when content shrinks. May cause some flicker due to redraws. Disabled by default. Enable via `/settings` or `PI_CLEAR_ON_SHRINK=1` env var.

### Fixed

- Fixed scoped models not finding valid credentials after logout ([#1194](https://github.com/badlogic/pi-mono/pull/1194) by [@terrorobe](https://github.com/terrorobe))
- Fixed Ctrl+D exit closing the parent SSH session due to stdin buffer race condition ([#1185](https://github.com/badlogic/pi-mono/issues/1185))
- Fixed emoji cursor positioning in editor input ([#1183](https://github.com/badlogic/pi-mono/pull/1183) by [@haoqixu](https://github.com/haoqixu))

## [0.51.0] - 2026-02-01

### Breaking Changes

- **Extension tool signature change**: `ToolDefinition.execute` now uses `(toolCallId, params, signal, onUpdate, ctx)` parameter order to match `AgentTool.execute`. Previously it was `(toolCallId, params, onUpdate, ctx, signal)`. This makes wrapping built-in tools trivial since the first four parameters now align. Update your extensions by swapping the `signal` and `onUpdate` parameters:
  ```ts
  // Before
  async execute(toolCallId, params, onUpdate, ctx, signal) { ... }

  // After
  async execute(toolCallId, params, signal, onUpdate, ctx) { ... }
  ```

### New Features

- **Android/Termux support**: Pi now runs on Android via Termux. Install with:
  ```bash
  pkg install nodejs termux-api git
  npm install -g @mariozechner/pi-coding-agent
  mkdir -p ~/.pi/agent
  echo "You are running on Android in Termux." > ~/.pi/agent/AGENTS.md
  ```
  Clipboard operations fall back gracefully when `termux-api` is unavailable. ([#1164](https://github.com/badlogic/pi-mono/issues/1164))
- **Bash spawn hook**: Extensions can now intercept and modify bash commands before execution via `pi.setBashSpawnHook()`. Adjust the command string, working directory, or environment variables. See [docs/extensions.md](docs/extensions.md). ([#1160](https://github.com/badlogic/pi-mono/pull/1160) by [@mitsuhiko](https://github.com/mitsuhiko))
- **Linux ARM64 musl support**: Pi now runs on Alpine Linux ARM64 (linux-arm64-musl) via updated clipboard dependency.
- **Nix/Guix support**: `PI_PACKAGE_DIR` environment variable overrides the package path for content-addressed package managers where store paths tokenize poorly. See [README.md#environment-variables](README.md#environment-variables). ([#1153](https://github.com/badlogic/pi-mono/pull/1153) by [@odysseus0](https://github.com/odysseus0))
- **Named session filter**: `/resume` picker now supports filtering to show only named sessions via Ctrl+N. Configurable via `toggleSessionNamedFilter` keybinding. See [docs/keybindings.md](docs/keybindings.md). ([#1128](https://github.com/badlogic/pi-mono/pull/1128) by [@w-winter](https://github.com/w-winter))
- **Typed tool call events**: Extension developers can narrow `ToolCallEvent` types using `isToolCallEventType()` for better TypeScript support. See [docs/extensions.md#tool-call-events](docs/extensions.md#tool-call-events). ([#1147](https://github.com/badlogic/pi-mono/pull/1147) by [@giuseppeg](https://github.com/giuseppeg))
- **Extension UI Protocol**: Full RPC documentation and examples for extension dialogs and notifications, enabling headless clients to support interactive extensions. See [docs/rpc.md#extension-ui-protocol](docs/rpc.md#extension-ui-protocol). ([#1144](https://github.com/badlogic/pi-mono/pull/1144) by [@aliou](https://github.com/aliou))

### Added

- Added Linux ARM64 musl (Alpine Linux) support via clipboard dependency update
- Added Android/Termux support with graceful clipboard fallback ([#1164](https://github.com/badlogic/pi-mono/issues/1164))
- Added bash tool spawn hook support for adjusting command, cwd, and env before execution ([#1160](https://github.com/badlogic/pi-mono/pull/1160) by [@mitsuhiko](https://github.com/mitsuhiko))
- Added typed `ToolCallEvent.input` per tool with `isToolCallEventType()` type guard for narrowing built-in tool events ([#1147](https://github.com/badlogic/pi-mono/pull/1147) by [@giuseppeg](https://github.com/giuseppeg))
- Exported `discoverAndLoadExtensions` from package to enable extension testing without a local repo clone ([#1148](https://github.com/badlogic/pi-mono/issues/1148))
- Added Extension UI Protocol documentation to RPC docs covering all request/response types for extension dialogs and notifications ([#1144](https://github.com/badlogic/pi-mono/pull/1144) by [@aliou](https://github.com/aliou))
- Added `rpc-demo.ts` example extension exercising all RPC-supported extension UI methods ([#1144](https://github.com/badlogic/pi-mono/pull/1144) by [@aliou](https://github.com/aliou))
- Added `rpc-extension-ui.ts` TUI example client demonstrating the extension UI protocol with interactive dialogs ([#1144](https://github.com/badlogic/pi-mono/pull/1144) by [@aliou](https://github.com/aliou))
- Added `PI_PACKAGE_DIR` environment variable to override package path for content-addressed package managers (Nix, Guix) where store paths tokenize poorly ([#1153](https://github.com/badlogic/pi-mono/pull/1153) by [@odysseus0](https://github.com/odysseus0))
- `/resume` session picker now supports named-only filter toggle (default Ctrl+N, configurable via `toggleSessionNamedFilter`) to show only named sessions ([#1128](https://github.com/badlogic/pi-mono/pull/1128) by [@w-winter](https://github.com/w-winter))

### Fixed

- Fixed `pi update` not updating npm/git packages when called without arguments ([#1151](https://github.com/badlogic/pi-mono/issues/1151))
- Fixed `models.json` validation requiring fields documented as optional. Model definitions now only require `id`; all other fields (`name`, `reasoning`, `input`, `cost`, `contextWindow`, `maxTokens`) have sensible defaults. ([#1146](https://github.com/badlogic/pi-mono/issues/1146))
- Fixed models resolving relative paths in skill files from cwd instead of skill directory by adding explicit guidance to skills preamble ([#1136](https://github.com/badlogic/pi-mono/issues/1136))
- Fixed tree selector losing focus state when navigating entries ([#1142](https://github.com/badlogic/pi-mono/pull/1142) by [@Perlence](https://github.com/Perlence))
- Fixed `cacheRetention` option not being passed through in `buildBaseOptions` ([#1154](https://github.com/badlogic/pi-mono/issues/1154))
- Fixed OAuth login/refresh not using HTTP proxy settings (`HTTP_PROXY`, `HTTPS_PROXY` env vars) ([#1132](https://github.com/badlogic/pi-mono/issues/1132))
- Fixed `pi update <source>` installing packages locally when the source is only registered globally ([#1163](https://github.com/badlogic/pi-mono/pull/1163) by [@aliou](https://github.com/aliou))
- Fixed tree navigation with summarization overwriting editor content typed during the summarization wait ([#1169](https://github.com/badlogic/pi-mono/pull/1169) by [@aliou](https://github.com/aliou))

## [0.50.9] - 2026-02-01

### Added

- Added `titlebar-spinner.ts` example extension that shows a braille spinner animation in the terminal title while the agent is working.
- Added `PI_AI_ANTIGRAVITY_VERSION` environment variable documentation to help text ([#1129](https://github.com/badlogic/pi-mono/issues/1129))
- Added `cacheRetention` stream option with provider-specific mappings for prompt cache controls, defaulting to short retention ([#1134](https://github.com/badlogic/pi-mono/issues/1134))

## [0.50.8] - 2026-02-01

### Added

- Added `newSession`, `tree`, and `fork` keybinding actions for `/new`, `/tree`, and `/fork` commands. All unbound by default. ([#1114](https://github.com/badlogic/pi-mono/pull/1114) by [@juanibiapina](https://github.com/juanibiapina))
- Added `retry.maxDelayMs` setting to cap maximum server-requested retry delay. When a provider requests a longer delay (e.g., Google's "quota will reset after 5h"), the request fails immediately with an informative error instead of waiting silently. Default: 60000ms (60 seconds). ([#1123](https://github.com/badlogic/pi-mono/issues/1123))
- `/resume` session picker: new "Threaded" sort mode (now default) displays sessions in a tree structure based on fork relationships. Compact one-line format with message count and age on the right. ([#1124](https://github.com/badlogic/pi-mono/pull/1124) by [@pasky](https://github.com/pasky))
- Added Qwen CLI OAuth provider extension example. ([#940](https://github.com/badlogic/pi-mono/pull/940) by [@4h9fbZ](https://github.com/4h9fbZ))
- Added OAuth `modifyModels` hook support for extension-registered providers at registration time. ([#940](https://github.com/badlogic/pi-mono/pull/940) by [@4h9fbZ](https://github.com/4h9fbZ))
- Added Qwen thinking format support for OpenAI-compatible completions via `enable_thinking`. ([#940](https://github.com/badlogic/pi-mono/pull/940) by [@4h9fbZ](https://github.com/4h9fbZ))
- Added sticky column tracking for vertical cursor navigation so the editor restores the preferred column when moving across short lines. ([#1120](https://github.com/badlogic/pi-mono/pull/1120) by [@Perlence](https://github.com/Perlence))
- Added `resources_discover` extension hook to supply additional skills, prompts, and themes on startup and reload.

### Fixed

- Fixed `switchSession()` appending spurious `thinking_level_change` entry to session log on resume. `setThinkingLevel()` is now idempotent. ([#1118](https://github.com/badlogic/pi-mono/issues/1118))
- Fixed clipboard image paste on WSL2/WSLg writing invalid PNG files when clipboard provides `image/bmp` format. BMP images are now converted to PNG before saving. ([#1112](https://github.com/badlogic/pi-mono/pull/1112) by [@lightningRalf](https://github.com/lightningRalf))
- Fixed Kitty keyboard protocol base layout fallback so non-QWERTY layouts do not trigger wrong shortcuts ([#1096](https://github.com/badlogic/pi-mono/pull/1096) by [@rytswd](https://github.com/rytswd))

## [0.50.7] - 2026-01-31

### Fixed

- Multi-file extensions in packages now work correctly. Package resolution now uses the same discovery logic as local extensions: only `index.ts` (or manifest-declared entries) are loaded from subdirectories, not helper modules. ([#1102](https://github.com/badlogic/pi-mono/issues/1102))

## [0.50.6] - 2026-01-30

### Added

- Added `ctx.getSystemPrompt()` to extension context for accessing the current effective system prompt ([#1098](https://github.com/badlogic/pi-mono/pull/1098) by [@kaofelix](https://github.com/kaofelix))

### Fixed

- Fixed empty rows appearing below footer when content shrinks (e.g., closing `/tree`, clearing multi-line editor) ([#1095](https://github.com/badlogic/pi-mono/pull/1095) by [@marckrenn](https://github.com/marckrenn))
- Fixed terminal cursor remaining hidden after exiting TUI via `stop()` when a render was pending ([#1099](https://github.com/badlogic/pi-mono/pull/1099) by [@haoqixu](https://github.com/haoqixu))

## [0.50.5] - 2026-01-30

## [0.50.4] - 2026-01-30

### New Features

- **OSC 52 clipboard support for SSH/mosh** - The `/copy` command now works over remote connections using the OSC 52 terminal escape sequence. No more clipboard frustration when using pi over SSH. ([#1069](https://github.com/badlogic/pi-mono/issues/1069) by [@gturkoglu](https://github.com/gturkoglu))
- **Vercel AI Gateway routing** - Route requests through Vercel's AI Gateway with provider failover and load balancing. Configure via `vercelGatewayRouting` in models.json. ([#1051](https://github.com/badlogic/pi-mono/pull/1051) by [@ben-vargas](https://github.com/ben-vargas))
- **Character jump navigation** - Bash/Readline-style character search: Ctrl+] jumps forward to the next occurrence of a character, Ctrl+Alt+] jumps backward. ([#1074](https://github.com/badlogic/pi-mono/pull/1074) by [@Perlence](https://github.com/Perlence))
- **Emacs-style Ctrl+B/Ctrl+F navigation** - Alternative keybindings for word navigation (cursor word left/right) in the editor. ([#1053](https://github.com/badlogic/pi-mono/pull/1053) by [@ninlds](https://github.com/ninlds))
- **Line boundary navigation** - Editor jumps to line start when pressing Up at first visual line, and line end when pressing Down at last visual line. ([#1050](https://github.com/badlogic/pi-mono/pull/1050) by [@4h9fbZ](https://github.com/4h9fbZ))
- **Performance improvements** - Optimized image line detection and box rendering cache in the TUI for better rendering performance. ([#1084](https://github.com/badlogic/pi-mono/pull/1084) by [@can1357](https://github.com/can1357))
- **`set_session_name` RPC command** - Headless clients can now set the session display name programmatically. ([#1075](https://github.com/badlogic/pi-mono/pull/1075) by [@dnouri](https://github.com/dnouri))
- **Disable double-escape behavior** - New `"none"` option for `doubleEscapeAction` setting completely disables the double-escape shortcut. ([#973](https://github.com/badlogic/pi-mono/issues/973) by [@juanibiapina](https://github.com/juanibiapina))

### Added

- Added "none" option to `doubleEscapeAction` setting to disable double-escape behavior entirely ([#973](https://github.com/badlogic/pi-mono/issues/973) by [@juanibiapina](https://github.com/juanibiapina))
- Added OSC 52 clipboard support for SSH/mosh sessions. `/copy` now works over remote connections. ([#1069](https://github.com/badlogic/pi-mono/issues/1069) by [@gturkoglu](https://github.com/gturkoglu))
- Added Vercel AI Gateway routing support via `vercelGatewayRouting` in models.json ([#1051](https://github.com/badlogic/pi-mono/pull/1051) by [@ben-vargas](https://github.com/ben-vargas))
- Added Ctrl+B and Ctrl+F keybindings for cursor word left/right navigation in the editor ([#1053](https://github.com/badlogic/pi-mono/pull/1053) by [@ninlds](https://github.com/ninlds))
- Added character jump navigation: Ctrl+] jumps forward to next character, Ctrl+Alt+] jumps backward ([#1074](https://github.com/badlogic/pi-mono/pull/1074) by [@Perlence](https://github.com/Perlence))
- Editor now jumps to line start when pressing Up at first visual line, and line end when pressing Down at last visual line ([#1050](https://github.com/badlogic/pi-mono/pull/1050) by [@4h9fbZ](https://github.com/4h9fbZ))
- Optimized image line detection and box rendering cache for better TUI performance ([#1084](https://github.com/badlogic/pi-mono/pull/1084) by [@can1357](https://github.com/can1357))
- Added `set_session_name` RPC command for headless clients to set session display name ([#1075](https://github.com/badlogic/pi-mono/pull/1075) by [@dnouri](https://github.com/dnouri))

### Fixed

- Read tool now handles macOS filenames with curly quotes (U+2019) and NFD Unicode normalization ([#1078](https://github.com/badlogic/pi-mono/issues/1078))
- Respect .gitignore, .ignore, and .fdignore files when scanning package resources for skills, prompts, themes, and extensions ([#1072](https://github.com/badlogic/pi-mono/issues/1072))
- Fixed tool call argument defaults when providers omit inputs ([#1065](https://github.com/badlogic/pi-mono/issues/1065))
- Invalid JSON in settings.json no longer causes the file to be overwritten with empty settings ([#1054](https://github.com/badlogic/pi-mono/issues/1054))
- Config selector now shows folder name for extensions with duplicate display names ([#1064](https://github.com/badlogic/pi-mono/pull/1064) by [@Graffioh](https://github.com/Graffioh))

## [0.50.3] - 2026-01-29

### New Features

- **Kimi For Coding provider**: Access Moonshot AI's Anthropic-compatible coding API. Set `KIMI_API_KEY` environment variable. See [README.md#kimi-for-coding](README.md#kimi-for-coding).

### Added

- Added Kimi For Coding provider support (Moonshot AI's Anthropic-compatible coding API). Set `KIMI_API_KEY` environment variable. See [README.md#kimi-for-coding](README.md#kimi-for-coding).

### Fixed

- Resources now appear before messages when resuming a session, preventing loaded context from appearing at the bottom of the chat.

## [0.50.2] - 2026-01-29

### New Features

- **Hugging Face provider**: Access Hugging Face models via OpenAI-compatible Inference Router. Set `HF_TOKEN` environment variable. See [README.md#hugging-face](README.md#hugging-face).
- **Extended prompt caching**: `PI_CACHE_RETENTION=long` enables 1-hour caching for Anthropic (vs 5min default) and 24-hour for OpenAI (vs in-memory default). Only applies to direct API calls. See [README.md#prompt-caching](README.md#prompt-caching).
- **Configurable autocomplete height**: `autocompleteMaxVisible` setting (3-20 items, default 5) controls dropdown size. Adjust via `/settings` or `settings.json`.
- **Shell-style keybindings**: `alt+b`/`alt+f` for word navigation, `ctrl+d` for delete character forward. See [docs/keybindings.md](docs/keybindings.md).
- **RPC `get_commands`**: Headless clients can now list available commands programmatically. See [docs/rpc.md](docs/rpc.md).

### Added

- Added Hugging Face provider support via OpenAI-compatible Inference Router ([#994](https://github.com/badlogic/pi-mono/issues/994))
- Added `PI_CACHE_RETENTION` environment variable to control cache TTL for Anthropic (5m vs 1h) and OpenAI (in-memory vs 24h). Set to `long` for extended retention. ([#967](https://github.com/badlogic/pi-mono/issues/967))
- Added `autocompleteMaxVisible` setting for configurable autocomplete dropdown height (3-20 items, default 5) ([#972](https://github.com/badlogic/pi-mono/pull/972) by [@masonc15](https://github.com/masonc15))
- Added `/files` command to list all file operations (read, write, edit) in the current session
- Added shell-style keybindings: `alt+b`/`alt+f` for word navigation, `ctrl+d` for delete character forward (when editor has text) ([#1043](https://github.com/badlogic/pi-mono/issues/1043) by [@jasonish](https://github.com/jasonish))
- Added `get_commands` RPC method for headless clients to list available commands ([#995](https://github.com/badlogic/pi-mono/pull/995) by [@dnouri](https://github.com/dnouri))

### Changed

- Improved `extractCursorPosition` performance in TUI: scans lines in reverse order, early-outs when cursor is above viewport ([#1004](https://github.com/badlogic/pi-mono/pull/1004) by [@can1357](https://github.com/can1357))
- Autocomplete improvements: better handling of partial matches and edge cases ([#1024](https://github.com/badlogic/pi-mono/pull/1024) by [@Perlence](https://github.com/Perlence))

### Fixed

- External edits to `settings.json` are now preserved when pi reloads or saves unrelated settings. Previously, editing settings.json directly (e.g., removing a package from `packages` array) would be silently reverted on next pi startup when automatic setters like `setLastChangelogVersion()` triggered a save.
- Fixed custom header not displaying correctly with `quietStartup` enabled ([#1039](https://github.com/badlogic/pi-mono/pull/1039) by [@tudoroancea](https://github.com/tudoroancea))
- Empty array in package filter now disables all resources instead of falling back to manifest defaults ([#1044](https://github.com/badlogic/pi-mono/issues/1044))
- Auto-retry counter now resets after each successful LLM response instead of accumulating across tool-use turns ([#1019](https://github.com/badlogic/pi-mono/issues/1019))
- Fixed incorrect `.md` file names in warning messages ([#1041](https://github.com/badlogic/pi-mono/issues/1041) by [@llimllib](https://github.com/llimllib))
- Fixed provider name hidden in footer when terminal is narrow ([#981](https://github.com/badlogic/pi-mono/pull/981) by [@Perlence](https://github.com/Perlence))
- Fixed backslash input buffering causing delayed character display in editor ([#1037](https://github.com/badlogic/pi-mono/pull/1037) by [@Perlence](https://github.com/Perlence))
- Fixed markdown table rendering with proper row dividers and minimum column width ([#997](https://github.com/badlogic/pi-mono/pull/997) by [@tmustier](https://github.com/tmustier))
- Fixed OpenAI completions `toolChoice` handling ([#998](https://github.com/badlogic/pi-mono/pull/998) by [@williamtwomey](https://github.com/williamtwomey))
- Fixed cross-provider handoff failing when switching from OpenAI Responses API providers due to pipe-separated tool call IDs ([#1022](https://github.com/badlogic/pi-mono/issues/1022))
- Fixed 429 rate limit errors incorrectly triggering auto-compaction instead of retry with backoff ([#1038](https://github.com/badlogic/pi-mono/issues/1038))
- Fixed Anthropic provider to handle `sensitive` stop_reason returned by API ([#978](https://github.com/badlogic/pi-mono/issues/978))
- Fixed DeepSeek API compatibility by detecting `deepseek.com` URLs and disabling unsupported `developer` role ([#1048](https://github.com/badlogic/pi-mono/issues/1048))
- Fixed Anthropic provider to preserve input token counts when proxies omit them in `message_delta` events ([#1045](https://github.com/badlogic/pi-mono/issues/1045))
- Fixed `autocompleteMaxVisible` setting not persisting to `settings.json`

## [0.50.1] - 2026-01-26

### Fixed

- Git extension updates now handle force-pushed remotes gracefully instead of failing ([#961](https://github.com/badlogic/pi-mono/pull/961) by [@aliou](https://github.com/aliou))
- Extension `ctx.newSession({ setup })` now properly syncs agent state and renders messages after setup callback runs ([#968](https://github.com/badlogic/pi-mono/issues/968))
- Fixed extension UI bindings not initializing when starting with no extensions, which broke UI methods after `/reload`
- Fixed `/hotkeys` output to title-case extension hotkeys ([#969](https://github.com/badlogic/pi-mono/pull/969) by [@Perlence](https://github.com/Perlence))
- Fixed model catalog generation to exclude deprecated OpenCode Zen models ([#970](https://github.com/badlogic/pi-mono/pull/970) by [@DanielTatarkin](https://github.com/DanielTatarkin))
- Fixed git extension removal to prune empty directories

## [0.50.0] - 2026-01-26

### New Features

- Pi packages for bundling and installing extensions, skills, prompts, and themes. See [docs/packages.md](docs/packages.md).
- Hot reload (`/reload`) of resources including AGENTS.md, SYSTEM.md, APPEND_SYSTEM.md, prompt templates, skills, themes, and extensions. See [README.md#commands](README.md#commands) and [README.md#context-files](README.md#context-files).
- Custom providers via `pi.registerProvider()` for proxies, custom endpoints, OAuth or SSO flows, and non-standard streaming APIs. See [docs/custom-provider.md](docs/custom-provider.md).
- Azure OpenAI Responses provider support with deployment-aware model mapping. See [docs/providers.md#azure-openai](docs/providers.md#azure-openai).
- OpenRouter routing support for custom models via `openRouterRouting`. See [docs/providers.md#api-keys](docs/providers.md#api-keys) and [docs/models.md](docs/models.md).
- Skill invocation messages are now collapsible and skills can opt out of model invocation via `disable-model-invocation`. See [docs/skills.md#frontmatter](docs/skills.md#frontmatter).
- Session selector renaming and configurable keybindings. See [README.md#commands](README.md#commands) and [docs/keybindings.md](docs/keybindings.md).
- `models.json` headers can resolve environment variables and shell commands. See [docs/models.md#value-resolution](docs/models.md#value-resolution).
- `--verbose` CLI flag to override quiet startup. See [README.md#cli-reference](README.md#cli-reference).

Read the fully revamped docs in `README.md`, or have your clanker read them for you.

### SDK Migration Guide

There are multiple SDK breaking changes since v0.49.3. For the quickest migration, point your agent at `packages/coding-agent/docs/sdk.md`, the SDK examples in `packages/coding-agent/examples/sdk`, and the SDK source in `packages/coding-agent/src/core/sdk.ts` and related modules.

### Breaking Changes

- Header values in `models.json` now resolve environment variables (if a header value matches an env var name, the env var value is used). This may change behavior if a literal header value accidentally matches an env var name. ([#909](https://github.com/badlogic/pi-mono/issues/909))
- External packages (npm/git) are now configured via `packages` array in settings.json instead of `extensions`. Existing npm:/git: entries in `extensions` are auto-migrated. ([#645](https://github.com/badlogic/pi-mono/issues/645))
- Resource loading now uses `ResourceLoader` only and settings.json uses arrays for extensions, skills, prompts, and themes ([#645](https://github.com/badlogic/pi-mono/issues/645))
- Removed `discoverAuthStorage` and `discoverModels` from the SDK. `AuthStorage` and `ModelRegistry` now default to `~/.pi/agent` paths unless you pass an `agentDir` ([#645](https://github.com/badlogic/pi-mono/issues/645))

### Added

- Session renaming in `/resume` picker via `Ctrl+R` without opening the session ([#863](https://github.com/badlogic/pi-mono/pull/863) by [@svkozak](https://github.com/svkozak))
- Session selector keybindings are now configurable ([#948](https://github.com/badlogic/pi-mono/pull/948) by [@aos](https://github.com/aos))
- `disable-model-invocation` frontmatter field for skills to prevent agentic invocation while still allowing explicit `/skill:name` commands ([#927](https://github.com/badlogic/pi-mono/issues/927))
- Exposed `copyToClipboard` utility for extensions ([#926](https://github.com/badlogic/pi-mono/issues/926) by [@mitsuhiko](https://github.com/mitsuhiko))
- Skill invocation messages are now collapsible in chat output, showing collapsed by default with skill name and expand hint ([#894](https://github.com/badlogic/pi-mono/issues/894))
- Header values in `models.json` now support environment variables and shell commands, matching `apiKey` resolution ([#909](https://github.com/badlogic/pi-mono/issues/909))
- Added HTTP proxy environment variable support for API requests ([#942](https://github.com/badlogic/pi-mono/pull/942) by [@haoqixu](https://github.com/haoqixu))
- Added OpenRouter provider routing support for custom models via `openRouterRouting` compat field ([#859](https://github.com/badlogic/pi-mono/pull/859) by [@v01dpr1mr0s3](https://github.com/v01dpr1mr0s3))
- Added `azure-openai-responses` provider support for Azure OpenAI Responses API. ([#890](https://github.com/badlogic/pi-mono/pull/890) by [@markusylisiurunen](https://github.com/markusylisiurunen))
- Added changelog link to update notifications ([#925](https://github.com/badlogic/pi-mono/pull/925) by [@dannote](https://github.com/dannote))
- Added `--verbose` CLI flag to override quietStartup setting ([#906](https://github.com/badlogic/pi-mono/pull/906) by [@Perlence](https://github.com/Perlence))
- `markdown.codeBlockIndent` setting to customize code block indentation in rendered output
- Extension package management with `pi install`, `pi remove`, `pi update`, and `pi list` commands ([#645](https://github.com/badlogic/pi-mono/issues/645))
- Package filtering: selectively load resources from packages using object form in `packages` array ([#645](https://github.com/badlogic/pi-mono/issues/645))
- Glob pattern support with minimatch in package filters, top-level settings arrays, and pi manifest (e.g., `"!funky.json"`, `"*.ts"`) ([#645](https://github.com/badlogic/pi-mono/issues/645))
- `/reload` command to reload extensions, skills, prompts, and themes ([#645](https://github.com/badlogic/pi-mono/issues/645))
- `pi config` command with TUI to enable/disable package and top-level resources via patterns ([#938](https://github.com/badlogic/pi-mono/issues/938))
- CLI flags for `--skill`, `--prompt-template`, `--theme`, `--no-prompt-templates`, and `--no-themes` ([#645](https://github.com/badlogic/pi-mono/issues/645))
- Package deduplication: if same package appears in global and project settings, project wins ([#645](https://github.com/badlogic/pi-mono/issues/645))
- Unified collision reporting with `ResourceDiagnostic` type for all resource types ([#645](https://github.com/badlogic/pi-mono/issues/645))
- Show provider alongside the model in the footer if multiple providers are available
- Custom provider support via `pi.registerProvider()` with `streamSimple` for custom API implementations
- Added `custom-provider.ts` example extension demonstrating custom Anthropic provider with OAuth

### Changed

- `/resume` picker sort toggle moved to `Ctrl+S` to free `Ctrl+R` for rename ([#863](https://github.com/badlogic/pi-mono/pull/863) by [@svkozak](https://github.com/svkozak))
- HTML export: clicking a sidebar message now navigates to its newest leaf and scrolls to it, instead of truncating the branch ([#853](https://github.com/badlogic/pi-mono/pull/853) by [@mitsuhiko](https://github.com/mitsuhiko))
- HTML export: active path is now visually highlighted with dimmed off-path nodes ([#929](https://github.com/badlogic/pi-mono/pull/929) by [@hewliyang](https://github.com/hewliyang))
- Azure OpenAI Responses provider now uses base URL configuration with deployment-aware model mapping and no longer includes service tier handling
- `/reload` now re-renders the entire scrollback so updated extension components are visible immediately ([#928](https://github.com/badlogic/pi-mono/pull/928) by [@ferologics](https://github.com/ferologics))
- Skill, prompt template, and theme discovery now use settings and CLI path arrays instead of legacy filters ([#645](https://github.com/badlogic/pi-mono/issues/645))

### Fixed

- Extension `setWorkingMessage()` calls in `agent_start` handlers now work correctly; previously the message was silently ignored because the loading animation didn't exist yet ([#935](https://github.com/badlogic/pi-mono/issues/935))
- Fixed package auto-discovery to respect loader rules, config overrides, and force-exclude patterns
- Fixed /reload restoring the correct editor after reload ([#949](https://github.com/badlogic/pi-mono/pull/949) by [@Perlence](https://github.com/Perlence))
- Fixed distributed themes breaking `/export` ([#946](https://github.com/badlogic/pi-mono/pull/946) by [@mitsuhiko](https://github.com/mitsuhiko))
- Fixed startup hints to clarify thinking level selection and expanded thinking guidance
- Fixed SDK initial model resolution to use `findInitialModel` and default to Claude Opus 4.5 for Anthropic models
- Fixed no-models warning to include the `/model` instruction
- Fixed authentication error messages to point to the authentication documentation
- Fixed bash output hint lines to truncate to terminal width
- Fixed custom editors to honor the `paddingX` setting ([#936](https://github.com/badlogic/pi-mono/pull/936) by [@Perlence](https://github.com/Perlence))
- Fixed system prompt tool list to show only built-in tools
- Fixed package manager to check npm package versions before using cached copies
- Fixed package manager to run `npm install` after cloning git repositories with a package.json
- Fixed extension provider registrations to apply before model resolution
- Fixed editor multi-line insertion handling and lastAction tracking ([#945](https://github.com/badlogic/pi-mono/pull/945) by [@Perlence](https://github.com/Perlence))
- Fixed editor word wrapping to reserve a cursor column ([#934](https://github.com/badlogic/pi-mono/pull/934) by [@Perlence](https://github.com/Perlence))
- Fixed editor word wrapping to use single-pass backtracking for whitespace handling ([#924](https://github.com/badlogic/pi-mono/pull/924) by [@Perlence](https://github.com/Perlence))
- Fixed Kitty image ID allocation and cleanup to prevent image ID collisions
- Fixed overlays staying centered after terminal resizes ([#950](https://github.com/badlogic/pi-mono/pull/950) by [@nicobailon](https://github.com/nicobailon))
- Fixed streaming dispatch to use the model api type instead of hardcoded API defaults
- Fixed Google providers to default tool call arguments to an empty object when omitted
- Fixed OpenAI Responses streaming to handle `arguments.done` events on OpenAI-compatible endpoints ([#917](https://github.com/badlogic/pi-mono/pull/917) by [@williballenthin](https://github.com/williballenthin))
- Fixed OpenAI Codex Responses tool strictness handling after the shared responses refactor
- Fixed Azure OpenAI Responses streaming to guard deltas before content parts and correct metadata and handoff gating
- Fixed OpenAI completions tool-result image batching after consecutive tool results ([#902](https://github.com/badlogic/pi-mono/pull/902) by [@terrorobe](https://github.com/terrorobe))
- Off-by-one error in bash output "earlier lines" count caused by counting spacing newline as hidden content ([#921](https://github.com/badlogic/pi-mono/issues/921))
- User package filters now layer on top of manifest filters instead of replacing them ([#645](https://github.com/badlogic/pi-mono/issues/645))
- Auto-retry now handles "terminated" errors from Codex API mid-stream failures
- Follow-up queue (Alt+Enter) now sends full paste content instead of `[paste #N ...]` markers ([#912](https://github.com/badlogic/pi-mono/issues/912))
- Fixed Alt-Up not restoring messages queued during compaction ([#923](https://github.com/badlogic/pi-mono/pull/923) by [@aliou](https://github.com/aliou))
- Fixed session corruption when loading empty or invalid session files via `--session` flag ([#932](https://github.com/badlogic/pi-mono/issues/932) by [@armanddp](https://github.com/armanddp))
- Fixed extension shortcuts not firing when extension also uses `setEditorComponent()` ([#947](https://github.com/badlogic/pi-mono/pull/947) by [@Perlence](https://github.com/Perlence))
- Session "modified" time now uses last message timestamp instead of file mtime, so renaming doesn't reorder the recent list ([#863](https://github.com/badlogic/pi-mono/pull/863) by [@svkozak](https://github.com/svkozak))

## [0.49.3] - 2026-01-22

### Added

- `markdown.codeBlockIndent` setting to customize code block indentation in rendered output ([#855](https://github.com/badlogic/pi-mono/pull/855) by [@terrorobe](https://github.com/terrorobe))
- Added `inline-bash.ts` example extension for expanding `!{command}` patterns in prompts ([#881](https://github.com/badlogic/pi-mono/pull/881) by [@scutifer](https://github.com/scutifer))
- Added `antigravity-image-gen.ts` example extension for AI image generation via Google Antigravity ([#893](https://github.com/badlogic/pi-mono/pull/893) by [@ben-vargas](https://github.com/ben-vargas))
- Added `PI_SHARE_VIEWER_URL` environment variable for custom share viewer URLs ([#889](https://github.com/badlogic/pi-mono/pull/889) by [@andresaraujo](https://github.com/andresaraujo))
- Added Alt+Delete as hotkey for delete word forwards ([#878](https://github.com/badlogic/pi-mono/pull/878) by [@Perlence](https://github.com/Perlence))

### Changed

- Tree selector: changed label filter shortcut from `l` to `Shift+L` so users can search for entries containing "l" ([#861](https://github.com/badlogic/pi-mono/pull/861) by [@mitsuhiko](https://github.com/mitsuhiko))
- Fuzzy matching now scores consecutive matches higher for better search relevance ([#860](https://github.com/badlogic/pi-mono/pull/860) by [@mitsuhiko](https://github.com/mitsuhiko))

### Fixed

- Fixed error messages showing hardcoded `~/.pi/agent/` paths instead of respecting `PI_CODING_AGENT_DIR` ([#887](https://github.com/badlogic/pi-mono/pull/887) by [@aliou](https://github.com/aliou))
- Fixed `write` tool not displaying errors in the UI when execution fails ([#856](https://github.com/badlogic/pi-mono/issues/856))
- Fixed HTML export using default theme instead of user's active theme ([#870](https://github.com/badlogic/pi-mono/pull/870) by [@scutifer](https://github.com/scutifer))
- Show session name in the footer and terminal / tab title ([#876](https://github.com/badlogic/pi-mono/pull/876) by [@scutifer](https://github.com/scutifer))
- Fixed 256color fallback in Terminal.app to prevent color rendering issues ([#869](https://github.com/badlogic/pi-mono/pull/869) by [@Perlence](https://github.com/Perlence))
- Fixed viewport tracking and cursor positioning for overlays and content shrink scenarios
- Fixed autocomplete to allow searches with `/` characters (e.g., `folder1/folder2`) ([#882](https://github.com/badlogic/pi-mono/pull/882) by [@richardgill](https://github.com/richardgill))
- Fixed autolinked emails displaying redundant `(mailto:...)` suffix ([#888](https://github.com/badlogic/pi-mono/pull/888) by [@terrorobe](https://github.com/terrorobe))
- Fixed `@` file autocomplete adding space after directories, breaking continued autocomplete into subdirectories

## [0.49.2] - 2026-01-19

### Added

- Added widget placement option for extension widgets via `widgetPlacement` in `pi.addWidget()` ([#850](https://github.com/badlogic/pi-mono/pull/850) by [@marckrenn](https://github.com/marckrenn))
- Added AWS credential detection for ECS/Kubernetes environments: `AWS_CONTAINER_CREDENTIALS_RELATIVE_URI`, `AWS_CONTAINER_CREDENTIALS_FULL_URI`, `AWS_WEB_IDENTITY_TOKEN_FILE` ([#848](https://github.com/badlogic/pi-mono/issues/848))
- Add "quiet startup" setting to `/settings` ([#847](https://github.com/badlogic/pi-mono/pull/847) by [@unexge](https://github.com/unexge))

### Changed

- HTML export now includes JSONL download button, jump-to-last-message on click, and fixed missing labels ([#853](https://github.com/badlogic/pi-mono/pull/853) by [@mitsuhiko](https://github.com/mitsuhiko))
- Improved error message for OAuth authentication failures (expired credentials, offline) instead of generic 'No API key found' ([#849](https://github.com/badlogic/pi-mono/pull/849) by [@zedrdave](https://github.com/zedrdave))

### Fixed
- Fixed `/model` selector scope toggle so you can switch between all and scoped models when scoped models are saved ([#844](https://github.com/badlogic/pi-mono/issues/844))
- Fixed OpenAI Responses 400 error "reasoning without following item" when replaying aborted turns ([#838](https://github.com/badlogic/pi-mono/pull/838))
- Fixed pi exiting with code 0 when cancelling resume session selection

### Removed

- Removed `strictResponsesPairing` compat option from models.json schema (no longer needed)

## [0.49.1] - 2026-01-18

### Added

- Added `strictResponsesPairing` compat option for custom OpenAI Responses models on Azure ([#768](https://github.com/badlogic/pi-mono/pull/768) by [@prateekmedia](https://github.com/prateekmedia))
- Session selector (`/resume`) now supports path display toggle (`Ctrl+P`) and session deletion (`Ctrl+D`) with inline confirmation ([#816](https://github.com/badlogic/pi-mono/pull/816) by [@w-winter](https://github.com/w-winter))
- Added undo support in interactive mode with Ctrl+- hotkey. ([#831](https://github.com/badlogic/pi-mono/pull/831) by [@Perlence](https://github.com/Perlence))

### Changed

- Share URLs now use hash fragments (`#`) instead of query strings (`?`) to prevent session IDs from being sent to buildwithpi.ai ([#829](https://github.com/badlogic/pi-mono/pull/829) by [@terrorobe](https://github.com/terrorobe))
- API keys in `models.json` can now be retrieved via shell command using `!` prefix (e.g., `"apiKey": "!security find-generic-password -ws 'anthropic'"` for macOS Keychain) ([#762](https://github.com/badlogic/pi-mono/pull/762) by [@cv](https://github.com/cv))

### Fixed

- Fixed IME candidate window appearing in wrong position when filtering menus with Input Method Editor (e.g., Chinese IME). Components with search inputs now properly propagate focus state for cursor positioning. ([#827](https://github.com/badlogic/pi-mono/issues/827))
- Fixed extension shortcut conflicts to respect user keybindings when built-in actions are remapped. ([#826](https://github.com/badlogic/pi-mono/pull/826) by [@richardgill](https://github.com/richardgill))
- Fixed photon WASM loading in standalone compiled binaries.
- Fixed tool call ID normalization for cross-provider handoffs (e.g., Codex to Antigravity Claude) ([#821](https://github.com/badlogic/pi-mono/issues/821))

## [0.49.0] - 2026-01-17

### Added

- `pi.setLabel(entryId, label)` in ExtensionAPI for setting per-entry labels from extensions ([#806](https://github.com/badlogic/pi-mono/issues/806))
- Export `keyHint`, `appKeyHint`, `editorKey`, `appKey`, `rawKeyHint` for extensions to format keybinding hints consistently ([#802](https://github.com/badlogic/pi-mono/pull/802) by [@dannote](https://github.com/dannote))
- Exported `VERSION` from the package index and updated the custom-header example. ([#798](https://github.com/badlogic/pi-mono/pull/798) by [@tallshort](https://github.com/tallshort))
- Added `showHardwareCursor` setting to control cursor visibility while still positioning it for IME support. ([#800](https://github.com/badlogic/pi-mono/pull/800) by [@ghoulr](https://github.com/ghoulr))
- Added Emacs-style kill ring editing with yank and yank-pop keybindings, plus legacy Alt+letter handling and Alt+D delete word forward support in the interactive editor. ([#810](https://github.com/badlogic/pi-mono/pull/810) by [@Perlence](https://github.com/Perlence))
- Added `ctx.compact()` and `ctx.getContextUsage()` to extension contexts for programmatic compaction and context usage checks.
- Added documentation for delete word forward and kill ring keybindings in interactive mode. ([#810](https://github.com/badlogic/pi-mono/pull/810) by [@Perlence](https://github.com/Perlence))

### Changed

- Updated the default system prompt wording to clarify the pi harness and documentation scope.
- Simplified Codex system prompt handling to use the default system prompt directly for Codex instructions.

### Fixed

- Fixed photon module failing to load in ESM context with "require is not defined" error ([#795](https://github.com/badlogic/pi-mono/pull/795) by [@dannote](https://github.com/dannote))
- Fixed compaction UI not showing when extensions trigger compaction.
- Fixed orphaned tool results after errored assistant messages causing Codex API errors. When an assistant message has `stopReason: "error"`, its tool calls are now excluded from pending tool tracking, preventing synthetic tool results from being generated for calls that will be dropped by provider-specific converters. ([#812](https://github.com/badlogic/pi-mono/issues/812))
- Fixed Bedrock Claude max_tokens handling to always exceed thinking budget tokens, preventing compaction failures. ([#797](https://github.com/badlogic/pi-mono/pull/797) by [@pjtf93](https://github.com/pjtf93))
- Fixed Claude Code tool name normalization to match the Claude Code tool list case-insensitively and remove invalid mappings.

### Removed

- Removed `pi-internal://` path resolution from the read tool.

## [0.48.0] - 2026-01-16

### Added

- Added `quietStartup` setting to silence startup output (version header, loaded context info, model scope line). Changelog notifications are still shown. ([#777](https://github.com/badlogic/pi-mono/pull/777) by [@ribelo](https://github.com/ribelo))
- Added `editorPaddingX` setting for horizontal padding in input editor (0-3, default: 0)
- Added `shellCommandPrefix` setting to prepend commands to every bash execution, enabling alias expansion in non-interactive shells (e.g., `"shellCommandPrefix": "shopt -s expand_aliases"`) ([#790](https://github.com/badlogic/pi-mono/pull/790) by [@richardgill](https://github.com/richardgill))
- Added bash-style argument slicing for prompt templates ([#770](https://github.com/badlogic/pi-mono/pull/770) by [@airtonix](https://github.com/airtonix))
- Extension commands can provide argument auto-completions via `getArgumentCompletions` in `pi.registerCommand()` ([#775](https://github.com/badlogic/pi-mono/pull/775) by [@ribelo](https://github.com/ribelo))
- Bash tool now displays the timeout value in the UI when a timeout is set ([#780](https://github.com/badlogic/pi-mono/pull/780) by [@dannote](https://github.com/dannote))
- Export `getShellConfig` for extensions to detect user's shell environment ([#766](https://github.com/badlogic/pi-mono/pull/766) by [@dannote](https://github.com/dannote))
- Added `thinkingText` and `selectedBg` to theme schema ([#763](https://github.com/badlogic/pi-mono/pull/763) by [@scutifer](https://github.com/scutifer))
- `navigateTree()` now supports `replaceInstructions` option to replace the default summarization prompt entirely, and `label` option to attach a label to the branch summary entry ([#787](https://github.com/badlogic/pi-mono/pull/787) by [@mitsuhiko](https://github.com/mitsuhiko))

### Fixed

- Fixed crash during auto-compaction when summarization fails (e.g., quota exceeded). Now displays error message instead of crashing ([#792](https://github.com/badlogic/pi-mono/issues/792))
- Fixed `--session <UUID>` to search globally across projects if not found locally, with option to fork sessions from other projects ([#785](https://github.com/badlogic/pi-mono/pull/785) by [@ribelo](https://github.com/ribelo))
- Fixed standalone binary WASM loading on Linux ([#784](https://github.com/badlogic/pi-mono/issues/784))
- Fixed string numbers in tool arguments not being coerced to numbers during validation ([#786](https://github.com/badlogic/pi-mono/pull/786) by [@dannote](https://github.com/dannote))
- Fixed `--no-extensions` flag not preventing extension discovery ([#776](https://github.com/badlogic/pi-mono/issues/776))
- Fixed extension messages rendering twice on startup when `pi.sendMessage({ display: true })` is called during `session_start` ([#765](https://github.com/badlogic/pi-mono/pull/765) by [@dannote](https://github.com/dannote))
- Fixed `PI_CODING_AGENT_DIR` env var not expanding tilde (`~`) to home directory ([#778](https://github.com/badlogic/pi-mono/pull/778) by [@aliou](https://github.com/aliou))
- Fixed session picker hint text overflow ([#764](https://github.com/badlogic/pi-mono/issues/764))
- Fixed Kitty keyboard protocol shifted symbol keys (e.g., `@`, `?`) not working in editor ([#779](https://github.com/badlogic/pi-mono/pull/779) by [@iamd3vil](https://github.com/iamd3vil))
- Fixed Bedrock tool call IDs causing API errors from invalid characters ([#781](https://github.com/badlogic/pi-mono/pull/781) by [@pjtf93](https://github.com/pjtf93))

### Changed

- Hardware cursor is now disabled by default for better terminal compatibility. Set `PI_HARDWARE_CURSOR=1` to enable (replaces `PI_NO_HARDWARE_CURSOR=1` which disabled it).

## [0.47.0] - 2026-01-16

### Breaking Changes

- Extensions using `Editor` directly must now pass `TUI` as the first constructor argument: `new Editor(tui, theme)`. The `tui` parameter is available in extension factory functions. ([#732](https://github.com/badlogic/pi-mono/issues/732))

### Added

- **OpenAI Codex official support**: Full compatibility with OpenAI's Codex CLI models (`gpt-5.1`, `gpt-5.2`, `gpt-5.1-codex-mini`, `gpt-5.2-codex`). Features include static system prompt for OpenAI allowlisting, prompt caching via session ID, and reasoning signature retention across turns. Set `OPENAI_API_KEY` and use `--provider openai-codex` or select a Codex model. ([#737](https://github.com/badlogic/pi-mono/pull/737))
- `pi-internal://` URL scheme in read tool for accessing internal documentation. The model can read files from the coding-agent package (README, docs, examples) to learn about extending pi.
- New `input` event in extension system for intercepting, transforming, or handling user input before the agent processes it. Supports three result types: `continue` (pass through), `transform` (modify text/images), `handled` (respond without LLM). Handlers chain transforms and short-circuit on handled. ([#761](https://github.com/badlogic/pi-mono/pull/761) by [@nicobailon](https://github.com/nicobailon))
- Extension example: `input-transform.ts` demonstrating input interception patterns (quick mode, instant commands, source routing) ([#761](https://github.com/badlogic/pi-mono/pull/761) by [@nicobailon](https://github.com/nicobailon))
- Custom tool HTML export: extensions with `renderCall`/`renderResult` now render in `/share` and `/export` output with ANSI-to-HTML color conversion ([#702](https://github.com/badlogic/pi-mono/pull/702) by [@aliou](https://github.com/aliou))
- Direct filter shortcuts in Tree mode: Ctrl+D (default), Ctrl+T (no-tools), Ctrl+U (user-only), Ctrl+L (labeled-only), Ctrl+A (all) ([#747](https://github.com/badlogic/pi-mono/pull/747) by [@kaofelix](https://github.com/kaofelix))

### Changed

- Skill commands (`/skill:name`) are now expanded in AgentSession instead of interactive mode. This enables skill commands in RPC and print modes, and allows the `input` event to intercept `/skill:name` before expansion.

### Fixed

- Editor no longer corrupts terminal display when loading large prompts via `setEditorText`. Content now scrolls vertically with indicators showing lines above/below the viewport. ([#732](https://github.com/badlogic/pi-mono/issues/732))
- Piped stdin now works correctly: `echo foo | pi` is equivalent to `pi -p foo`. When stdin is piped, print mode is automatically enabled since interactive mode requires a TTY ([#708](https://github.com/badlogic/pi-mono/issues/708))
- Session tree now preserves branch connectors and indentation when filters hide intermediate entries so descendants attach to the nearest visible ancestor and sibling branches align. Fixed in both TUI and HTML export ([#739](https://github.com/badlogic/pi-mono/pull/739) by [@w-winter](https://github.com/w-winter))
- Added `upstream connect`, `connection refused`, and `reset before headers` patterns to auto-retry error detection ([#733](https://github.com/badlogic/pi-mono/issues/733))
- Multi-line YAML frontmatter in skills and prompt templates now parses correctly. Centralized frontmatter parsing using the `yaml` library. ([#728](https://github.com/badlogic/pi-mono/pull/728) by [@richardgill](https://github.com/richardgill))
- `ctx.shutdown()` now waits for pending UI renders to complete before exiting, ensuring notifications and final output are visible ([#756](https://github.com/badlogic/pi-mono/issues/756))
- OpenAI Codex provider now retries on transient errors (429, 5xx, connection failures) with exponential backoff ([#733](https://github.com/badlogic/pi-mono/issues/733))

## [0.46.0] - 2026-01-15

### Fixed

- Scoped models (`--models` or `enabledModels`) now remember the last selected model across sessions instead of always starting with the first model in the scope ([#736](https://github.com/badlogic/pi-mono/pull/736) by [@ogulcancelik](https://github.com/ogulcancelik))
- Show `bun install` instead of `npm install` in update notification when running under Bun ([#714](https://github.com/badlogic/pi-mono/pull/714) by [@dannote](https://github.com/dannote))
- `/skill` prompts now include the skill path ([#711](https://github.com/badlogic/pi-mono/pull/711) by [@jblwilliams](https://github.com/jblwilliams))
- Use configurable `expandTools` keybinding instead of hardcoded Ctrl+O ([#717](https://github.com/badlogic/pi-mono/pull/717) by [@dannote](https://github.com/dannote))
- Compaction turn prefix summaries now merge correctly ([#738](https://github.com/badlogic/pi-mono/pull/738) by [@vsabavat](https://github.com/vsabavat))
- Avoid unsigned Gemini 3 tool calls ([#741](https://github.com/badlogic/pi-mono/pull/741) by [@roshanasingh4](https://github.com/roshanasingh4))
- Fixed signature support for non-Anthropic models in Amazon Bedrock provider ([#727](https://github.com/badlogic/pi-mono/pull/727) by [@unexge](https://github.com/unexge))
- Keyboard shortcuts (Ctrl+C, Ctrl+D, etc.) now work on non-Latin keyboard layouts (Russian, Ukrainian, Bulgarian, etc.) in terminals supporting Kitty keyboard protocol with alternate key reporting ([#718](https://github.com/badlogic/pi-mono/pull/718) by [@dannote](https://github.com/dannote))

### Added

- Edit tool now uses fuzzy matching as fallback when exact match fails, tolerating trailing whitespace, smart quotes, Unicode dashes, and special spaces ([#713](https://github.com/badlogic/pi-mono/pull/713) by [@dannote](https://github.com/dannote))
- Support `APPEND_SYSTEM.md` to append instructions to the system prompt ([#716](https://github.com/badlogic/pi-mono/pull/716) by [@tallshort](https://github.com/tallshort))
- Session picker search: Ctrl+R toggles sorting between fuzzy match (default) and most recent; supports quoted phrase matching and `re:` regex mode ([#731](https://github.com/badlogic/pi-mono/pull/731) by [@ogulcancelik](https://github.com/ogulcancelik))
- Export `getAgentDir` for extensions ([#749](https://github.com/badlogic/pi-mono/pull/749) by [@dannote](https://github.com/dannote))
- Show loaded prompt templates on startup ([#743](https://github.com/badlogic/pi-mono/pull/743) by [@tallshort](https://github.com/tallshort))
- MiniMax China (`minimax-cn`) provider support ([#725](https://github.com/badlogic/pi-mono/pull/725) by [@tallshort](https://github.com/tallshort))
- `gpt-5.2-codex` models for GitHub Copilot and OpenCode Zen providers ([#734](https://github.com/badlogic/pi-mono/pull/734) by [@aadishv](https://github.com/aadishv))

### Changed

- Replaced `wasm-vips` with `@silvia-odwyer/photon-node` for image processing ([#710](https://github.com/badlogic/pi-mono/pull/710) by [@can1357](https://github.com/can1357))
- Extension example: `plan-mode/` shortcut changed from Shift+P to Ctrl+Alt+P to avoid conflict with typing capital P ([#746](https://github.com/badlogic/pi-mono/pull/746) by [@ferologics](https://github.com/ferologics))
- UI keybinding hints now respect configured keybindings across components ([#724](https://github.com/badlogic/pi-mono/pull/724) by [@dannote](https://github.com/dannote))
- CLI process title is now set to `pi` for easier process identification ([#742](https://github.com/badlogic/pi-mono/pull/742) by [@richardgill](https://github.com/richardgill))

## [0.45.7] - 2026-01-13

### Added

- Exported `highlightCode` and `getLanguageFromPath` for extensions ([#703](https://github.com/badlogic/pi-mono/pull/703) by [@dannote](https://github.com/dannote))

## [0.45.6] - 2026-01-13

### Added

- `ctx.ui.custom()` now accepts `overlayOptions` for overlay positioning and sizing (anchor, margins, offsets, percentages, absolute positioning) ([#667](https://github.com/badlogic/pi-mono/pull/667) by [@nicobailon](https://github.com/nicobailon))
- `ctx.ui.custom()` now accepts `onHandle` callback to receive the `OverlayHandle` for controlling overlay visibility ([#667](https://github.com/badlogic/pi-mono/pull/667) by [@nicobailon](https://github.com/nicobailon))
- Extension example: `overlay-qa-tests.ts` with 10 commands for testing overlay positioning, animation, and toggle scenarios ([#667](https://github.com/badlogic/pi-mono/pull/667) by [@nicobailon](https://github.com/nicobailon))
- Extension example: `doom-overlay/` - DOOM game running as an overlay at 35 FPS (auto-downloads WAD on first run) ([#667](https://github.com/badlogic/pi-mono/pull/667) by [@nicobailon](https://github.com/nicobailon))

## [0.45.5] - 2026-01-13

### Fixed

- Skip changelog display on fresh install (only show on upgrades)

## [0.45.4] - 2026-01-13

### Changed

- Light theme colors adjusted for WCAG AA compliance (4.5:1 contrast ratio against white backgrounds)
- Replaced `sharp` with `wasm-vips` for image processing (resize, PNG conversion). Eliminates native build requirements that caused installation failures on some systems. ([#696](https://github.com/badlogic/pi-mono/issues/696))

### Added

- Extension example: `summarize.ts` for summarizing conversations using custom UI and an external model ([#684](https://github.com/badlogic/pi-mono/pull/684) by [@scutifer](https://github.com/scutifer))
- Extension example: `question.ts` enhanced with custom UI for asking user questions ([#693](https://github.com/badlogic/pi-mono/pull/693) by [@ferologics](https://github.com/ferologics))
- Extension example: `plan-mode/` enhanced with explicit step tracking and progress widget ([#694](https://github.com/badlogic/pi-mono/pull/694) by [@ferologics](https://github.com/ferologics))
- Extension example: `questionnaire.ts` for multi-question input with tab bar navigation ([#695](https://github.com/badlogic/pi-mono/pull/695) by [@ferologics](https://github.com/ferologics))
- Experimental Vercel AI Gateway provider support: set `AI_GATEWAY_API_KEY` and use `--provider vercel-ai-gateway`. Token usage is currently reported incorrectly by Anthropic Messages compatible endpoint. ([#689](https://github.com/badlogic/pi-mono/pull/689) by [@timolins](https://github.com/timolins))

### Fixed

- Fix API key resolution after model switches by using provider argument ([#691](https://github.com/badlogic/pi-mono/pull/691) by [@joshp123](https://github.com/joshp123))
- Fixed z.ai thinking/reasoning: thinking toggle now correctly enables/disables thinking for z.ai models ([#688](https://github.com/badlogic/pi-mono/issues/688))
- Fixed extension loading in compiled Bun binary: extensions with local file imports now work correctly. Updated `@mariozechner/jiti` to v2.6.5 which bundles babel for Bun binary compatibility. ([#681](https://github.com/badlogic/pi-mono/issues/681))
- Fixed theme loading when installed via mise: use wrapper directory in release tarballs for compatibility with mise's `strip_components=1` extraction. ([#681](https://github.com/badlogic/pi-mono/issues/681))

## [0.45.3] - 2026-01-13

## [0.45.2] - 2026-01-13

### Fixed

- Extensions now load correctly in compiled Bun binary using `@mariozechner/jiti` fork with `virtualModules` support. Bundled packages (`@sinclair/typebox`, `@mariozechner/pi-tui`, `@mariozechner/pi-ai`, `@mariozechner/pi-coding-agent`) are accessible to extensions without filesystem node_modules.

## [0.45.1] - 2026-01-13

### Changed

- `/share` now outputs `buildwithpi.ai` session preview URLs instead of `pi.dev`

## [0.45.0] - 2026-01-13

### Added

- MiniMax provider support: set `MINIMAX_API_KEY` and use `minimax/MiniMax-M2.1` ([#656](https://github.com/badlogic/pi-mono/pull/656) by [@dannote](https://github.com/dannote))
- `/scoped-models`: Alt+Up/Down to reorder enabled models. Order is preserved when saving with Ctrl+S and determines Ctrl+P cycling order. ([#676](https://github.com/badlogic/pi-mono/pull/676) by [@thomasmhr](https://github.com/thomasmhr))
- Amazon Bedrock provider support (experimental, tested with Anthropic Claude models only) ([#494](https://github.com/badlogic/pi-mono/pull/494) by [@unexge](https://github.com/unexge))
- Extension example: `sandbox/` for OS-level bash sandboxing using `@anthropic-ai/sandbox-runtime` with per-project config ([#673](https://github.com/badlogic/pi-mono/pull/673) by [@dannote](https://github.com/dannote))
- Print mode JSON output now emits the session header as the first line.

## [0.44.0] - 2026-01-12

### Breaking Changes

- `pi.getAllTools()` now returns `ToolInfo[]` (with `name` and `description`) instead of `string[]`. Extensions that only need names can use `.map(t => t.name)`. ([#648](https://github.com/badlogic/pi-mono/pull/648) by [@carsonfarmer](https://github.com/carsonfarmer))

### Added

- Session naming: `/name <name>` command sets a display name shown in the session selector instead of the first message. Useful for distinguishing forked sessions. Extensions can use `pi.setSessionName()` and `pi.getSessionName()`. ([#650](https://github.com/badlogic/pi-mono/pull/650) by [@scutifer](https://github.com/scutifer))
- Extension example: `notify.ts` for desktop notifications via OSC 777 escape sequence ([#658](https://github.com/badlogic/pi-mono/pull/658) by [@ferologics](https://github.com/ferologics))
- Inline hint for queued messages showing the `Alt+Up` restore shortcut ([#657](https://github.com/badlogic/pi-mono/pull/657) by [@tmustier](https://github.com/tmustier))
- Page-up/down navigation in `/resume` session selector to jump by 5 items ([#662](https://github.com/badlogic/pi-mono/pull/662) by [@aliou](https://github.com/aliou))
- Fuzzy search in `/settings` menu: type to filter settings by label ([#643](https://github.com/badlogic/pi-mono/pull/643) by [@ninlds](https://github.com/ninlds))

### Fixed

- Session selector now stays open when current folder has no sessions, allowing Tab to switch to "all" scope ([#661](https://github.com/badlogic/pi-mono/pull/661) by [@aliou](https://github.com/aliou))
- Extensions using theme utilities like `getSettingsListTheme()` now work in dev mode with tsx

## [0.43.0] - 2026-01-11

### Breaking Changes

- Extension editor (`ctx.ui.editor()`) now uses Enter to submit and Shift+Enter for newlines, matching the main editor. Previously used Ctrl+Enter to submit. Extensions with hardcoded "ctrl+enter" hints need updating. ([#642](https://github.com/badlogic/pi-mono/pull/642) by [@mitsuhiko](https://github.com/mitsuhiko))
- Renamed `/branch` command to `/fork` ([#641](https://github.com/badlogic/pi-mono/issues/641))
  - RPC: `branch` → `fork`, `get_branch_messages` → `get_fork_messages`
  - SDK: `branch()` → `fork()`, `getBranchMessages()` → `getForkMessages()`
  - AgentSession: `branch()` → `fork()`, `getUserMessagesForBranching()` → `getUserMessagesForForking()`
  - Extension events: `session_before_branch` → `session_before_fork`, `session_branch` → `session_fork`
  - Settings: `doubleEscapeAction: "branch" | "tree"` → `"fork" | "tree"`
- `SessionManager.list()` and `SessionManager.listAll()` are now async, returning `Promise<SessionInfo[]>`. Callers must await them. ([#620](https://github.com/badlogic/pi-mono/pull/620) by [@tmustier](https://github.com/tmustier))

### Added
- `/resume` selector now toggles between current-folder and all sessions with Tab, showing the session cwd in the All view and loading progress. ([#620](https://github.com/badlogic/pi-mono/pull/620) by [@tmustier](https://github.com/tmustier))
- `SessionManager.list()` and `SessionManager.listAll()` accept optional `onProgress` callback for progress updates
- `SessionInfo.cwd` field containing the session's working directory (empty string for old sessions)
- `SessionListProgress` type export for progress callbacks
- `/scoped-models` command to enable/disable models for Ctrl+P cycling. Changes are session-only by default; press Ctrl+S to persist to settings.json. ([#626](https://github.com/badlogic/pi-mono/pull/626) by [@CarlosGtrz](https://github.com/CarlosGtrz))
- `model_select` extension hook fires when model changes via `/model`, model cycling, or session restore with `source` field and `previousModel` ([#628](https://github.com/badlogic/pi-mono/pull/628) by [@marckrenn](https://github.com/marckrenn))
- `ctx.ui.setWorkingMessage()` extension API to customize the "Working..." message during streaming ([#625](https://github.com/badlogic/pi-mono/pull/625) by [@nicobailon](https://github.com/nicobailon))
- Skill slash commands: loaded skills are registered as `/skill:name` commands for quick access. Toggle via `/settings` or `skills.enableSkillCommands` in settings.json. ([#630](https://github.com/badlogic/pi-mono/pull/630) by [@Dwsy](https://github.com/Dwsy))
- Slash command autocomplete now uses fuzzy matching (type `/skbra` to match `/skill:brave-search`)
- `/tree` branch summarization now offers three options: "No summary", "Summarize", and "Summarize with custom prompt". Custom prompts are appended as additional focus to the default summarization instructions. ([#642](https://github.com/badlogic/pi-mono/pull/642) by [@mitsuhiko](https://github.com/mitsuhiko))

### Fixed

- Missing spacer between assistant message and text editor ([#655](https://github.com/badlogic/pi-mono/issues/655))
- Session picker respects custom keybindings when using `--resume` ([#633](https://github.com/badlogic/pi-mono/pull/633) by [@aos](https://github.com/aos))
- Custom footer extensions now see model changes: `ctx.model` is now a getter that returns the current model instead of a snapshot from when the context was created ([#634](https://github.com/badlogic/pi-mono/pull/634) by [@ogulcancelik](https://github.com/ogulcancelik))
- Footer git branch not updating after external branch switches. Git uses atomic writes (temp file + rename), which changes the inode and breaks `fs.watch` on the file. Now watches the directory instead.
- Extension loading errors are now displayed to the user instead of being silently ignored ([#639](https://github.com/badlogic/pi-mono/pull/639) by [@aliou](https://github.com/aliou))

## [0.42.5] - 2026-01-11

### Fixed

- Reduced flicker by only re-rendering changed lines ([#617](https://github.com/badlogic/pi-mono/pull/617) by [@ogulcancelik](https://github.com/ogulcancelik)). No worries tho, there's still a little flicker in the VS Code Terminal. Praise the flicker.
- Cursor position tracking when content shrinks with unchanged remaining lines
- TUI renders with wrong dimensions after suspend/resume if terminal was resized while suspended ([#599](https://github.com/badlogic/pi-mono/issues/599))
- Pasted content containing Kitty key release patterns (e.g., `:3F` in MAC addresses) was incorrectly filtered out ([#623](https://github.com/badlogic/pi-mono/pull/623) by [@ogulcancelik](https://github.com/ogulcancelik))

## [0.42.4] - 2026-01-10

### Fixed

- Bash output expanded hint now says "(ctrl+o to collapse)" ([#610](https://github.com/badlogic/pi-mono/pull/610) by [@tallshort](https://github.com/tallshort))
- Fixed UTF-8 text corruption in remote bash execution (SSH, containers) by using streaming TextDecoder ([#608](https://github.com/badlogic/pi-mono/issues/608))

## [0.42.3] - 2026-01-10

### Changed

- OpenAI Codex: updated to use bundled system prompt from upstream

## [0.42.2] - 2026-01-10

### Added

- `/model <search>` now pre-filters the model selector or auto-selects on exact match. Use `provider/model` syntax to disambiguate (e.g., `/model openai/gpt-4`). ([#587](https://github.com/badlogic/pi-mono/pull/587) by [@zedrdave](https://github.com/zedrdave))
- `FooterDataProvider` for custom footers: `ctx.ui.setFooter()` now receives a third `footerData` parameter providing `getGitBranch()`, `getExtensionStatuses()`, and `onBranchChange()` for reactive updates ([#600](https://github.com/badlogic/pi-mono/pull/600) by [@nicobailon](https://github.com/nicobailon))
- `Alt+Up` hotkey to restore queued steering/follow-up messages back into the editor without aborting the current run ([#604](https://github.com/badlogic/pi-mono/pull/604) by [@tmustier](https://github.com/tmustier))

### Fixed

- Fixed LM Studio compatibility for OpenAI Responses tool strict mapping in the ai provider ([#598](https://github.com/badlogic/pi-mono/pull/598) by [@gnattu](https://github.com/gnattu))

## [0.42.1] - 2026-01-09

### Fixed

- Symlinked directories in `prompts/` folders are now followed when loading prompt templates ([#601](https://github.com/badlogic/pi-mono/pull/601) by [@aliou](https://github.com/aliou))

## [0.42.0] - 2026-01-09

### Added

- Added OpenCode Zen provider support. Set `OPENCODE_API_KEY` env var and use `opencode/<model-id>` (e.g., `opencode/claude-opus-4-5`).

## [0.41.0] - 2026-01-09

### Added

- Anthropic OAuth support is back! Use `/login` to authenticate with your Claude Pro/Max subscription.

## [0.40.1] - 2026-01-09

### Removed

- Anthropic OAuth support (`/login`). Use API keys instead.

## [0.40.0] - 2026-01-08

### Added

- Documentation on component invalidation and theme changes in `docs/tui.md`

### Fixed

- Components now properly rebuild their content on theme change (tool executions, assistant messages, bash executions, custom messages, branch/compaction summaries)

## [0.39.1] - 2026-01-08

### Fixed

- `setTheme()` now triggers a full rerender so previously rendered components update with the new theme colors
- `mac-system-theme.ts` example now polls every 2 seconds and uses `osascript` for real-time macOS appearance detection

## [0.39.0] - 2026-01-08

### Breaking Changes

- `before_agent_start` event now receives `systemPrompt` in the event object and returns `systemPrompt` (full replacement) instead of `systemPromptAppend`. Extensions that were appending must now use `event.systemPrompt + extra` pattern. ([#575](https://github.com/badlogic/pi-mono/issues/575))
- `discoverSkills()` now returns `{ skills: Skill[], warnings: SkillWarning[] }` instead of `Skill[]`. This allows callers to handle skill loading warnings. ([#577](https://github.com/badlogic/pi-mono/pull/577) by [@cv](https://github.com/cv))

### Added

- `ctx.ui.getAllThemes()`, `ctx.ui.getTheme(name)`, and `ctx.ui.setTheme(name | Theme)` methods for extensions to list, load, and switch themes at runtime ([#576](https://github.com/badlogic/pi-mono/pull/576))
- `--no-tools` flag to disable all built-in tools, allowing extension-only tool setups ([#557](https://github.com/badlogic/pi-mono/pull/557) by [@cv](https://github.com/cv))
- Pluggable operations for built-in tools enabling remote execution via SSH or other transports ([#564](https://github.com/badlogic/pi-mono/issues/564)). Interfaces: `ReadOperations`, `WriteOperations`, `EditOperations`, `BashOperations`, `LsOperations`, `GrepOperations`, `FindOperations`
- `user_bash` event for intercepting user `!`/`!!` commands, allowing extensions to redirect to remote systems ([#528](https://github.com/badlogic/pi-mono/issues/528))
- `setActiveTools()` in ExtensionAPI for dynamic tool management
- Built-in renderers used automatically for tool overrides without custom `renderCall`/`renderResult`
- `ssh.ts` example: remote tool execution via `--ssh user@host:/path`
- `interactive-shell.ts` example: run interactive commands (vim, git rebase, htop) with full terminal access via `!i` prefix or auto-detection
- Wayland clipboard support for `/copy` command using wl-copy with xclip/xsel fallback ([#570](https://github.com/badlogic/pi-mono/pull/570) by [@OgulcanCelik](https://github.com/OgulcanCelik))
- **Experimental:** `ctx.ui.custom()` now accepts `{ overlay: true }` option for floating modal components that composite over existing content without clearing the screen ([#558](https://github.com/badlogic/pi-mono/pull/558) by [@nicobailon](https://github.com/nicobailon))
- `AgentSession.skills` and `AgentSession.skillWarnings` properties to access loaded skills without rediscovery ([#577](https://github.com/badlogic/pi-mono/pull/577) by [@cv](https://github.com/cv))

### Fixed

- String `systemPrompt` in `createAgentSession()` now works as a full replacement instead of having context files and skills appended, matching documented behavior ([#543](https://github.com/badlogic/pi-mono/issues/543))
- Update notification for bun binary installs now shows release download URL instead of npm command ([#567](https://github.com/badlogic/pi-mono/pull/567) by [@ferologics](https://github.com/ferologics))
- ESC key now works during "Working..." state after auto-retry ([#568](https://github.com/badlogic/pi-mono/pull/568) by [@tmustier](https://github.com/tmustier))
- Abort messages now show correct retry attempt count (e.g., "Aborted after 2 retry attempts") ([#568](https://github.com/badlogic/pi-mono/pull/568) by [@tmustier](https://github.com/tmustier))
- Fixed Antigravity provider returning 429 errors despite available quota ([#571](https://github.com/badlogic/pi-mono/pull/571) by [@ben-vargas](https://github.com/ben-vargas))
- Fixed malformed thinking text in Gemini/Antigravity responses where thinking content appeared as regular text or vice versa. Cross-model conversations now properly convert thinking blocks to plain text. ([#561](https://github.com/badlogic/pi-mono/issues/561))
- `--no-skills` flag now correctly prevents skills from loading in interactive mode ([#577](https://github.com/badlogic/pi-mono/pull/577) by [@cv](https://github.com/cv))

## [0.38.0] - 2026-01-08

### Breaking Changes

- `ctx.ui.custom()` factory signature changed from `(tui, theme, done)` to `(tui, theme, keybindings, done)` for keybinding access in custom components
- `LoadedExtension` type renamed to `Extension`
- `LoadExtensionsResult.setUIContext()` removed, replaced with `runtime: ExtensionRuntime`
- `ExtensionRunner` constructor now requires `runtime: ExtensionRuntime` as second parameter
- `ExtensionRunner.initialize()` signature changed from options object to positional params `(actions, contextActions, commandContextActions?, uiContext?)`
- `ExtensionRunner.getHasUI()` renamed to `hasUI()`
- OpenAI Codex model aliases removed (`gpt-5`, `gpt-5-mini`, `gpt-5-nano`, `codex-mini-latest`). Use canonical IDs: `gpt-5.1`, `gpt-5.1-codex-mini`, `gpt-5.2`, `gpt-5.2-codex`. ([#536](https://github.com/badlogic/pi-mono/pull/536) by [@ghoulr](https://github.com/ghoulr))

### Added

- `--no-extensions` flag to disable extension discovery while still allowing explicit `-e` paths ([#524](https://github.com/badlogic/pi-mono/pull/524) by [@cv](https://github.com/cv))
- SDK: `InteractiveMode`, `runPrintMode()`, `runRpcMode()` exported for building custom run modes. See `docs/sdk.md`.
- `PI_SKIP_VERSION_CHECK` environment variable to disable new version notifications at startup ([#549](https://github.com/badlogic/pi-mono/pull/549) by [@aos](https://github.com/aos))
- `thinkingBudgets` setting to customize token budgets per thinking level for token-based providers ([#529](https://github.com/badlogic/pi-mono/pull/529) by [@melihmucuk](https://github.com/melihmucuk))
- Extension UI dialogs (`ctx.ui.select()`, `ctx.ui.confirm()`, `ctx.ui.input()`) now support a `timeout` option with live countdown display ([#522](https://github.com/badlogic/pi-mono/pull/522) by [@nicobailon](https://github.com/nicobailon))
- Extensions can now provide custom editor components via `ctx.ui.setEditorComponent()`. See `examples/extensions/modal-editor.ts` and `docs/tui.md` Pattern 7.
- Extension factories can now be async, enabling dynamic imports and lazy-loaded dependencies ([#513](https://github.com/badlogic/pi-mono/pull/513) by [@austinm911](https://github.com/austinm911))
- `ctx.shutdown()` is now available in extension contexts for requesting a graceful shutdown. In interactive mode, shutdown is deferred until the agent becomes idle (after processing all queued steering and follow-up messages). In RPC mode, shutdown is deferred until after completing the current command response. In print mode, shutdown is a no-op as the process exits automatically when prompts complete. ([#542](https://github.com/badlogic/pi-mono/pull/542) by [@kaofelix](https://github.com/kaofelix))

### Fixed

- Default thinking level from settings now applies correctly when `enabledModels` is configured ([#540](https://github.com/badlogic/pi-mono/pull/540) by [@ferologics](https://github.com/ferologics))
- External edits to `settings.json` while pi is running are now preserved when pi saves settings ([#527](https://github.com/badlogic/pi-mono/pull/527) by [@ferologics](https://github.com/ferologics))
- Overflow-based compaction now skips if error came from a different model or was already handled by a previous compaction ([#535](https://github.com/badlogic/pi-mono/pull/535) by [@mitsuhiko](https://github.com/mitsuhiko))
- OpenAI Codex context window reduced from 400k to 272k tokens to match Codex CLI defaults and prevent 400 errors ([#536](https://github.com/badlogic/pi-mono/pull/536) by [@ghoulr](https://github.com/ghoulr))
- Context overflow detection now recognizes `context_length_exceeded` errors.
- Key presses no longer dropped when input is batched over SSH ([#538](https://github.com/badlogic/pi-mono/issues/538))
- Clipboard image support now works on Alpine Linux and other musl-based distros ([#533](https://github.com/badlogic/pi-mono/issues/533))

## [0.37.8] - 2026-01-07

## [0.37.7] - 2026-01-07

## [0.37.6] - 2026-01-06

### Added

- Extension UI dialogs (`ctx.ui.select()`, `ctx.ui.confirm()`, `ctx.ui.input()`) now accept an optional `AbortSignal` to programmatically dismiss dialogs. Useful for implementing timeouts. See `examples/extensions/timed-confirm.ts`. ([#474](https://github.com/badlogic/pi-mono/issues/474))
- HTML export now shows bridge prompts in model change messages for Codex sessions ([#510](https://github.com/badlogic/pi-mono/pull/510) by [@mitsuhiko](https://github.com/mitsuhiko))

## [0.37.5] - 2026-01-06

### Added

- ExtensionAPI: `setModel()`, `getThinkingLevel()`, `setThinkingLevel()` methods for extensions to change model and thinking level at runtime ([#509](https://github.com/badlogic/pi-mono/issues/509))
- Exported truncation utilities for custom tools: `truncateHead`, `truncateTail`, `truncateLine`, `formatSize`, `DEFAULT_MAX_BYTES`, `DEFAULT_MAX_LINES`, `TruncationOptions`, `TruncationResult`
- New example `truncated-tool.ts` demonstrating proper output truncation with custom rendering for extensions
- New example `preset.ts` demonstrating preset configurations with model/thinking/tools switching ([#347](https://github.com/badlogic/pi-mono/issues/347))
- Documentation for output truncation best practices in `docs/extensions.md`
- Exported all UI components for extensions: `ArminComponent`, `AssistantMessageComponent`, `BashExecutionComponent`, `BorderedLoader`, `BranchSummaryMessageComponent`, `CompactionSummaryMessageComponent`, `CustomEditor`, `CustomMessageComponent`, `DynamicBorder`, `ExtensionEditorComponent`, `ExtensionInputComponent`, `ExtensionSelectorComponent`, `FooterComponent`, `LoginDialogComponent`, `ModelSelectorComponent`, `OAuthSelectorComponent`, `SessionSelectorComponent`, `SettingsSelectorComponent`, `ShowImagesSelectorComponent`, `ThemeSelectorComponent`, `ThinkingSelectorComponent`, `ToolExecutionComponent`, `TreeSelectorComponent`, `UserMessageComponent`, `UserMessageSelectorComponent`, plus utilities `renderDiff`, `truncateToVisualLines`
- `docs/tui.md`: Common Patterns section with copy-paste code for SelectList, BorderedLoader, SettingsList, setStatus, setWidget, setFooter
- `docs/tui.md`: Key Rules section documenting critical patterns for extension UI development
- `docs/extensions.md`: Exhaustive example links for all ExtensionAPI methods and events
- System prompt now references `docs/tui.md` for TUI component development

## [0.37.4] - 2026-01-06

### Added

- Session picker (`pi -r`) and `--session` flag now support searching/resuming by session ID (UUID prefix) ([#495](https://github.com/badlogic/pi-mono/issues/495) by [@arunsathiya](https://github.com/arunsathiya))
- Extensions can now replace the startup header with `ctx.ui.setHeader()`, see `examples/extensions/custom-header.ts` ([#500](https://github.com/badlogic/pi-mono/pull/500) by [@tudoroancea](https://github.com/tudoroancea))

### Changed

- Startup help text: fixed misleading "ctrl+k to delete line" to "ctrl+k to delete to end"
- Startup help text and `/hotkeys`: added `!!` shortcut for running bash without adding output to context

### Fixed

- Queued steering/follow-up messages no longer wipe unsent editor input ([#503](https://github.com/badlogic/pi-mono/pull/503) by [@tmustier](https://github.com/tmustier))
- OAuth token refresh failure no longer crashes app at startup, allowing user to `/login` to re-authenticate ([#498](https://github.com/badlogic/pi-mono/issues/498))

## [0.37.3] - 2026-01-06

### Added

- Extensions can now replace the footer with `ctx.ui.setFooter()`, see `examples/extensions/custom-footer.ts` ([#481](https://github.com/badlogic/pi-mono/issues/481))
- Session ID is now forwarded to LLM providers for session-based caching (used by OpenAI Codex for prompt caching).
- Added `blockImages` setting to prevent images from being sent to LLM providers ([#492](https://github.com/badlogic/pi-mono/pull/492) by [@jsinge97](https://github.com/jsinge97))
- Extensions can now send user messages via `pi.sendUserMessage()` ([#483](https://github.com/badlogic/pi-mono/issues/483))

### Fixed

- Add `minimatch` as a direct dependency for explicit imports.
- Status bar now shows correct git branch when running in a git worktree ([#490](https://github.com/badlogic/pi-mono/pull/490) by [@kcosr](https://github.com/kcosr))
- Interactive mode: Ctrl+V clipboard image paste now works on Wayland sessions by using `wl-paste` with `xclip` fallback ([#488](https://github.com/badlogic/pi-mono/pull/488) by [@ghoulr](https://github.com/ghoulr))

## [0.37.2] - 2026-01-05

### Fixed

- Extension directories in `settings.json` now respect `package.json` manifests, matching global extension behavior ([#480](https://github.com/badlogic/pi-mono/pull/480) by [@prateekmedia](https://github.com/prateekmedia))
- Share viewer: deep links now scroll to the target message when opened via `/share`
- Bash tool now handles spawn errors gracefully instead of crashing the agent (missing cwd, invalid shell path) ([#479](https://github.com/badlogic/pi-mono/pull/479) by [@robinwander](https://github.com/robinwander))

## [0.37.1] - 2026-01-05

### Fixed

- Share viewer: copy-link buttons now generate correct URLs when session is viewed via `/share` (iframe context)

## [0.37.0] - 2026-01-05

### Added

- Share viewer: copy-link button on messages to share URLs that navigate directly to a specific message ([#477](https://github.com/badlogic/pi-mono/pull/477) by [@lockmeister](https://github.com/lockmeister))
- Extension example: add `claude-rules` to load `.claude/rules/` entries into the system prompt ([#461](https://github.com/badlogic/pi-mono/pull/461) by [@vaayne](https://github.com/vaayne))
- Headless OAuth login: all providers now show paste input for manual URL/code entry, works over SSH without DISPLAY ([#428](https://github.com/badlogic/pi-mono/pull/428) by [@ben-vargas](https://github.com/ben-vargas), [#468](https://github.com/badlogic/pi-mono/pull/468) by [@crcatala](https://github.com/crcatala))

### Changed

- OAuth login UI now uses dedicated dialog component with consistent borders
- Assume truecolor support for all terminals except `dumb`, empty, or `linux` (fixes colors over SSH)
- OpenAI Codex clean-up: removed per-thinking-level model variants, thinking level is now set separately and the provider clamps to what each model supports internally (initial implementation in [#472](https://github.com/badlogic/pi-mono/pull/472) by [@ben-vargas](https://github.com/ben-vargas))

### Fixed

- Messages submitted during compaction are queued and delivered after compaction completes, preserving steering and follow-up behavior. Extension commands execute immediately during compaction. ([#476](https://github.com/badlogic/pi-mono/pull/476) by [@tmustier](https://github.com/tmustier))
- Managed binaries (`fd`, `rg`) now stored in `~/.pi/agent/bin/` instead of `tools/`, eliminating false deprecation warnings ([#470](https://github.com/badlogic/pi-mono/pull/470) by [@mcinteerj](https://github.com/mcinteerj))
- Extensions defined in `settings.json` were not loaded ([#463](https://github.com/badlogic/pi-mono/pull/463) by [@melihmucuk](https://github.com/melihmucuk))
- OAuth refresh no longer logs users out when multiple pi instances are running ([#466](https://github.com/badlogic/pi-mono/pull/466) by [@Cursivez](https://github.com/Cursivez))
- Migration warnings now ignore `fd.exe` and `rg.exe` in `tools/` on Windows ([#458](https://github.com/badlogic/pi-mono/pull/458) by [@carlosgtrz](https://github.com/carlosgtrz))
- CI: add `examples/extensions/with-deps` to workspaces to fix typecheck ([#467](https://github.com/badlogic/pi-mono/pull/467) by [@aliou](https://github.com/aliou))
- SDK: passing `extensions: []` now disables extension discovery as documented ([#465](https://github.com/badlogic/pi-mono/pull/465) by [@aliou](https://github.com/aliou))

## [0.36.0] - 2026-01-05

### Added

- Experimental: OpenAI Codex OAuth provider support: access Codex models via ChatGPT Plus/Pro subscription using `/login openai-codex` ([#451](https://github.com/badlogic/pi-mono/pull/451) by [@kim0](https://github.com/kim0))

## [0.35.0] - 2026-01-05

This release unifies hooks and custom tools into a single "extensions" system and renames "slash commands" to "prompt templates". ([#454](https://github.com/badlogic/pi-mono/issues/454))

**Before migrating, read:**

- [docs/extensions.md](docs/extensions.md) - Full API reference
- [README.md](README.md) - Extensions section with examples
- [examples/extensions/](examples/extensions/) - Working examples

### Extensions Migration

Hooks and custom tools are now unified as **extensions**. Both were TypeScript modules exporting a factory function that receives an API object. Now there's one concept, one discovery location, one CLI flag, one settings.json entry.

**Automatic migration:**

- `commands/` directories are automatically renamed to `prompts/` on startup (both `~/.pi/agent/commands/` and `.pi/commands/`)

**Manual migration required:**

1. Move files from `hooks/` and `tools/` directories to `extensions/` (deprecation warnings shown on startup)
2. Update imports and type names in your extension code
3. Update `settings.json` if you have explicit hook and custom tool paths configured

**Directory changes:**

```
# Before
~/.pi/agent/hooks/*.ts       →  ~/.pi/agent/extensions/*.ts
~/.pi/agent/tools/*.ts       →  ~/.pi/agent/extensions/*.ts
.pi/hooks/*.ts               →  .pi/extensions/*.ts
.pi/tools/*.ts               →  .pi/extensions/*.ts
```

**Extension discovery rules** (in `extensions/` directories):

1. **Direct files:** `extensions/*.ts` or `*.js` → loaded directly
2. **Subdirectory with index:** `extensions/myext/index.ts` → loaded as single extension
3. **Subdirectory with package.json:** `extensions/myext/package.json` with `"pi"` field → loads declared paths

```json
// extensions/my-package/package.json
{
  "name": "my-extension-package",
  "dependencies": { "zod": "^3.0.0" },
  "pi": {
    "extensions": ["./src/main.ts", "./src/tools.ts"]
  }
}
```

No recursion beyond one level. Complex packages must use the `package.json` manifest. Dependencies are resolved via jiti, and extensions can be published to and installed from npm.

**Type renames:**

- `HookAPI` → `ExtensionAPI`
- `HookContext` → `ExtensionContext`
- `HookCommandContext` → `ExtensionCommandContext`
- `HookUIContext` → `ExtensionUIContext`
- `CustomToolAPI` → `ExtensionAPI` (merged)
- `CustomToolContext` → `ExtensionContext` (merged)
- `CustomToolUIContext` → `ExtensionUIContext`
- `CustomTool` → `ToolDefinition`
- `CustomToolFactory` → `ExtensionFactory`
- `HookMessage` → `CustomMessage`

**Import changes:**

```typescript
// Before (hook)
import type { HookAPI, HookContext } from "@mariozechner/pi-coding-agent";
export default function (pi: HookAPI) { ... }

// Before (custom tool)
import type { CustomToolFactory } from "@mariozechner/pi-coding-agent";
const factory: CustomToolFactory = (pi) => ({ name: "my_tool", ... });
export default factory;

// After (both are now extensions)
import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => { ... });
  pi.registerTool({ name: "my_tool", ... });
}
```

**Custom tools now have full context access.** Tools registered via `pi.registerTool()` now receive the same `ctx` object that event handlers receive. Previously, custom tools had limited context. Now all extension code shares the same capabilities:

- `pi.registerTool()` - Register tools the LLM can call
- `pi.registerCommand()` - Register commands like `/mycommand`
- `pi.registerShortcut()` - Register keyboard shortcuts (shown in `/hotkeys`)
- `pi.registerFlag()` - Register CLI flags (shown in `--help`)
- `pi.registerMessageRenderer()` - Custom TUI rendering for message types
- `pi.on()` - Subscribe to lifecycle events (tool_call, session_start, etc.)
- `pi.sendMessage()` - Inject messages into the conversation
- `pi.appendEntry()` - Persist custom data in session (survives restart/branch)
- `pi.exec()` - Run shell commands
- `pi.getActiveTools()` / `pi.setActiveTools()` - Dynamic tool enable/disable
- `pi.getAllTools()` - List all available tools
- `pi.events` - Event bus for cross-extension communication
- `ctx.ui.confirm()` / `select()` / `input()` - User prompts
- `ctx.ui.notify()` - Toast notifications
- `ctx.ui.setStatus()` - Persistent status in footer (multiple extensions can set their own)
- `ctx.ui.setWidget()` - Widget display above editor
- `ctx.ui.setTitle()` - Set terminal window title
- `ctx.ui.custom()` - Full TUI component with keyboard handling
- `ctx.ui.editor()` - Multi-line text editor with external editor support
- `ctx.sessionManager` - Read session entries, get branch history

**Settings changes:**

```json
// Before
{
  "hooks": ["./my-hook.ts"],
  "customTools": ["./my-tool.ts"]
}

// After
{
  "extensions": ["./my-extension.ts"]
}
```

**CLI changes:**

```bash
# Before
pi --hook ./safety.ts --tool ./todo.ts

# After
pi --extension ./safety.ts -e ./todo.ts
```

### Prompt Templates Migration

"Slash commands" (markdown files defining reusable prompts invoked via `/name`) are renamed to "prompt templates" to avoid confusion with extension-registered commands.

**Automatic migration:** The `commands/` directory is automatically renamed to `prompts/` on startup (if `prompts/` doesn't exist). Works for both regular directories and symlinks.

**Directory changes:**

```
~/.pi/agent/commands/*.md    →  ~/.pi/agent/prompts/*.md
.pi/commands/*.md            →  .pi/prompts/*.md
```

**SDK type renames:**

- `FileSlashCommand` → `PromptTemplate`
- `LoadSlashCommandsOptions` → `LoadPromptTemplatesOptions`

**SDK function renames:**

- `discoverSlashCommands()` → `discoverPromptTemplates()`
- `loadSlashCommands()` → `loadPromptTemplates()`
- `expandSlashCommand()` → `expandPromptTemplate()`
- `getCommandsDir()` → `getPromptsDir()`

**SDK option renames:**

- `CreateAgentSessionOptions.slashCommands` → `.promptTemplates`
- `AgentSession.fileCommands` → `.promptTemplates`
- `PromptOptions.expandSlashCommands` → `.expandPromptTemplates`

### SDK Migration

**Discovery functions:**

- `discoverAndLoadHooks()` → `discoverAndLoadExtensions()`
- `discoverAndLoadCustomTools()` → merged into `discoverAndLoadExtensions()`
- `loadHooks()` → `loadExtensions()`
- `loadCustomTools()` → merged into `loadExtensions()`

**Runner and wrapper:**

- `HookRunner` → `ExtensionRunner`
- `wrapToolsWithHooks()` → `wrapToolsWithExtensions()`
- `wrapToolWithHooks()` → `wrapToolWithExtensions()`

**CreateAgentSessionOptions:**

- `.hooks` → removed (use `.additionalExtensionPaths` for paths)
- `.additionalHookPaths` → `.additionalExtensionPaths`
- `.preloadedHooks` → `.preloadedExtensions`
- `.customTools` type changed: `Array<{ path?; tool: CustomTool }>` → `ToolDefinition[]`
- `.additionalCustomToolPaths` → merged into `.additionalExtensionPaths`
- `.slashCommands` → `.promptTemplates`

**AgentSession:**

- `.hookRunner` → `.extensionRunner`
- `.fileCommands` → `.promptTemplates`
- `.sendHookMessage()` → `.sendCustomMessage()`

### Session Migration

**Automatic.** Session version bumped from 2 to 3. Existing sessions are migrated on first load:

- Message role `"hookMessage"` → `"custom"`

### Breaking Changes

- **Settings:** `hooks` and `customTools` arrays replaced with single `extensions` array
- **CLI:** `--hook` and `--tool` flags replaced with `--extension` / `-e`
- **Directories:** `hooks/`, `tools/` → `extensions/`; `commands/` → `prompts/`
- **Types:** See type renames above
- **SDK:** See SDK migration above

### Changed

- Extensions can have their own `package.json` with dependencies (resolved via jiti)
- Documentation: `docs/hooks.md` and `docs/custom-tools.md` merged into `docs/extensions.md`
- Examples: `examples/hooks/` and `examples/custom-tools/` merged into `examples/extensions/`
- README: Extensions section expanded with custom tools, commands, events, state persistence, shortcuts, flags, and UI examples
- SDK: `customTools` option now accepts `ToolDefinition[]` directly (simplified from `Array<{ path?, tool }>`)
- SDK: `extensions` option accepts `ExtensionFactory[]` for inline extensions
- SDK: `additionalExtensionPaths` replaces both `additionalHookPaths` and `additionalCustomToolPaths`

## [0.34.2] - 2026-01-04

## [0.34.1] - 2026-01-04

### Added

- Hook API: `ctx.ui.setTitle(title)` allows hooks to set the terminal window/tab title ([#446](https://github.com/badlogic/pi-mono/pull/446) by [@aliou](https://github.com/aliou))

### Changed

- Expanded keybinding documentation to list all 32 supported symbol keys with notes on ctrl+symbol behavior ([#450](https://github.com/badlogic/pi-mono/pull/450) by [@kaofelix](https://github.com/kaofelix))

## [0.34.0] - 2026-01-04

### Added

- Hook API: `pi.getActiveTools()` and `pi.setActiveTools(toolNames)` for dynamically enabling/disabling tools from hooks
- Hook API: `pi.getAllTools()` to enumerate all configured tools (built-in via --tools or default, plus custom tools)
- Hook API: `pi.registerFlag(name, options)` and `pi.getFlag(name)` for hooks to register custom CLI flags (parsed automatically)
- Hook API: `pi.registerShortcut(shortcut, options)` for hooks to register custom keyboard shortcuts using `KeyId` (e.g., `Key.shift("p")`). Conflicts with built-in shortcuts are skipped, conflicts between hooks logged as warnings.
- Hook API: `ctx.ui.setWidget(key, content)` for status displays above the editor. Accepts either a string array or a component factory function.
- Hook API: `theme.strikethrough(text)` for strikethrough text styling
- Hook API: `before_agent_start` handlers can now return `systemPromptAppend` to dynamically append text to the system prompt for that turn. Multiple hooks' appends are concatenated.
- Hook API: `before_agent_start` handlers can now return multiple messages (all are injected, not just the first)
- `/hotkeys` command now shows hook-registered shortcuts in a separate "Hooks" section
- New example hook: `plan-mode.ts` - Claude Code-style read-only exploration mode:
  - Toggle via `/plan` command, `Shift+P` shortcut, or `--plan` CLI flag
  - Read-only tools: `read`, `bash`, `grep`, `find`, `ls` (no `edit`/`write`)
  - Bash commands restricted to non-destructive operations (blocks `rm`, `mv`, `git commit`, `npm install`, etc.)
  - Interactive prompt after each response: execute plan, stay in plan mode, or refine
  - Todo list widget showing progress with checkboxes and strikethrough for completed items
  - Each todo has a unique ID; agent marks items done by outputting `[DONE:id]`
  - Progress updates via `agent_end` hook (parses completed items from final message)
  - `/todos` command to view current plan progress
  - Shows `⏸ plan` indicator in footer when in plan mode, `📋 2/5` when executing
  - State persists across sessions (including todo progress)
- New example hook: `tools.ts` - Interactive `/tools` command to enable/disable tools with session persistence
- New example hook: `pirate.ts` - Demonstrates `systemPromptAppend` to make the agent speak like a pirate
- Tool registry now contains all built-in tools (read, bash, edit, write, grep, find, ls) even when `--tools` limits the initially active set. Hooks can enable any tool from the registry via `pi.setActiveTools()`.
- System prompt now automatically rebuilds when tools change via `setActiveTools()`, updating tool descriptions and guidelines to match the new tool set
- Hook errors now display full stack traces for easier debugging
- Event bus (`pi.events`) for tool/hook communication: shared pub/sub between custom tools and hooks
- Custom tools now have `pi.sendMessage()` to send messages directly to the agent session without needing the event bus
- `sendMessage()` supports `deliverAs: "nextTurn"` to queue messages for the next user prompt

### Changed

- Removed image placeholders after copy & paste, replaced with inserting image file paths directly. ([#442](https://github.com/badlogic/pi-mono/pull/442) by [@mitsuhiko](https://github.com/mitsuhiko))

### Fixed

- Fixed potential text decoding issues in bash executor by using streaming TextDecoder instead of Buffer.toString()
- External editor (Ctrl-G) now shows full pasted content instead of `[paste #N ...]` placeholders ([#444](https://github.com/badlogic/pi-mono/pull/444) by [@aliou](https://github.com/aliou))

## [0.33.0] - 2026-01-04

### Breaking Changes

- **Key detection functions removed from `@mariozechner/pi-tui`**: All `isXxx()` key detection functions (`isEnter()`, `isEscape()`, `isCtrlC()`, etc.) have been removed. Use `matchesKey(data, keyId)` instead (e.g., `matchesKey(data, "enter")`, `matchesKey(data, "ctrl+c")`). This affects hooks and custom tools that use `ctx.ui.custom()` with keyboard input handling. ([#405](https://github.com/badlogic/pi-mono/pull/405))

### Added

- Clipboard image paste support via `Ctrl+V`. Images are saved to a temp file and attached to the message. Works on macOS, Windows, and Linux (X11). ([#419](https://github.com/badlogic/pi-mono/issues/419))
- Configurable keybindings via `~/.pi/agent/keybindings.json`. All keyboard shortcuts (editor navigation, deletion, app actions like model cycling, etc.) can now be customized. Supports multiple bindings per action. ([#405](https://github.com/badlogic/pi-mono/pull/405) by [@hjanuschka](https://github.com/hjanuschka))
- `/quit` and `/exit` slash commands to gracefully exit the application. Unlike double Ctrl+C, these properly await hook and custom tool cleanup handlers before exiting. ([#426](https://github.com/badlogic/pi-mono/pull/426) by [@ben-vargas](https://github.com/ben-vargas))

### Fixed

- Subagent example README referenced incorrect filename `subagent.ts` instead of `index.ts` ([#427](https://github.com/badlogic/pi-mono/pull/427) by [@Whamp](https://github.com/Whamp))

## [0.32.3] - 2026-01-03

### Fixed

- `--list-models` no longer shows Google Vertex AI models without explicit authentication configured
- JPEG/GIF/WebP images not displaying in terminals using Kitty graphics protocol (Kitty, Ghostty, WezTerm). The protocol requires PNG format, so non-PNG images are now converted before display.
- Version check URL typo preventing update notifications from working ([#423](https://github.com/badlogic/pi-mono/pull/423) by [@skuridin](https://github.com/skuridin))
- Large images exceeding Anthropic's 5MB limit now retry with progressive quality/size reduction ([#424](https://github.com/badlogic/pi-mono/pull/424) by [@mitsuhiko](https://github.com/mitsuhiko))

## [0.32.2] - 2026-01-03

### Added

- `$ARGUMENTS` syntax for custom slash commands as alternative to `$@` for all arguments joined. Aligns with patterns used by Claude, Codex, and OpenCode. Both syntaxes remain fully supported. ([#418](https://github.com/badlogic/pi-mono/pull/418) by [@skuridin](https://github.com/skuridin))

### Changed

- **Slash commands and hook commands now work during streaming**: Previously, using a slash command or hook command while the agent was streaming would crash with "Agent is already processing". Now:
  - Hook commands execute immediately (they manage their own LLM interaction via `pi.sendMessage()`)
  - File-based slash commands are expanded and queued via steer/followUp
  - `steer()` and `followUp()` now expand file-based slash commands and error on hook commands (hook commands cannot be queued)
  - `prompt()` accepts new `streamingBehavior` option (`"steer"` or `"followUp"`) to specify queueing behavior during streaming
  - RPC `prompt` command now accepts optional `streamingBehavior` field
    ([#420](https://github.com/badlogic/pi-mono/issues/420))

### Fixed

- Slash command argument substitution now processes positional arguments (`$1`, `$2`, etc.) before all-arguments (`$@`, `$ARGUMENTS`) to prevent recursive substitution when argument values contain dollar-digit patterns like `$100`. ([#418](https://github.com/badlogic/pi-mono/pull/418) by [@skuridin](https://github.com/skuridin))

## [0.32.1] - 2026-01-03

### Added

- Shell commands without context contribution: use `!!command` to execute a bash command that is shown in the TUI and saved to session history but excluded from LLM context. Useful for running commands you don't want the AI to see. ([#414](https://github.com/badlogic/pi-mono/issues/414))

### Fixed

- Edit tool diff not displaying in TUI due to race condition between async preview computation and tool execution

## [0.32.0] - 2026-01-03

### Breaking Changes

- **Queue API replaced with steer/followUp**: The `queueMessage()` method has been split into two methods with different delivery semantics ([#403](https://github.com/badlogic/pi-mono/issues/403)):
  - `steer(text)`: Interrupts the agent mid-run (Enter while streaming). Delivered after current tool execution.
  - `followUp(text)`: Waits until the agent finishes (Alt+Enter while streaming). Delivered only when agent stops.
- **Settings renamed**: `queueMode` setting renamed to `steeringMode`. Added new `followUpMode` setting. Old settings.json files are migrated automatically.
- **AgentSession methods renamed**:
  - `queueMessage()` → `steer()` and `followUp()`
  - `queueMode` getter → `steeringMode` and `followUpMode` getters
  - `setQueueMode()` → `setSteeringMode()` and `setFollowUpMode()`
  - `queuedMessageCount` → `pendingMessageCount`
  - `getQueuedMessages()` → `getSteeringMessages()` and `getFollowUpMessages()`
  - `clearQueue()` now returns `{ steering: string[], followUp: string[] }`
  - `hasQueuedMessages()` → `hasPendingMessages()`
- **Hook API signature changed**: `pi.sendMessage()` second parameter changed from `triggerTurn?: boolean` to `options?: { triggerTurn?, deliverAs? }`. Use `deliverAs: "followUp"` for follow-up delivery. Affects both hooks and internal `sendHookMessage()` method.
- **RPC API changes**:
  - `queue_message` command → `steer` and `follow_up` commands
  - `set_queue_mode` command → `set_steering_mode` and `set_follow_up_mode` commands
  - `RpcSessionState.queueMode` → `steeringMode` and `followUpMode`
- **Settings UI**: "Queue mode" setting split into "Steering mode" and "Follow-up mode"

### Added

- Configurable double-escape action: choose whether double-escape with empty editor opens `/tree` (default) or `/branch`. Configure via `/settings` or `doubleEscapeAction` in settings.json ([#404](https://github.com/badlogic/pi-mono/issues/404))
- Vertex AI provider (`google-vertex`): access Gemini models via Google Cloud Vertex AI using Application Default Credentials ([#300](https://github.com/badlogic/pi-mono/pull/300) by [@default-anton](https://github.com/default-anton))
- Built-in provider overrides in `models.json`: override just `baseUrl` to route a built-in provider through a proxy while keeping all its models, or define `models` to fully replace the provider ([#406](https://github.com/badlogic/pi-mono/pull/406) by [@yevhen](https://github.com/yevhen))
- Automatic image resizing: images larger than 2000x2000 are resized for better model compatibility. Original dimensions are injected into the prompt. Controlled via `/settings` or `images.autoResize` in settings.json. ([#402](https://github.com/badlogic/pi-mono/pull/402) by [@mitsuhiko](https://github.com/mitsuhiko))
- Alt+Enter keybind to queue follow-up messages while agent is streaming
- `Theme` and `ThemeColor` types now exported for hooks using `ctx.ui.custom()`
- Terminal window title now displays "pi - dirname" to identify which project session you're in ([#407](https://github.com/badlogic/pi-mono/pull/407) by [@kaofelix](https://github.com/kaofelix))

### Changed

- Editor component now uses word wrapping instead of character-level wrapping for better readability ([#382](https://github.com/badlogic/pi-mono/pull/382) by [@nickseelert](https://github.com/nickseelert))

### Fixed

- `/model` selector now opens instantly instead of waiting for OAuth token refresh. Token refresh is deferred until a model is actually used.
- Shift+Space, Shift+Backspace, and Shift+Delete now work correctly in Kitty-protocol terminals (Kitty, WezTerm, etc.) instead of being silently ignored ([#411](https://github.com/badlogic/pi-mono/pull/411) by [@nathyong](https://github.com/nathyong))
- `AgentSession.prompt()` now throws if called while the agent is already streaming, preventing race conditions. Use `steer()` or `followUp()` to queue messages during streaming.
- Ctrl+C now works like Escape in selector components, so mashing Ctrl+C will eventually close the program ([#400](https://github.com/badlogic/pi-mono/pull/400) by [@mitsuhiko](https://github.com/mitsuhiko))

## [0.31.1] - 2026-01-02

### Fixed

- Model selector no longer allows negative index when pressing arrow keys before models finish loading ([#398](https://github.com/badlogic/pi-mono/pull/398) by [@mitsuhiko](https://github.com/mitsuhiko))
- Type guard functions (`isBashToolResult`, etc.) now exported at runtime, not just in type declarations ([#397](https://github.com/badlogic/pi-mono/issues/397))

## [0.31.0] - 2026-01-02

This release introduces session trees for in-place branching, major API changes to hooks and custom tools, and structured compaction with file tracking.

### Session Tree

Sessions now use a tree structure with `id`/`parentId` fields. This enables in-place branching: navigate to any previous point with `/tree`, continue from there, and switch between branches while preserving all history in a single file.

**Existing sessions are automatically migrated** (v1 → v2) on first load. No manual action required.

New entry types: `BranchSummaryEntry` (context from abandoned branches), `CustomEntry` (hook state), `CustomMessageEntry` (hook-injected messages), `LabelEntry` (bookmarks).

See [docs/session.md](docs/session.md) for the file format and `SessionManager` API.

### Hooks Migration

The hooks API has been restructured with more granular events and better session access.

**Type renames:**

- `HookEventContext` → `HookContext`
- `HookCommandContext` is now a new interface extending `HookContext` with session control methods

**Event changes:**

- The monolithic `session` event is now split into granular events: `session_start`, `session_before_switch`, `session_switch`, `session_before_branch`, `session_branch`, `session_before_compact`, `session_compact`, `session_shutdown`
- `session_before_switch` and `session_switch` events now include `reason: "new" | "resume"` to distinguish between `/new` and `/resume`
- New `session_before_tree` and `session_tree` events for `/tree` navigation (hook can provide custom branch summary)
- New `before_agent_start` event: inject messages before the agent loop starts
- New `context` event: modify messages non-destructively before each LLM call
- Session entries are no longer passed in events. Use `ctx.sessionManager.getEntries()` or `ctx.sessionManager.getBranch()` instead

**API changes:**

- `pi.send(text, attachments?)` → `pi.sendMessage(message, triggerTurn?)` (creates `CustomMessageEntry`)
- New `pi.appendEntry(customType, data?)` for hook state persistence (not in LLM context)
- New `pi.registerCommand(name, options)` for custom slash commands (handler receives `HookCommandContext`)
- New `pi.registerMessageRenderer(customType, renderer)` for custom TUI rendering
- New `ctx.isIdle()`, `ctx.abort()`, `ctx.hasQueuedMessages()` for agent state (available in all events)
- New `ctx.ui.editor(title, prefill?)` for multi-line text editing with Ctrl+G external editor support
- New `ctx.ui.custom(component)` for full TUI component rendering with keyboard focus
- New `ctx.ui.setStatus(key, text)` for persistent status text in footer (multiple hooks can set their own)
- New `ctx.ui.theme` getter for styling text with theme colors
- `ctx.exec()` moved to `pi.exec()`
- `ctx.sessionFile` → `ctx.sessionManager.getSessionFile()`
- New `ctx.modelRegistry` and `ctx.model` for API key resolution

**HookCommandContext (slash commands only):**

- `ctx.waitForIdle()` - wait for agent to finish streaming
- `ctx.newSession(options?)` - create new sessions with optional setup callback
- `ctx.fork(entryId) - fork from a specific entry, creating a new session file
- `ctx.navigateTree(targetId, options?)` - navigate the session tree

These methods are only on `HookCommandContext` (not `HookContext`) because they can deadlock if called from event handlers that run inside the agent loop.

**Removed:**

- `hookTimeout` setting (hooks no longer have timeouts; use Ctrl+C to abort)
- `resolveApiKey` parameter (use `ctx.modelRegistry.getApiKey(model)`)

See [docs/hooks.md](docs/hooks.md) and [examples/hooks/](examples/hooks/) for the current API.

### Custom Tools Migration

The custom tools API has been restructured to mirror the hooks pattern with a context object.

**Type renames:**

- `CustomAgentTool` → `CustomTool`
- `ToolAPI` → `CustomToolAPI`
- `ToolContext` → `CustomToolContext`
- `ToolSessionEvent` → `CustomToolSessionEvent`

**Execute signature changed:**

```typescript
// Before (v0.30.2)
execute(toolCallId, params, signal, onUpdate)

// After
execute(toolCallId, params, onUpdate, ctx, signal?)
```

The new `ctx: CustomToolContext` provides `sessionManager`, `modelRegistry`, `model`, and agent state methods:

- `ctx.isIdle()` - check if agent is streaming
- `ctx.hasQueuedMessages()` - check if user has queued messages (skip interactive prompts)
- `ctx.abort()` - abort current operation (fire-and-forget)

**Session event changes:**

- `CustomToolSessionEvent` now only has `reason` and `previousSessionFile`
- Session entries are no longer in the event. Use `ctx.sessionManager.getBranch()` or `ctx.sessionManager.getEntries()` to reconstruct state
- Reasons: `"start" | "switch" | "branch" | "tree" | "shutdown"` (no separate `"new"` reason; `/new` triggers `"switch"`)
- `dispose()` method removed. Use `onSession` with `reason: "shutdown"` for cleanup

See [docs/custom-tools.md](docs/custom-tools.md) and [examples/custom-tools/](examples/custom-tools/) for the current API.

### SDK Migration

**Type changes:**

- `CustomAgentTool` → `CustomTool`
- `AppMessage` → `AgentMessage`
- `sessionFile` returns `string | undefined` (was `string | null`)
- `model` returns `Model | undefined` (was `Model | null`)
- `Attachment` type removed. Use `ImageContent` from `@mariozechner/pi-ai` instead. Add images directly to message content arrays.

**AgentSession API:**

- `branch(entryIndex: number)` → `branch(entryId: string)`
- `getUserMessagesForBranching()` returns `{ entryId, text }` instead of `{ entryIndex, text }`
- `reset()` → `newSession(options?)` where options has optional `parentSession` for lineage tracking
- `newSession()` and `switchSession()` now return `Promise<boolean>` (false if cancelled by hook)
- New `navigateTree(targetId, options?)` for in-place tree navigation

**Hook integration:**

- New `sendHookMessage(message, triggerTurn?)` for hook message injection

**SessionManager API:**

- Method renames: `saveXXX()` → `appendXXX()` (e.g., `appendMessage`, `appendCompaction`)
- `branchInPlace()` → `branch()`
- `reset()` → `newSession(options?)` with optional `parentSession` for lineage tracking
- `createBranchedSessionFromEntries(entries, index)` → `createBranchedSession(leafId)`
- `SessionHeader.branchedFrom` → `SessionHeader.parentSession`
- `saveCompaction(entry)` → `appendCompaction(summary, firstKeptEntryId, tokensBefore, details?)`
- `getEntries()` now excludes the session header (use `getHeader()` separately)
- `getSessionFile()` returns `string | undefined` (undefined for in-memory sessions)
- New tree methods: `getTree()`, `getBranch()`, `getLeafId()`, `getLeafEntry()`, `getEntry()`, `getChildren()`, `getLabel()`
- New append methods: `appendCustomEntry()`, `appendCustomMessageEntry()`, `appendLabelChange()`
- New branch methods: `branch(entryId)`, `branchWithSummary()`

**ModelRegistry (new):**

`ModelRegistry` is a new class that manages model discovery and API key resolution. It combines built-in models with custom models from `models.json` and resolves API keys via `AuthStorage`.

```typescript
import {
  discoverAuthStorage,
  discoverModels,
} from "@mariozechner/pi-coding-agent";

const authStorage = discoverAuthStorage(); // ~/.pi/agent/auth.json
const modelRegistry = discoverModels(authStorage); // + ~/.pi/agent/models.json

// Get all models (built-in + custom)
const allModels = modelRegistry.getAll();

// Get only models with valid API keys
const available = await modelRegistry.getAvailable();

// Find specific model
const model = modelRegistry.find("anthropic", "claude-sonnet-4-20250514");

// Get API key for a model
const apiKey = await modelRegistry.getApiKey(model);
```

This replaces the old `resolveApiKey` callback pattern. Hooks and custom tools access it via `ctx.modelRegistry`.

**Renamed exports:**

- `messageTransformer` → `convertToLlm`
- `SessionContext` alias `LoadedSession` removed

See [docs/sdk.md](docs/sdk.md) and [examples/sdk/](examples/sdk/) for the current API.

### RPC Migration

**Session commands:**

- `reset` command → `new_session` command with optional `parentSession` field

**Branching commands:**

- `branch` command: `entryIndex` → `entryId`
- `get_branch_messages` response: `entryIndex` → `entryId`

**Type changes:**

- Messages are now `AgentMessage` (was `AppMessage`)
- `prompt` command: `attachments` field replaced with `images` field using `ImageContent` format

**Compaction events:**

- `auto_compaction_start` now includes `reason` field (`"threshold"` or `"overflow"`)
- `auto_compaction_end` now includes `willRetry` field
- `compact` response includes full `CompactionResult` (`summary`, `firstKeptEntryId`, `tokensBefore`, `details`)

See [docs/rpc.md](docs/rpc.md) for the current protocol.

### Structured Compaction

Compaction and branch summarization now use a structured output format:

- Clear sections: Goal, Progress, Key Information, File Operations
- File tracking: `readFiles` and `modifiedFiles` arrays in `details`, accumulated across compactions
- Conversations are serialized to text before summarization to prevent the model from "continuing" them

The `before_compact` and `before_tree` hook events allow custom compaction implementations. See [docs/compaction.md](docs/compaction.md).

### Interactive Mode

**`/tree` command:**

- Navigate the full session tree in-place
- Search by typing, page with ←/→
- Filter modes (Ctrl+O): default → no-tools → user-only → labeled-only → all
- Press `l` to label entries as bookmarks
- Selecting a branch switches context and optionally injects a summary of the abandoned branch

**Entry labels:**

- Bookmark any entry via `/tree` → select → `l`
- Labels appear in tree view and persist as `LabelEntry`

**Theme changes (breaking for custom themes):**

Custom themes must add these new color tokens or they will fail to load:

- `selectedBg`: background for selected/highlighted items in tree selector and other components
- `customMessageBg`: background for hook-injected messages (`CustomMessageEntry`)
- `customMessageText`: text color for hook messages
- `customMessageLabel`: label color for hook messages (the `[customType]` prefix)

Total color count increased from 46 to 50. See [docs/themes.md](docs/themes.md) for the full color list and copy values from the built-in dark/light themes.

**Settings:**

- `enabledModels`: allowlist models in `settings.json` (same format as `--models` CLI)

### Added

- `ctx.ui.setStatus(key, text)` for hooks to display persistent status text in the footer ([#385](https://github.com/badlogic/pi-mono/pull/385) by [@prateekmedia](https://github.com/prateekmedia))
- `ctx.ui.theme` getter for styling status text and other output with theme colors
- `/share` command to upload session as a secret GitHub gist and get a shareable URL via pi.dev ([#380](https://github.com/badlogic/pi-mono/issues/380))
- HTML export now includes a tree visualization sidebar for navigating session branches ([#375](https://github.com/badlogic/pi-mono/issues/375))
- HTML export supports keyboard shortcuts: Ctrl+T to toggle thinking blocks, Ctrl+O to toggle tool outputs
- HTML export supports theme-configurable background colors via optional `export` section in theme JSON ([#387](https://github.com/badlogic/pi-mono/pull/387) by [@mitsuhiko](https://github.com/mitsuhiko))
- HTML export syntax highlighting now uses theme colors and matches TUI rendering
- **Snake game example hook**: Demonstrates `ui.custom()`, `registerCommand()`, and session persistence. See [examples/hooks/snake.ts](examples/hooks/snake.ts).
- **`thinkingText` theme token**: Configurable color for thinking block text. ([#366](https://github.com/badlogic/pi-mono/pull/366) by [@paulbettner](https://github.com/paulbettner))

### Changed

- **Entry IDs**: Session entries now use short 8-character hex IDs instead of full UUIDs
- **API key priority**: `ANTHROPIC_OAUTH_TOKEN` now takes precedence over `ANTHROPIC_API_KEY`
- HTML export template split into separate files (template.html, template.css, template.js) for easier maintenance

### Fixed

- HTML export now properly sanitizes user messages containing HTML tags like `<style>` that could break DOM rendering
- Crash when displaying bash output containing Unicode format characters like U+0600-U+0604 ([#372](https://github.com/badlogic/pi-mono/pull/372) by [@HACKE-RC](https://github.com/HACKE-RC))
- **Footer shows full session stats**: Token usage and cost now include all messages, not just those after compaction. ([#322](https://github.com/badlogic/pi-mono/issues/322))
- **Status messages spam chat log**: Rapidly changing settings (e.g., thinking level via Shift+Tab) would add multiple status lines. Sequential status updates now coalesce into a single line. ([#365](https://github.com/badlogic/pi-mono/pull/365) by [@paulbettner](https://github.com/paulbettner))
- **Toggling thinking blocks during streaming shows nothing**: Pressing Ctrl+T while streaming would hide the current message until streaming completed.
- **Resuming session resets thinking level to off**: Initial model and thinking level were not saved to session file, causing `--resume`/`--continue` to default to `off`. ([#342](https://github.com/badlogic/pi-mono/issues/342) by [@aliou](https://github.com/aliou))
- **Hook `tool_result` event ignores errors from custom tools**: The `tool_result` hook event was never emitted when tools threw errors, and always had `isError: false` for successful executions. Now emits the event with correct `isError` value in both success and error cases. ([#374](https://github.com/badlogic/pi-mono/issues/374) by [@nicobailon](https://github.com/nicobailon))
- **Edit tool fails on Windows due to CRLF line endings**: Files with CRLF line endings now match correctly when LLMs send LF-only text. Line endings are normalized before matching and restored to original style on write. ([#355](https://github.com/badlogic/pi-mono/issues/355) by [@Pratham-Dubey](https://github.com/Pratham-Dubey))
- **Edit tool fails on files with UTF-8 BOM**: Files with UTF-8 BOM marker could cause "text not found" errors since the LLM doesn't include the invisible BOM character. BOM is now stripped before matching and restored on write. ([#394](https://github.com/badlogic/pi-mono/pull/394) by [@prathamdby](https://github.com/prathamdby))
- **Use bash instead of sh on Unix**: Fixed shell commands using `/bin/sh` instead of `/bin/bash` on Unix systems. ([#328](https://github.com/badlogic/pi-mono/pull/328) by [@dnouri](https://github.com/dnouri))
- **OAuth login URL clickable**: Made OAuth login URLs clickable in terminal. ([#349](https://github.com/badlogic/pi-mono/pull/349) by [@Cursivez](https://github.com/Cursivez))
- **Improved error messages**: Better error messages when `apiKey` or `model` are missing. ([#346](https://github.com/badlogic/pi-mono/pull/346) by [@ronyrus](https://github.com/ronyrus))
- **Session file validation**: `findMostRecentSession()` now validates session headers before returning, preventing non-session JSONL files from being loaded
- **Compaction error handling**: `generateSummary()` and `generateTurnPrefixSummary()` now throw on LLM errors instead of returning empty strings
- **Compaction with branched sessions**: Fixed compaction incorrectly including entries from abandoned branches, causing token overflow errors. Compaction now uses `sessionManager.getPath()` to work only on the current branch path, eliminating 80+ lines of duplicate entry collection logic between `prepareCompaction()` and `compact()`
- **enabledModels glob patterns**: `--models` and `enabledModels` now support glob patterns like `github-copilot/*` or `*sonnet*`. Previously, patterns were only matched literally or via substring search. ([#337](https://github.com/badlogic/pi-mono/issues/337))

## [0.30.2] - 2025-12-26

### Changed

- **Consolidated migrations**: Moved auth migration from `AuthStorage.migrateLegacy()` to new `migrations.ts` module.

## [0.30.1] - 2025-12-26

### Fixed

- **Sessions saved to wrong directory**: In v0.30.0, sessions were being saved to `~/.pi/agent/` instead of `~/.pi/agent/sessions/<encoded-cwd>/`, breaking `--resume` and `/resume`. Misplaced sessions are automatically migrated on startup. ([#320](https://github.com/badlogic/pi-mono/issues/320) by [@aliou](https://github.com/aliou))
- **Custom system prompts missing context**: When using a custom system prompt string, project context files (AGENTS.md), skills, date/time, and working directory were not appended. ([#321](https://github.com/badlogic/pi-mono/issues/321))

## [0.30.0] - 2025-12-25

### Breaking Changes

- **SessionManager API**: The second parameter of `create()`, `continueRecent()`, and `list()` changed from `agentDir` to `sessionDir`. When provided, it specifies the session directory directly (no cwd encoding). When omitted, uses default (`~/.pi/agent/sessions/<encoded-cwd>/`). `open()` no longer takes `agentDir`. ([#313](https://github.com/badlogic/pi-mono/pull/313))

### Added

- **`--session-dir` flag**: Use a custom directory for sessions instead of the default `~/.pi/agent/sessions/<encoded-cwd>/`. Works with `-c` (continue) and `-r` (resume) flags. ([#313](https://github.com/badlogic/pi-mono/pull/313) by [@scutifer](https://github.com/scutifer))
- **Reverse model cycling and model selector**: Shift+Ctrl+P cycles models backward, Ctrl+L opens model selector (retaining text in editor). ([#315](https://github.com/badlogic/pi-mono/pull/315) by [@mitsuhiko](https://github.com/mitsuhiko))

## [0.29.1] - 2025-12-25

### Added

- **Automatic custom system prompt loading**: Pi now auto-loads `SYSTEM.md` files to replace the default system prompt. Project-local `.pi/SYSTEM.md` takes precedence over global `~/.pi/agent/SYSTEM.md`. CLI `--system-prompt` flag overrides both. ([#309](https://github.com/badlogic/pi-mono/issues/309))
- **Unified `/settings` command**: New settings menu consolidating thinking level, theme, queue mode, auto-compact, show images, hide thinking, and collapse changelog. Replaces individual `/thinking`, `/queue`, `/theme`, `/autocompact`, and `/show-images` commands. ([#310](https://github.com/badlogic/pi-mono/issues/310))

### Fixed

- **Custom tools/hooks with typebox subpath imports**: Fixed jiti alias for `@sinclair/typebox` to point to package root instead of entry file, allowing imports like `@sinclair/typebox/compiler` to resolve correctly. ([#311](https://github.com/badlogic/pi-mono/issues/311) by [@kim0](https://github.com/kim0))

## [0.29.0] - 2025-12-25

### Breaking Changes

- **Renamed `/clear` to `/new`**: The command to start a fresh session is now `/new`. Hook event reasons `before_clear`/`clear` are now `before_new`/`new`. Merry Christmas [@mitsuhiko](https://github.com/mitsuhiko)! ([#305](https://github.com/badlogic/pi-mono/pull/305))

### Added

- **Auto-space before pasted file paths**: When pasting a file path (starting with `/`, `~`, or `.`) after a word character, a space is automatically prepended. ([#307](https://github.com/badlogic/pi-mono/pull/307) by [@mitsuhiko](https://github.com/mitsuhiko))
- **Word navigation in input fields**: Added Ctrl+Left/Right and Alt+Left/Right for word-by-word cursor movement. ([#306](https://github.com/badlogic/pi-mono/pull/306) by [@kim0](https://github.com/kim0))
- **Full Unicode input**: Input fields now accept Unicode characters beyond ASCII. ([#306](https://github.com/badlogic/pi-mono/pull/306) by [@kim0](https://github.com/kim0))

### Fixed

- **Readline-style Ctrl+W**: Now skips trailing whitespace before deleting the preceding word, matching standard readline behavior. ([#306](https://github.com/badlogic/pi-mono/pull/306) by [@kim0](https://github.com/kim0))

## [0.28.0] - 2025-12-25

### Changed

- **Credential storage refactored**: API keys and OAuth tokens are now stored in `~/.pi/agent/auth.json` instead of `oauth.json` and `settings.json`. Existing credentials are automatically migrated on first run. ([#296](https://github.com/badlogic/pi-mono/issues/296))

- **SDK API changes** ([#296](https://github.com/badlogic/pi-mono/issues/296)):

  - Added `AuthStorage` class for credential management (API keys and OAuth tokens)
  - Added `ModelRegistry` class for model discovery and API key resolution
  - Added `discoverAuthStorage()` and `discoverModels()` discovery functions
  - `createAgentSession()` now accepts `authStorage` and `modelRegistry` options
  - Removed `configureOAuthStorage()`, `defaultGetApiKey()`, `findModel()`, `discoverAvailableModels()`
  - Removed `getApiKey` callback option (use `AuthStorage.setRuntimeApiKey()` for runtime overrides)
  - Use `getModel()` from `@mariozechner/pi-ai` for built-in models, `modelRegistry.find()` for custom models + built-in models
  - See updated [SDK documentation](docs/sdk.md) and [README](README.md)

- **Settings changes**: Removed `apiKeys` from `settings.json`. Use `auth.json` instead. ([#296](https://github.com/badlogic/pi-mono/issues/296))

### Fixed

- **Duplicate skill warnings for symlinks**: Skills loaded via symlinks pointing to the same file are now silently deduplicated instead of showing name collision warnings. ([#304](https://github.com/badlogic/pi-mono/pull/304) by [@mitsuhiko](https://github.com/mitsuhiko))

## [0.27.9] - 2025-12-24

### Fixed

- **Model selector and --list-models with settings.json API keys**: Models with API keys configured in settings.json (but not in environment variables) now properly appear in the /model selector and `--list-models` output. ([#295](https://github.com/badlogic/pi-mono/issues/295))

## [0.27.8] - 2025-12-24

### Fixed

- **API key priority**: OAuth tokens now take priority over settings.json API keys. Previously, an API key in settings.json would trump OAuth, causing users logged in with a plan (unlimited tokens) to be billed via PAYG instead.

## [0.27.7] - 2025-12-24

### Fixed

- **Thinking tag leakage**: Fixed Claude mimicking literal `</thinking>` tags in responses. Unsigned thinking blocks (from aborted streams) are now converted to plain text without `<thinking>` tags. The TUI still displays them as thinking blocks. ([#302](https://github.com/badlogic/pi-mono/pull/302) by [@nicobailon](https://github.com/nicobailon))

## [0.27.6] - 2025-12-24

### Added

- **Compaction hook improvements**: The `before_compact` session event now includes:

  - `previousSummary`: Summary from the last compaction (if any), so hooks can preserve accumulated context
  - `messagesToKeep`: Messages that will be kept after the summary (recent turns), in addition to `messagesToSummarize`
  - `resolveApiKey`: Function to resolve API keys for any model (checks settings, OAuth, env vars)
  - Removed `apiKey` string in favor of `resolveApiKey` for more flexibility

- **SessionManager API cleanup**:
  - Renamed `loadSessionFromEntries()` to `buildSessionContext()` (builds LLM context from entries, handling compaction)
  - Renamed `loadEntries()` to `getEntries()` (returns defensive copy of all session entries)
  - Added `buildSessionContext()` method to SessionManager

## [0.27.5] - 2025-12-24

### Added

- **HTML export syntax highlighting**: Code blocks in markdown and tool outputs (read, write) now have syntax highlighting using highlight.js with theme-aware colors matching the TUI.
- **HTML export improvements**: Render markdown server-side using marked (tables, headings, code blocks, etc.), honor user's chosen theme (light/dark), add image rendering for user messages, and style code blocks with TUI-like language markers. ([@scutifer](https://github.com/scutifer))

### Fixed

- **Ghostty inline images in tmux**: Fixed terminal detection for Ghostty when running inside tmux by checking `GHOSTTY_RESOURCES_DIR` env var. ([#299](https://github.com/badlogic/pi-mono/pull/299) by [@nicobailon](https://github.com/nicobailon))

## [0.27.4] - 2025-12-24

### Fixed

- **Symlinked skill directories**: Skills in symlinked directories (e.g., `~/.pi/agent/skills/my-skills -> /path/to/skills`) are now correctly discovered and loaded.

## [0.27.3] - 2025-12-24

### Added

- **API keys in settings.json**: Store API keys in `~/.pi/agent/settings.json` under the `apiKeys` field (e.g., `{ "apiKeys": { "anthropic": "sk-..." } }`). Settings keys take priority over environment variables. ([#295](https://github.com/badlogic/pi-mono/issues/295))

### Fixed

- **Allow startup without API keys**: Interactive mode no longer throws when no API keys are configured. Users can now start the agent and use `/login` to authenticate. ([#288](https://github.com/badlogic/pi-mono/issues/288))
- **`--system-prompt` file path support**: The `--system-prompt` argument now correctly resolves file paths (like `--append-system-prompt` already did). ([#287](https://github.com/badlogic/pi-mono/pull/287) by [@scutifer](https://github.com/scutifer))

## [0.27.2] - 2025-12-23

### Added

- **Skip conversation restore on branch**: Hooks can return `{ skipConversationRestore: true }` from `before_branch` to create the branched session file without restoring conversation messages. Useful for checkpoint hooks that restore files separately. ([#286](https://github.com/badlogic/pi-mono/pull/286) by [@nicobarray](https://github.com/nicobarray))

## [0.27.1] - 2025-12-22

### Fixed

- **Skill discovery performance**: Skip `node_modules` directories when recursively scanning for skills. Fixes ~60ms startup delay when skill directories contain npm dependencies.

### Added

- **Startup timing instrumentation**: Set `PI_TIMING=1` to see startup performance breakdown (interactive mode only).

## [0.27.0] - 2025-12-22

### Breaking

- **Session hooks API redesign**: Merged `branch` event into `session` event. `BranchEvent`, `BranchEventResult` types and `pi.on("branch", ...)` removed. Use `pi.on("session", ...)` with `reason: "before_branch" | "branch"` instead. `AgentSession.branch()` returns `{ cancelled }` instead of `{ skipped }`. `AgentSession.reset()` and `switchSession()` now return `boolean` (false if cancelled by hook). RPC commands `reset`, `switch_session`, and `branch` now include `cancelled` in response data. ([#278](https://github.com/badlogic/pi-mono/issues/278))

### Added

- **Session lifecycle hooks**: Added `before_*` variants (`before_switch`, `before_clear`, `before_branch`) that fire before actions and can be cancelled with `{ cancel: true }`. Added `shutdown` reason for graceful exit handling. ([#278](https://github.com/badlogic/pi-mono/issues/278))

### Fixed

- **File tab completion display**: File paths no longer get cut off early. Folders now show trailing `/` and removed redundant "directory"/"file" labels to maximize horizontal space. ([#280](https://github.com/badlogic/pi-mono/issues/280))

- **Bash tool visual line truncation**: Fixed bash tool output in collapsed mode to use visual line counting (accounting for line wrapping) instead of logical line counting. Now consistent with bash-execution.ts behavior. Extracted shared `truncateToVisualLines` utility. ([#275](https://github.com/badlogic/pi-mono/issues/275))

## [0.26.1] - 2025-12-22

### Fixed

- **SDK tools respect cwd**: Core tools (bash, read, edit, write, grep, find, ls) now properly use the `cwd` option from `createAgentSession()`. Added tool factory functions (`createBashTool`, `createReadTool`, etc.) for SDK users who specify custom `cwd` with explicit tools. ([#279](https://github.com/badlogic/pi-mono/issues/279))

## [0.26.0] - 2025-12-22

### Added

- **SDK for programmatic usage**: New `createAgentSession()` factory with full control over model, tools, hooks, skills, session persistence, and settings. Philosophy: "omit to discover, provide to override". Includes 12 examples and comprehensive documentation. ([#272](https://github.com/badlogic/pi-mono/issues/272))

- **Project-specific settings**: Settings now load from both `~/.pi/agent/settings.json` (global) and `<cwd>/.pi/settings.json` (project). Project settings override global with deep merge for nested objects. Project settings are read-only (for version control). ([#276](https://github.com/badlogic/pi-mono/pull/276))

- **SettingsManager static factories**: `SettingsManager.create(cwd?, agentDir?)` for file-based settings, `SettingsManager.inMemory(settings?)` for testing. Added `applyOverrides()` for programmatic overrides.

- **SessionManager static factories**: `SessionManager.create()`, `SessionManager.open()`, `SessionManager.continueRecent()`, `SessionManager.inMemory()`, `SessionManager.list()` for flexible session management.

## [0.25.4] - 2025-12-22

### Fixed

- **Syntax highlighting stderr spam**: Fixed cli-highlight logging errors to stderr when markdown contains malformed code fences (e.g., missing newlines around closing backticks). Now validates language identifiers before highlighting and falls back silently to plain text. ([#274](https://github.com/badlogic/pi-mono/issues/274))

## [0.25.3] - 2025-12-21

### Added

- **Gemini 3 preview models**: Added `gemini-3-pro-preview` and `gemini-3-flash-preview` to the google-gemini-cli provider. ([#264](https://github.com/badlogic/pi-mono/pull/264) by [@LukeFost](https://github.com/LukeFost))

- **External editor support**: Press `Ctrl+G` to edit your message in an external editor. Uses `$VISUAL` or `$EDITOR` environment variable. On successful save, the message is replaced; on cancel, the original is kept. ([#266](https://github.com/badlogic/pi-mono/pull/266) by [@aliou](https://github.com/aliou))

- **Process suspension**: Press `Ctrl+Z` to suspend pi and return to the shell. Resume with `fg` as usual. ([#267](https://github.com/badlogic/pi-mono/pull/267) by [@aliou](https://github.com/aliou))

- **Configurable skills directories**: Added granular control over skill sources with `enableCodexUser`, `enableClaudeUser`, `enableClaudeProject`, `enablePiUser`, `enablePiProject` toggles, plus `customDirectories` and `ignoredSkills` settings. ([#269](https://github.com/badlogic/pi-mono/pull/269) by [@nicobailon](https://github.com/nicobailon))

- **Skills CLI filtering**: Added `--skills <patterns>` flag for filtering skills with glob patterns. Also added `includeSkills` setting and glob pattern support for `ignoredSkills`. ([#268](https://github.com/badlogic/pi-mono/issues/268))

## [0.25.2] - 2025-12-21

### Fixed

- **Image shifting in tool output**: Fixed an issue where images in tool output would shift down (due to accumulating spacers) each time the tool output was expanded or collapsed via Ctrl+O.

## [0.25.1] - 2025-12-21

### Fixed

- **Gemini image reading broken**: Fixed the `read` tool returning images causing flaky/broken responses with Gemini models. Images in tool results are now properly formatted per the Gemini API spec.

- **Tab completion for absolute paths**: Fixed tab completion producing `//tmp` instead of `/tmp/`. Also fixed symlinks to directories (like `/tmp`) not getting a trailing slash, which prevented continuing to tab through subdirectories.

## [0.25.0] - 2025-12-20

### Added

- **Interruptible tool execution**: Queuing a message while tools are executing now interrupts the current tool batch. Remaining tools are skipped with an error result, and your queued message is processed immediately. Useful for redirecting the agent mid-task. ([#259](https://github.com/badlogic/pi-mono/pull/259) by [@steipete](https://github.com/steipete))

- **Google Gemini CLI OAuth provider**: Access Gemini 2.0/2.5 models for free via Google Cloud Code Assist. Login with `/login` and select "Google Gemini CLI". Uses your Google account with rate limits.

- **Google Antigravity OAuth provider**: Access Gemini 3, Claude (sonnet/opus thinking models), and GPT-OSS models for free via Google's Antigravity sandbox. Login with `/login` and select "Antigravity". Uses your Google account with rate limits.

### Changed

- **Model selector respects --models scope**: The `/model` command now only shows models specified via `--models` flag when that flag is used, instead of showing all available models. This prevents accidentally selecting models from unintended providers. ([#255](https://github.com/badlogic/pi-mono/issues/255))

### Fixed

- **Connection errors not retried**: Added "connection error" to the list of retryable errors so Anthropic connection drops trigger auto-retry instead of silently failing. ([#252](https://github.com/badlogic/pi-mono/issues/252))

- **Thinking level not clamped on model switch**: Fixed TUI showing xhigh thinking level after switching to a model that doesn't support it. Thinking level is now automatically clamped to model capabilities. ([#253](https://github.com/badlogic/pi-mono/issues/253))

- **Cross-model thinking handoff**: Fixed error when switching between models with different thinking signature formats (e.g., GPT-OSS to Claude thinking models via Antigravity). Thinking blocks without signatures are now converted to text with `<thinking>` delimiters.

## [0.24.5] - 2025-12-20

### Fixed

- **Input buffering in iTerm2**: Fixed Ctrl+C, Ctrl+D, and other keys requiring multiple presses in iTerm2. The cell size query response parser was incorrectly holding back keyboard input.

## [0.24.4] - 2025-12-20

### Fixed

- **Arrow keys and Enter in selector components**: Fixed arrow keys and Enter not working in model selector, session selector, OAuth selector, and other selector components when Caps Lock or Num Lock is enabled. ([#243](https://github.com/badlogic/pi-mono/issues/243))

## [0.24.3] - 2025-12-19

### Fixed

- **Footer overflow on narrow terminals**: Fixed footer path display exceeding terminal width when resizing to very narrow widths, causing rendering crashes. /arminsayshi

## [0.24.2] - 2025-12-20

### Fixed

- **More Kitty keyboard protocol fixes**: Fixed Backspace, Enter, Home, End, and Delete keys not working with Caps Lock enabled. The initial fix in 0.24.1 missed several key handlers that were still using raw byte detection. Now all key handlers use the helper functions that properly mask out lock key bits. ([#243](https://github.com/badlogic/pi-mono/issues/243))

## [0.24.1] - 2025-12-19

### Added

- **OAuth and model config exports**: Scripts using `AgentSession` directly can now import `getAvailableModels`, `getApiKeyForModel`, `findModel`, `login`, `logout`, and `getOAuthProviders` from `@mariozechner/pi-coding-agent` to reuse OAuth token storage and model resolution. ([#245](https://github.com/badlogic/pi-mono/issues/245))

- **xhigh thinking level for gpt-5.2 models**: The thinking level selector and shift+tab cycling now show xhigh option for gpt-5.2 and gpt-5.2-codex models (in addition to gpt-5.1-codex-max). ([#236](https://github.com/badlogic/pi-mono/pull/236) by [@theBucky](https://github.com/theBucky))

### Fixed

- **Hooks wrap custom tools**: Custom tools are now executed through the hook wrapper, so `tool_call`/`tool_result` hooks can observe, block, and modify custom tool executions (consistent with hook type docs). ([#248](https://github.com/badlogic/pi-mono/pull/248) by [@nicobailon](https://github.com/nicobailon))

- **Hook onUpdate callback forwarding**: The `onUpdate` callback is now correctly forwarded through the hook wrapper, fixing custom tool progress updates. ([#238](https://github.com/badlogic/pi-mono/pull/238) by [@nicobailon](https://github.com/nicobailon))

- **Terminal cleanup on Ctrl+C in session selector**: Fixed terminal not being properly restored when pressing Ctrl+C in the session selector. ([#247](https://github.com/badlogic/pi-mono/pull/247) by [@aliou](https://github.com/aliou))

- **OpenRouter models with colons in IDs**: Fixed parsing of OpenRouter model IDs that contain colons (e.g., `openrouter:meta-llama/llama-4-scout:free`). ([#242](https://github.com/badlogic/pi-mono/pull/242) by [@aliou](https://github.com/aliou))

- **Global AGENTS.md loaded twice**: Fixed global AGENTS.md being loaded twice when present in both `~/.pi/agent/` and the current directory. ([#239](https://github.com/badlogic/pi-mono/pull/239) by [@aliou](https://github.com/aliou))

- **Kitty keyboard protocol on Linux**: Fixed keyboard input not working in Ghostty on Linux when Num Lock is enabled. The Kitty protocol includes Caps Lock and Num Lock state in modifier values, which broke key detection. Now correctly masks out lock key bits when matching keyboard shortcuts. ([#243](https://github.com/badlogic/pi-mono/issues/243))

- **Emoji deletion and cursor movement**: Backspace, Delete, and arrow keys now correctly handle multi-codepoint characters like emojis. Previously, deleting an emoji would leave partial bytes, corrupting the editor state. ([#240](https://github.com/badlogic/pi-mono/issues/240))

## [0.24.0] - 2025-12-19

### Added

- **Subagent orchestration example**: Added comprehensive custom tool example for spawning and orchestrating sub-agents with isolated context windows. Includes scout/planner/reviewer/worker agents and workflow commands for multi-agent pipelines. ([#215](https://github.com/badlogic/pi-mono/pull/215) by [@nicobailon](https://github.com/nicobailon))

- **`getMarkdownTheme()` export**: Custom tools can now import `getMarkdownTheme()` from `@mariozechner/pi-coding-agent` to use the same markdown styling as the main UI.

- **`pi.exec()` signal and timeout support**: Custom tools and hooks can now pass `{ signal, timeout }` options to `pi.exec()` for cancellation and timeout handling. The result includes a `killed` flag when the process was terminated.

- **Kitty keyboard protocol support**: Shift+Enter, Alt+Enter, Shift+Tab, Ctrl+D, and all Ctrl+key combinations now work in Ghostty, Kitty, WezTerm, and other modern terminals. ([#225](https://github.com/badlogic/pi-mono/pull/225) by [@kim0](https://github.com/kim0))

- **Dynamic API key refresh**: OAuth tokens (GitHub Copilot, Anthropic OAuth) are now refreshed before each LLM call, preventing failures in long-running agent loops where tokens expire mid-session. ([#223](https://github.com/badlogic/pi-mono/pull/223) by [@kim0](https://github.com/kim0))

- **`/hotkeys` command**: Shows all keyboard shortcuts in a formatted table.

- **Markdown table borders**: Tables now render with proper top and bottom borders.

### Changed

- **Subagent example improvements**: Parallel mode now streams updates from all tasks. Chain mode shows all completed steps during streaming. Expanded view uses proper markdown rendering with syntax highlighting. Usage footer shows turn count.

- **Skills standard compliance**: Skills now adhere to the [Agent Skills standard](https://agentskills.io/specification). Validates name (must match parent directory, lowercase, max 64 chars), description (required, max 1024 chars), and frontmatter fields. Warns on violations but remains lenient. Prompt format changed to XML structure. Removed `{baseDir}` placeholder in favor of relative paths. ([#231](https://github.com/badlogic/pi-mono/issues/231))

### Fixed

- **JSON mode stdout flush**: Fixed race condition where `pi --mode json` could exit before all output was written to stdout, causing consumers to miss final events.

- **Symlinked tools, hooks, and slash commands**: Discovery now correctly follows symlinks when scanning for custom tools, hooks, and slash commands. ([#219](https://github.com/badlogic/pi-mono/pull/219), [#232](https://github.com/badlogic/pi-mono/pull/232) by [@aliou](https://github.com/aliou))

### Breaking Changes

- **Custom tools now require `index.ts` entry point**: Auto-discovered custom tools must be in a subdirectory with an `index.ts` file. The old pattern `~/.pi/agent/tools/mytool.ts` must become `~/.pi/agent/tools/mytool/index.ts`. This allows multi-file tools to import helper modules. Explicit paths via `--tool` or `settings.json` still work with any `.ts` file.

- **Hook `tool_result` event restructured**: The `ToolResultEvent` now exposes full tool result data instead of just text. ([#233](https://github.com/badlogic/pi-mono/pull/233))
  - Removed: `result: string` field
  - Added: `content: (TextContent | ImageContent)[]` - full content array
  - Added: `details: unknown` - tool-specific details (typed per tool via discriminated union on `toolName`)
  - `ToolResultEventResult.result` renamed to `ToolResultEventResult.text` (removed), use `content` instead
  - Hook handlers returning `{ result: "..." }` must change to `{ content: [{ type: "text", text: "..." }] }`
  - Built-in tool details types exported: `BashToolDetails`, `ReadToolDetails`, `GrepToolDetails`, `FindToolDetails`, `LsToolDetails`, `TruncationResult`
  - Type guards exported for narrowing: `isBashToolResult`, `isReadToolResult`, `isEditToolResult`, `isWriteToolResult`, `isGrepToolResult`, `isFindToolResult`, `isLsToolResult`

## [0.23.4] - 2025-12-18

### Added

- **Syntax highlighting**: Added syntax highlighting for markdown code blocks, read tool output, and write tool content. Uses cli-highlight with theme-aware color mapping and VS Code-style syntax colors. ([#214](https://github.com/badlogic/pi-mono/pull/214) by [@svkozak](https://github.com/svkozak))

- **Intra-line diff highlighting**: Edit tool now shows word-level changes with inverse highlighting when a single line is modified. Multi-line changes show all removed lines first, then all added lines.

### Fixed

- **Gemini tool result format**: Fixed tool result format for Gemini 3 Flash Preview which strictly requires `{ output: value }` for success and `{ error: value }` for errors. Previous format using `{ result, isError }` was rejected by newer Gemini models. ([#213](https://github.com/badlogic/pi-mono/issues/213), [#220](https://github.com/badlogic/pi-mono/pull/220))

- **Google baseUrl configuration**: Google provider now respects `baseUrl` configuration for custom endpoints or API proxies. ([#216](https://github.com/badlogic/pi-mono/issues/216), [#221](https://github.com/badlogic/pi-mono/pull/221) by [@theBucky](https://github.com/theBucky))

- **Google provider FinishReason**: Added handling for new `IMAGE_RECITATION` and `IMAGE_OTHER` finish reasons. Upgraded @google/genai to 1.34.0.

## [0.23.3] - 2025-12-17

### Fixed

- Check for compaction before submitting user prompt, not just after agent turn ends. This catches cases where user aborts mid-response and context is already near the limit.

### Changed

- Improved system prompt documentation section with clearer pointers to specific doc files for custom models, themes, skills, hooks, custom tools, and RPC.

- Cleaned up documentation:

  - `theme.md`: Added missing color tokens (`thinkingXhigh`, `bashMode`)
  - `skills.md`: Rewrote with better framing and examples
  - `hooks.md`: Fixed timeout/error handling docs, added import aliases section
  - `custom-tools.md`: Added intro with use cases and comparison table
  - `rpc.md`: Added missing `hook_error` event documentation
  - `README.md`: Complete settings table, condensed philosophy section, standardized OAuth docs

- Hooks loader now supports same import aliases as custom tools (`@sinclair/typebox`, `@mariozechner/pi-ai`, `@mariozechner/pi-tui`, `@mariozechner/pi-coding-agent`).

### Breaking Changes

- **Hooks**: `turn_end` event's `toolResults` type changed from `AppMessage[]` to `ToolResultMessage[]`. If you have hooks that handle `turn_end` events and explicitly type the results, update your type annotations.

## [0.23.2] - 2025-12-17

### Fixed

- Fixed Claude models via GitHub Copilot re-answering all previous prompts in multi-turn conversations. The issue was that assistant message content was sent as an array instead of a string, which Copilot's Claude adapter misinterpreted. Also added missing `Openai-Intent: conversation-edits` header and fixed `X-Initiator` logic to check for any assistant/tool message in history. ([#209](https://github.com/badlogic/pi-mono/issues/209))

- Detect image MIME type via file magic (read tool and `@file` attachments), not filename extension.

- Fixed markdown tables overflowing terminal width. Tables now wrap cell contents to fit available width instead of breaking borders mid-row. ([#206](https://github.com/badlogic/pi-mono/pull/206) by [@kim0](https://github.com/kim0))

## [0.23.1] - 2025-12-17

### Fixed

- Fixed TUI performance regression caused by Box component lacking render caching. Built-in tools now use Text directly (like v0.22.5), and Box has proper caching for custom tool rendering.

- Fixed custom tools failing to load from `~/.pi/agent/tools/` when pi is installed globally. Module imports (`@sinclair/typebox`, `@mariozechner/pi-tui`, `@mariozechner/pi-ai`) are now resolved via aliases.

## [0.23.0] - 2025-12-17

### Added

- **Custom tools**: Extend pi with custom tools written in TypeScript. Tools can provide custom TUI rendering, interact with users via `pi.ui` (select, confirm, input, notify), and maintain state across sessions via `onSession` callback. See [docs/custom-tools.md](docs/custom-tools.md) and [examples/custom-tools/](examples/custom-tools/). ([#190](https://github.com/badlogic/pi-mono/issues/190))

- **Hook and tool examples**: Added `examples/hooks/` and `examples/custom-tools/` with working examples. Examples are now bundled in npm and binary releases.

### Breaking Changes

- **Hooks**: Replaced `session_start` and `session_switch` events with unified `session` event. Use `event.reason` (`"start" | "switch" | "clear"`) to distinguish. Event now includes `entries` array for state reconstruction.

## [0.22.5] - 2025-12-17

### Fixed

- Fixed `--session` flag not saving sessions in print mode (`-p`). The session manager was never receiving events because no subscriber was attached.

## [0.22.4] - 2025-12-17

### Added

- `--list-models [search]` CLI flag to list available models with optional fuzzy search. Shows provider, model ID, context window, max output, thinking support, and image support. Only lists models with configured API keys. ([#203](https://github.com/badlogic/pi-mono/issues/203))

### Fixed

- Fixed tool execution showing green (success) background while still running. Now correctly shows gray (pending) background until the tool completes.

## [0.22.3] - 2025-12-16

### Added

- **Streaming bash output**: Bash tool now streams output in real-time during execution. The TUI displays live progress with the last 5 lines visible (expandable with ctrl+o). ([#44](https://github.com/badlogic/pi-mono/issues/44))

### Changed

- **Tool output display**: When collapsed, tool output now shows the last N lines instead of the first N lines, making streaming output more useful.

- Updated `@mariozechner/pi-ai` with X-Initiator header support for GitHub Copilot, ensuring agent calls are not deducted from quota. ([#200](https://github.com/badlogic/pi-mono/pull/200) by [@kim0](https://github.com/kim0))

### Fixed

- Fixed editor text being cleared during compaction. Text typed while compaction is running is now preserved. ([#179](https://github.com/badlogic/pi-mono/issues/179))
- Improved RGB to 256-color mapping for terminals without truecolor support. Now correctly uses grayscale ramp for neutral colors and preserves semantic tints (green for success, red for error, blue for pending) instead of mapping everything to wrong cube colors.
- `/think off` now actually disables thinking for all providers. Previously, providers like Gemini with "dynamic thinking" enabled by default would still use thinking even when turned off. ([#180](https://github.com/badlogic/pi-mono/pull/180) by [@markusylisiurunen](https://github.com/markusylisiurunen))

## [0.22.2] - 2025-12-15

### Changed

- Updated `@mariozechner/pi-ai` with interleaved thinking enabled by default for Anthropic Claude 4 models.

## [0.22.1] - 2025-12-15

_Dedicated to Peter's shoulder ([@steipete](https://twitter.com/steipete))_

### Changed

- Updated `@mariozechner/pi-ai` with interleaved thinking support for Anthropic models.

## [0.22.0] - 2025-12-15

### Added

- **GitHub Copilot support**: Use GitHub Copilot models via OAuth login (`/login` -> "GitHub Copilot"). Supports both github.com and GitHub Enterprise. Models are sourced from models.dev and include Claude, GPT, Gemini, Grok, and more. All models are automatically enabled after login. ([#191](https://github.com/badlogic/pi-mono/pull/191) by [@cau1k](https://github.com/cau1k))

### Fixed

- Model selector fuzzy search now matches against provider name (not just model ID) and supports space-separated tokens where all tokens must match

## [0.21.0] - 2025-12-14

### Added

- **Inline image rendering**: Terminals supporting Kitty graphics protocol (Kitty, Ghostty, WezTerm) or iTerm2 inline images now render images inline in tool output. Aspect ratio is preserved by querying terminal cell dimensions on startup. Toggle with `/show-images` command or `terminal.showImages` setting. Falls back to text placeholder on unsupported terminals or when disabled. ([#177](https://github.com/badlogic/pi-mono/pull/177) by [@nicobailon](https://github.com/nicobailon))

- **Gemini 3 Pro thinking levels**: Thinking level selector now works with Gemini 3 Pro models. Minimal/low map to Google's LOW, medium/high map to Google's HIGH. ([#176](https://github.com/badlogic/pi-mono/pull/176) by [@markusylisiurunen](https://github.com/markusylisiurunen))

### Fixed

- Fixed read tool failing on macOS screenshot filenames due to Unicode Narrow No-Break Space (U+202F) in timestamp. Added fallback to try macOS variant paths and consolidated duplicate expandPath functions into shared path-utils.ts. ([#181](https://github.com/badlogic/pi-mono/pull/181) by [@nicobailon](https://github.com/nicobailon))

- Fixed double blank lines rendering after markdown code blocks ([#173](https://github.com/badlogic/pi-mono/pull/173) by [@markusylisiurunen](https://github.com/markusylisiurunen))

## [0.20.1] - 2025-12-13

### Added

- **Exported skills API**: `loadSkillsFromDir`, `formatSkillsForPrompt`, and related types are now exported for use by other packages (e.g., mom).

## [0.20.0] - 2025-12-13

### Breaking Changes

- **Pi skills now use `SKILL.md` convention**: Pi skills must now be named `SKILL.md` inside a directory, matching Codex CLI format. Previously any `*.md` file was treated as a skill. Migrate by renaming `~/.pi/agent/skills/foo.md` to `~/.pi/agent/skills/foo/SKILL.md`.

### Added

- Display loaded skills on startup in interactive mode

## [0.19.1] - 2025-12-12

### Fixed

- Documentation: Added skills system documentation to README (setup, usage, CLI flags, settings)

## [0.19.0] - 2025-12-12

### Added

- **Skills system**: Auto-discover and load instruction files on-demand. Supports Claude Code (`~/.claude/skills/*/SKILL.md`), Codex CLI (`~/.codex/skills/`), and Pi-native formats (`~/.pi/agent/skills/`, `.pi/skills/`). Skills are listed in system prompt with descriptions, agent loads them via read tool when needed. Supports `{baseDir}` placeholder. Disable with `--no-skills` or `skills.enabled: false` in settings. ([#169](https://github.com/badlogic/pi-mono/issues/169))

- **Version flag**: Added `--version` / `-v` flag to display the current version and exit. ([#170](https://github.com/badlogic/pi-mono/pull/170))

## [0.18.2] - 2025-12-11

### Added

- **Auto-retry on transient errors**: Automatically retries requests when providers return overloaded, rate limit, or server errors (429, 500, 502, 503, 504). Uses exponential backoff (2s, 4s, 8s). Shows retry status in TUI with option to cancel via Escape. Configurable in `settings.json` via `retry.enabled`, `retry.maxRetries`, `retry.baseDelayMs`. RPC mode emits `auto_retry_start` and `auto_retry_end` events. ([#157](https://github.com/badlogic/pi-mono/issues/157))

- **HTML export line numbers**: Read tool calls in HTML exports now display line number ranges (e.g., `file.txt:10-20`) when offset/limit parameters are used, matching the TUI display format. Line numbers appear in yellow color for better visibility. ([#166](https://github.com/badlogic/pi-mono/issues/166))

### Fixed

- **Branch selector now works with single message**: Previously the branch selector would not open when there was only one user message. Now it correctly allows branching from any message, including the first one. This is needed for checkpoint hooks to restore state from before the first message. ([#163](https://github.com/badlogic/pi-mono/issues/163))

- **In-memory branching for `--no-session` mode**: Branching now works correctly in `--no-session` mode without creating any session files. The conversation is truncated in memory.

- **Git branch indicator now works in subdirectories**: The footer's git branch detection now walks up the directory hierarchy to find the git root, so it works when running pi from a subdirectory of a repository. ([#156](https://github.com/badlogic/pi-mono/issues/156))

## [0.18.1] - 2025-12-10

### Added

- **Mistral provider**: Added support for Mistral AI models. Set `MISTRAL_API_KEY` environment variable to use.

### Fixed

- Fixed print mode (`-p`) not exiting after output when custom themes are present (theme watcher now properly stops in print mode) ([#161](https://github.com/badlogic/pi-mono/issues/161))

## [0.18.0] - 2025-12-10

### Added

- **Hooks system**: TypeScript modules that extend agent behavior by subscribing to lifecycle events. Hooks can intercept tool calls, prompt for confirmation, modify results, and inject messages from external sources. Auto-discovered from `~/.pi/agent/hooks/*.ts` and `.pi/hooks/*.ts`. Thanks to [@nicobailon](https://github.com/nicobailon) for the collaboration on the design and implementation. ([#145](https://github.com/badlogic/pi-mono/issues/145), supersedes [#158](https://github.com/badlogic/pi-mono/pull/158))

- **`pi.send()` API**: Hooks can inject messages into the agent session from external sources (file watchers, webhooks, CI systems). If streaming, messages are queued; otherwise a new agent loop starts immediately.

- **`--hook <path>` CLI flag**: Load hook files directly for testing without modifying settings.

- **Hook events**: `session_start`, `session_switch`, `agent_start`, `agent_end`, `turn_start`, `turn_end`, `tool_call` (can block), `tool_result` (can modify), `branch`.

- **Hook UI primitives**: `ctx.ui.select()`, `ctx.ui.confirm()`, `ctx.ui.input()`, `ctx.ui.notify()` for interactive prompts from hooks.

- **Hooks documentation**: Full API reference at `docs/hooks.md`, shipped with npm package.

## [0.17.0] - 2025-12-09

### Changed

- **Simplified compaction flow**: Removed proactive compaction (aborting mid-turn when threshold approached). Compaction now triggers in two cases only: (1) overflow error from LLM, which compacts and auto-retries, or (2) threshold crossed after a successful turn, which compacts without retry.

- **Compaction retry uses `Agent.continue()`**: Auto-retry after overflow now uses the new `continue()` API instead of re-sending the user message, preserving exact context state.

- **Merged turn prefix summary**: When a turn is split during compaction, the turn prefix summary is now merged into the main history summary instead of being stored separately.

### Added

- **`isCompacting` property on AgentSession**: Check if auto-compaction is currently running.

- **Session compaction indicator**: When resuming a compacted session, displays "Session compacted N times" status message.

### Fixed

- **Block input during compaction**: User input is now blocked while auto-compaction is running to prevent race conditions.

- **Skip error messages in usage calculation**: Context size estimation now skips both aborted and error messages, as neither have valid usage data.

## [0.16.0] - 2025-12-09

### Breaking Changes

- **New RPC protocol**: The RPC mode (`--mode rpc`) has been completely redesigned with a new JSON protocol. The old protocol is no longer supported. See [`docs/rpc.md`](docs/rpc.md) for the new protocol documentation and [`test/rpc-example.ts`](test/rpc-example.ts) for a working example. Includes `RpcClient` TypeScript class for easy integration. ([#91](https://github.com/badlogic/pi-mono/issues/91))

### Changed

- **README restructured**: Reorganized documentation from 30+ flat sections into 10 logical groups. Converted verbose subsections to scannable tables. Consolidated philosophy sections. Reduced size by ~60% while preserving all information.

## [0.15.0] - 2025-12-09

### Changed

- **Major code refactoring**: Restructured codebase for better maintainability and separation of concerns. Moved files into organized directories (`core/`, `modes/`, `utils/`, `cli/`). Extracted `AgentSession` class as central session management abstraction. Split `main.ts` and `tui-renderer.ts` into focused modules. See `DEVELOPMENT.md` for the new code map. ([#153](https://github.com/badlogic/pi-mono/issues/153))

## [0.14.2] - 2025-12-08

### Added

- `/debug` command now includes agent messages as JSONL in the output

### Fixed

- Fix crash when bash command outputs binary data (e.g., `curl` downloading a video file)

## [0.14.1] - 2025-12-08

### Fixed

- Fix build errors with tsgo 7.0.0-dev.20251208.1 by properly importing `ReasoningEffort` type

## [0.14.0] - 2025-12-08

### Breaking Changes

- **Custom themes require new color tokens**: Themes must now include `thinkingXhigh` and `bashMode` color tokens. The theme loader provides helpful error messages listing missing tokens. See built-in themes (dark.json, light.json) for reference values.

### Added

- **OpenAI compatibility overrides in models.json**: Custom models using `openai-completions` API can now specify a `compat` object to override provider quirks (`supportsStore`, `supportsDeveloperRole`, `supportsReasoningEffort`, `maxTokensField`). Useful for LiteLLM, custom proxies, and other non-standard endpoints. ([#133](https://github.com/badlogic/pi-mono/issues/133), thanks @fink-andreas for the initial idea and PR)

- **xhigh thinking level**: Added `xhigh` thinking level for OpenAI codex-max models. Cycle through thinking levels with Shift+Tab; `xhigh` appears only when using a codex-max model. ([#143](https://github.com/badlogic/pi-mono/issues/143))

- **Collapse changelog setting**: Add `"collapseChangelog": true` to `~/.pi/agent/settings.json` to show a condensed "Updated to vX.Y.Z" message instead of the full changelog after updates. Use `/changelog` to view the full changelog. ([#148](https://github.com/badlogic/pi-mono/issues/148))

- **Bash mode**: Execute shell commands directly from the editor by prefixing with `!` (e.g., `!ls -la`). Output streams in real-time, is added to the LLM context, and persists in session history. Supports multiline commands, cancellation (Escape), truncation for large outputs, and preview/expand toggle (Ctrl+O). Also available in RPC mode via `{"type":"bash","command":"..."}`. ([#112](https://github.com/badlogic/pi-mono/pull/112), original implementation by [@markusylisiurunen](https://github.com/markusylisiurunen))

## [0.13.2] - 2025-12-07

### Changed

- **Tool output truncation**: All tools now enforce consistent truncation limits with actionable notices for the LLM. ([#134](https://github.com/badlogic/pi-mono/issues/134))
  - **Limits**: 2000 lines OR 50KB (whichever hits first), never partial lines
  - **read**: Shows `[Showing lines X-Y of Z. Use offset=N to continue]`. If first line exceeds 50KB, suggests bash command
  - **bash**: Tail truncation with temp file. Shows `[Showing lines X-Y of Z. Full output: /tmp/...]`
  - **grep**: Pre-truncates match lines to 500 chars. Shows match limit and line truncation notices
  - **find/ls**: Shows result/entry limit notices
  - TUI displays truncation warnings in yellow at bottom of tool output (visible even when collapsed)

## [0.13.1] - 2025-12-06

### Added

- **Flexible Windows shell configuration**: The bash tool now supports multiple shell sources beyond Git Bash. Resolution order: (1) custom `shellPath` in settings.json, (2) Git Bash in standard locations, (3) any bash.exe on PATH. This enables Cygwin, MSYS2, and other bash environments. Configure with `~/.pi/agent/settings.json`: `{"shellPath": "C:\\cygwin64\\bin\\bash.exe"}`.

### Fixed

- **Windows binary detection**: Fixed Bun compiled binary detection on Windows by checking for URL-encoded `%7EBUN` in addition to `$bunfs` and `~BUN` in `import.meta.url`. This ensures the binary correctly locates supporting files (package.json, themes, etc.) next to the executable.

## [0.12.15] - 2025-12-06

### Fixed

- **Editor crash with emojis/CJK characters**: Fixed crash when pasting or typing text containing wide characters (emojis like ✅, CJK characters) that caused line width to exceed terminal width. The editor now uses grapheme-aware text wrapping with proper visible width calculation.

## [0.12.14] - 2025-12-06

### Added

- **Double-Escape Branch Shortcut**: Press Escape twice with an empty editor to quickly open the `/branch` selector for conversation branching.

## [0.12.13] - 2025-12-05

### Changed

- **Faster startup**: Version check now runs in parallel with TUI initialization instead of blocking startup for up to 1 second. Update notifications appear in chat when the check completes.

## [0.12.12] - 2025-12-05

### Changed

- **Footer display**: Token counts now use M suffix for millions (e.g., `10.2M` instead of `10184k`). Context display shortened from `61.3% of 200k` to `61.3%/200k`.

### Fixed

- **Multi-key sequences in inputs**: Inputs like model search now handle multi-key sequences identically to the main prompt editor. ([#122](https://github.com/badlogic/pi-mono/pull/122) by [@markusylisiurunen](https://github.com/markusylisiurunen))
- **Line wrapping escape codes**: Fixed underline style bleeding into padding when wrapping long URLs. ANSI codes now attach to the correct content, and line-end resets only turn off underline (preserving background colors). ([#109](https://github.com/badlogic/pi-mono/issues/109))

### Added

- **Fuzzy search models and sessions**: Implemented a simple fuzzy search for models and sessions (e.g., `codexmax` now finds `gpt-5.1-codex-max`). ([#122](https://github.com/badlogic/pi-mono/pull/122) by [@markusylisiurunen](https://github.com/markusylisiurunen))
- **Prompt History Navigation**: Browse previously submitted prompts using Up/Down arrow keys when the editor is empty. Press Up to cycle through older prompts, Down to return to newer ones or clear the editor. Similar to shell history and Claude Code's prompt history feature. History is session-scoped and stores up to 100 entries. ([#121](https://github.com/badlogic/pi-mono/pull/121) by [@nicobailon](https://github.com/nicobailon))
- **`/resume` Command**: Switch to a different session mid-conversation. Opens an interactive selector showing all available sessions. Equivalent to the `--resume` CLI flag but can be used without restarting the agent. ([#117](https://github.com/badlogic/pi-mono/pull/117) by [@hewliyang](https://github.com/hewliyang))

## [0.12.11] - 2025-12-05

### Changed

- **Compaction UI**: Simplified collapsed compaction indicator to show warning-colored text with token count instead of styled banner. Removed redundant success message after compaction. ([#108](https://github.com/badlogic/pi-mono/issues/108))

### Fixed

- **Print mode error handling**: `-p` flag now outputs error messages and exits with code 1 when requests fail, instead of silently producing no output.
- **Branch selector crash**: Fixed TUI crash when user messages contained Unicode characters (like `✔` or `›`) that caused line width to exceed terminal width. Now uses proper `truncateToWidth` instead of `substring`.
- **Bash output escape sequences**: Fixed incomplete stripping of terminal escape sequences in bash tool output. `stripAnsi` misses some sequences like standalone String Terminator (`ESC \`), which could cause rendering issues when displaying captured TUI output.
- **Footer overflow crash**: Fixed TUI crash when terminal width is too narrow for the footer stats line. The footer now truncates gracefully instead of overflowing.

### Added

- **`authHeader` option in models.json**: Custom providers can set `"authHeader": true` to automatically add `Authorization: Bearer <apiKey>` header. Useful for providers that require explicit auth headers. ([#81](https://github.com/badlogic/pi-mono/issues/81))
- **`--append-system-prompt` Flag**: Append additional text or file contents to the system prompt. Supports both inline text and file paths. Complements `--system-prompt` for layering custom instructions without replacing the base system prompt. ([#114](https://github.com/badlogic/pi-mono/pull/114) by [@markusylisiurunen](https://github.com/markusylisiurunen))
- **Thinking Block Toggle**: Added `Ctrl+T` shortcut to toggle visibility of LLM thinking blocks. When toggled off, shows a static "Thinking..." label instead of full content. Useful for reducing visual clutter during long conversations. ([#113](https://github.com/badlogic/pi-mono/pull/113) by [@markusylisiurunen](https://github.com/markusylisiurunen))

## [0.12.10] - 2025-12-04

### Added

- Added `gpt-5.1-codex-max` model support

## [0.12.9] - 2025-12-04

### Added

- **`/copy` Command**: Copy the last agent message to clipboard. Works cross-platform (macOS, Windows, Linux). Useful for extracting text from rendered Markdown output. ([#105](https://github.com/badlogic/pi-mono/pull/105) by [@markusylisiurunen](https://github.com/markusylisiurunen))

## [0.12.8] - 2025-12-04

- Fix: Use CTRL+O consistently for compaction expand shortcut (not CMD+O on Mac)

## [0.12.7] - 2025-12-04

### Added

- **Context Compaction**: Long sessions can now be compacted to reduce context usage while preserving recent conversation history. ([#92](https://github.com/badlogic/pi-mono/issues/92), [docs](https://github.com/badlogic/pi-mono/blob/main/packages/coding-agent/README.md#context-compaction))
  - `/compact [instructions]`: Manually compact context with optional custom instructions for the summary
  - `/autocompact`: Toggle automatic compaction when context exceeds threshold
  - Compaction summarizes older messages while keeping recent messages (default 20k tokens) verbatim
  - Auto-compaction triggers when context reaches `contextWindow - reserveTokens` (default 16k reserve)
  - Compacted sessions show a collapsible summary in the TUI (toggle with `o` key)
  - HTML exports include compaction summaries as collapsible sections
  - RPC mode supports `{"type":"compact"}` command and auto-compaction (emits compaction events)
- **Branch Source Tracking**: Branched sessions now store `branchedFrom` in the session header, containing the path to the original session file. Useful for tracing session lineage.

## [0.12.5] - 2025-12-03

### Added

- **Forking/Rebranding Support**: All branding (app name, config directory, environment variable names) is now configurable via `piConfig` in `package.json`. Forks can change `piConfig.name` and `piConfig.configDir` to rebrand the CLI without code changes. Affects CLI banner, help text, config paths, and error messages. ([#95](https://github.com/badlogic/pi-mono/pull/95))

### Fixed

- **Bun Binary Detection**: Fixed Bun compiled binary failing to start after Bun updated its virtual filesystem path format from `%7EBUN` to `$bunfs`. ([#95](https://github.com/badlogic/pi-mono/pull/95))

## [0.12.4] - 2025-12-02

### Added

- **RPC Termination Safeguard**: When running as an RPC worker (stdin pipe detected), the CLI now exits immediately if the parent process terminates unexpectedly. Prevents orphaned RPC workers from persisting indefinitely and consuming system resources.

## [0.12.3] - 2025-12-02

### Fixed

- **Rate limit handling**: Anthropic rate limit errors now trigger automatic retry with exponential backoff (base 10s, max 5 retries). Previously these errors would abort the request immediately.
- **Usage tracking during retries**: Retried requests now correctly accumulate token usage from all attempts, not just the final successful one. Fixes artificially low token counts when requests were retried.

## [0.12.2] - 2025-12-02

### Changed

- Removed support for gpt-4.5-preview and o3 models (not yet available)

## [0.12.1] - 2025-12-02

### Added

- **Models**: Added support for OpenAI's new models:
  - `gpt-4.1` (128K context)
  - `gpt-4.1-mini` (128K context)
  - `gpt-4.1-nano` (128K context)
  - `o3` (200K context, reasoning model)
  - `o4-mini` (200K context, reasoning model)

## [0.12.0] - 2025-12-02

### Added

- **`-p, --print` Flag**: Run in non-interactive batch mode. Processes input message or piped stdin without TUI, prints agent response directly to stdout. Ideal for scripting, piping, and CI/CD integration. Exits after first response.
- **`-P, --print-streaming` Flag**: Like `-p`, but streams response tokens as they arrive. Use `--print-streaming --no-markdown` for raw unformatted output.
- **`--print-turn` Flag**: Continue processing tool calls and agent turns until the agent naturally finishes or requires user input. Combine with `-p` for complete multi-turn conversations.
- **`--no-markdown` Flag**: Output raw text without Markdown formatting. Useful when piping output to tools that expect plain text.
- **Streaming Print Mode**: Added internal `printStreaming` option for streaming output in non-TUI mode.
- **RPC Mode `print` Command**: Send `{"type":"print","content":"text"}` to get formatted print output via `print_output` events.
- **Auto-Save in Print Mode**: Print mode conversations are automatically saved to the session directory, allowing later resumption with `--continue`.
- **Thinking level options**: Added `--thinking-off`, `--thinking-minimal`, `--thinking-low`, `--thinking-medium`, `--thinking-high` flags for directly specifying thinking level without the selector UI.

### Changed

- **Simplified RPC Protocol**: Replaced the `prompt` wrapper command with direct message objects. Send `{"role":"user","content":"text"}` instead of `{"type":"prompt","message":"text"}`. Better aligns with message format throughout the codebase.
- **RPC Message Handling**: Agent now processes raw message objects directly, with `timestamp` auto-populated if missing.

## [0.11.9] - 2025-12-02

### Changed

- Change Ctrl+I to Ctrl+P for model cycling shortcut to avoid collision with Tab key in some terminals

## [0.11.8] - 2025-12-01

### Fixed

- Absolute glob patterns (e.g., `/Users/foo/**/*.ts`) are now handled correctly. Previously the leading `/` was being stripped, causing the pattern to be interpreted relative to the current directory.

## [0.11.7] - 2025-12-01

### Fixed

- Fix read path traversal vulnerability. Paths are now validated to prevent reading outside the working directory or its parents. The `read` tool can read from `cwd`, its ancestors (for config files), and all descendants. Symlinks are resolved before validation.

## [0.11.6] - 2025-12-01

### Fixed

- Fix `--system-prompt <path>` allowing the path argument to be captured by the message collection, causing "file not found" errors.

## [0.11.5] - 2025-11-30

### Fixed

- Fixed fatal error "Cannot set properties of undefined (setting '0')" when editing empty files in the `edit` tool.
- Simplified `edit` tool output: Shows only "Edited file.txt" for successful edits instead of verbose search/replace details.
- Fixed fatal error in footer rendering when token counts contain NaN values due to missing usage data.

## [0.11.4] - 2025-11-30

### Fixed

- Fixed chat rendering crash when messages contain preformatted/styled text (e.g., thinking traces with gray italic styling). The markdown renderer now preserves existing ANSI escape codes when they appear before inline elements.

## [0.11.3] - 2025-11-29

### Fixed

- Fix file drop functionality for absolute paths

## [0.11.2] - 2025-11-29

### Fixed

- Fixed TUI crash when pasting content containing tab characters. Tabs are now converted to 4 spaces before insertion.
- Fixed terminal corruption after exit when shell integration sequences (OSC 133) appeared in bash output. These sequences are now stripped along with other ANSI codes.

## [0.11.1] - 2025-11-29

### Added

- Added `fd` integration for file path autocompletion. Now uses `fd` for faster fuzzy file search

### Fixed

- Fixed keyboard shortcuts Ctrl+A, Ctrl+E, Ctrl+K, Ctrl+U, Ctrl+W, and word navigation (Option+Arrow) not working in VS Code integrated terminal and some other terminal emulators

## [0.11.0] - 2025-11-29

### Added

- **File-based Slash Commands**: Create custom reusable prompts as `.txt` files in `~/.pi/slash-commands/`. Files become `/filename` commands with first-line descriptions. Supports `{{selection}}` placeholder for referencing selected/attached content.
- **`/branch` Command**: Create conversation branches from any previous user message. Opens a selector to pick a message, then creates a new session file starting from that point. Original message text is placed in the editor for modification.
- **Unified Content References**: Both `@path` in messages and `--file path` CLI arguments now use the same attachment system with consistent MIME type detection.
- **Drag & Drop Files**: Drop files onto the terminal to attach them to your message. Supports multiple files and both text and image content.

### Changed

- **Model Selector with Search**: The `/model` command now opens a searchable list. Type to filter models by name, use arrows to navigate, Enter to select.
- **Improved File Autocomplete**: File path completion after `@` now supports fuzzy matching and shows file/directory indicators.
- **Session Selector with Search**: The `--resume` and `--session` flags now open a searchable session list with fuzzy filtering.
- **Attachment Display**: Files added via `@path` are now shown as "Attached: filename" in the user message, separate from the prompt text.
- **Tab Completion**: Tab key now triggers file path autocompletion anywhere in the editor, not just after `@` symbol.

### Fixed

- Fixed autocomplete z-order issue where dropdown could appear behind chat messages
- Fixed cursor position when navigating through wrapped lines in the editor
- Fixed attachment handling for continued sessions to preserve file references

## [0.10.6] - 2025-11-28

### Changed

- Show base64-truncated indicator for large images in tool output

### Fixed

- Fixed image dimensions not being read correctly from PNG/JPEG/GIF files
- Fixed PDF images being incorrectly base64-truncated in display
- Allow reading files from ancestor directories (needed for monorepo configs)

## [0.10.5] - 2025-11-28

### Added

- Full multimodal support: attach images (PNG, JPEG, GIF, WebP) and PDFs to prompts using `@path` syntax or `--file` flag

### Fixed

- `@`-references now handle special characters in file names (spaces, quotes, unicode)
- Fixed cursor positioning issues with multi-byte unicode characters in editor

## [0.10.4] - 2025-11-28

### Fixed

- Removed padding on first user message in TUI to improve visual consistency.

## [0.10.3] - 2025-11-28

### Added

- Added RPC mode (`--rpc`) for programmatic integration. Accepts JSON commands on stdin, emits JSON events on stdout. See [RPC mode documentation](https://github.com/nicobailon/pi-mono/blob/main/packages/coding-agent/README.md#rpc-mode) for protocol details.

### Changed

- Refactored internal architecture to support multiple frontends (TUI, RPC) with shared agent logic.

## [0.10.2] - 2025-11-26

### Added

- Added thinking level persistence. Default level stored in `~/.pi/settings.json`, restored on startup. Per-session overrides saved in session files.
- Added model cycling shortcut: `Ctrl+I` cycles through available models (or scoped models with `-m` flag).
- Added automatic retry with exponential backoff for transient API errors (network issues, 500s, overload).
- Cumulative token usage now shown in footer (total tokens used across all messages in session).
- Added `--system-prompt` flag to override default system prompt with custom text or file contents.
- Footer now shows estimated total cost in USD based on model pricing.

### Changed

- Replaced `--models` flag with `-m/--model` supporting multiple values. Specify models as `provider/model@thinking` (e.g., `anthropic/claude-sonnet-4-20250514@high`). Multiple `-m` flags scope available models for the session.
- Thinking level border now persists visually after selector closes.
- Improved tool result display with collapsible output (default collapsed, expand with `Ctrl+O`).

## [0.10.1] - 2025-11-25

### Added

- Add custom model configuration via `~/.pi/models.json`

## [0.10.0] - 2025-11-25

Initial public release.

### Added

- Interactive TUI with streaming responses
- Conversation session management with `--continue`, `--resume`, and `--session` flags
- Multi-line input support (Shift+Enter or Option+Enter for new lines)
- Tool execution: `read`, `write`, `edit`, `bash`, `glob`, `grep`, `think`
- Thinking mode support for Claude with visual indicator and `/thinking` selector
- File path autocompletion with `@` prefix
- Slash command autocompletion
- `/export` command for HTML session export
- `/model` command for runtime model switching
- `/session` command for session statistics
- Model provider support: Anthropic (Claude), OpenAI, Google (Gemini)
- Git branch display in footer
- Message queueing during streaming responses
- OAuth integration for Gmail and Google Calendar access
- HTML export with syntax highlighting and collapsible sections
