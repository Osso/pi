# Pi feature specs

This directory holds one spec per feature, describing **what** each feature must do (the
contract). How a feature works is documented in the [implementation wiki](../wiki/README.md),
with system pages under `docs/wiki/systems/`. Wiki coverage does not imply every contract bullet
has implementation or test evidence. Specs are tracked in git; add or update a feature's spec
in the same commit as its code.
Each feature spec starts with a `Module boundary:` line saying whether the feature is a
first-party extension module, a core subsystem, or an extension API contract.

These specs were seeded by transposing the behavioral features of the Osso `codex` fork
(`~/Repos/codex/docs/specs/`) onto Pi. Pi's native extension system already provides most of
codex's hook-style features, so each transposed feature falls into one of three buckets:

- **NATIVE** — Pi already provides the capability via its extension API; the spec documents the
  existing contract and cites real source. Build work is limited to closing test gaps.
- **BUILD** — a genuine gap in Pi; the spec describes the target contract and all bullets are
  `- [ ]` until implemented and tested.
- **DROP** (not specced) — codex-internal or upstream-divergence housekeeping with no meaning in
  Pi; recorded below for traceability so the triage decision is not re-litigated.

## Feature → spec map

| Feature | Spec | Status | Notes |
|---|---|---|---|
| JSON event stream (`--mode json`) | [`json-event-stream.md`](json-event-stream.md) | **BUILD** (done) | Lean wire projection; SDK/internal/TUI/RPC payloads unchanged. |
| Goal system (`/goal`) | [`goal-system.md`](goal-system.md) | **BUILD** (primary) | Codex-style long-running objective with set/view/clear, persistence, context injection, and autonomous continuation. |
| `/run-plan` command | [`run-plan-command.md`](run-plan-command.md) | **BUILD** | Trivial via `pi.registerCommand`; walks `PLAN.md`. |
| `/spec-validation` command | [`spec-validation.md`](spec-validation.md) | **BUILD** (done) | First-party command that submits the exact validation prompt as one native agent turn, blocks while busy, and clears the composer. |
| User rules loader (`rules/*.md`) | [`user-rules-loader.md`](user-rules-loader.md) | **BUILD** (additive) | Pi already loads AGENTS.md/CLAUDE.md hierarchy; adds global agent `rules/` + project `.pi/rules/`. |
| Project context files | [`project-context-files.md`](project-context-files.md) | **NATIVE** | Global/cwd instruction-file hierarchy plus cwd-ancestor `docs/local/memory.md` project context. |
| Worktree startup (`-w/--worktree`) | [`worktree-startup-option.md`](worktree-startup-option.md) | **BUILD** | New CLI flag; create/reuse sibling git worktree. |
| CLI session lookup (`--session <id>`) | [`session-cli-lookup.md`](session-cli-lookup.md) | **NATIVE** | Resolves current-project and global session IDs; same-cwd global matches open directly. |
| MCP-delegated permission prompt | [`permission-prompt-tool.md`](permission-prompt-tool.md) | **BUILD** | Claude-Code `--permission-prompt-tool` wire compat; falls back to native interactive gate. |
| Approval policy presets | [`approval-system.md`](approval-system.md) | **BUILD** | Core `on-request`/`never`/`auto-approve` enforcement plus first-party `approval-controls` extension for `/approvals` `/sandbox`, layered on the native `tool_call` reviewer. |
| T3 Code integration | [`t3-code.md`](t3-code.md) | **BUILD** (done) | T3-scoped approval authority with native policy unchanged outside delegated sessions. |
| Loop tool (`loop`, `/loop`) | [`loop-tool.md`](loop-tool.md) | **NATIVE** | First-party extension for recurring follow-up prompts in the current session. |
| Periodic checks (`/periodic-checks`) | [`periodic-checks.md`](periodic-checks.md) | **BUILD** | Bundled host-private checklist scheduler and read-only audit children; no checklist means no audits. |
| Clean exit (`/exit`) | [`slash-commands.md#bundled-exit`](slash-commands.md#bundled-exit) | **BUILD** | Bundled `exit-command` requests clean session shutdown. |
| Slash-command dispatch | [`slash-commands.md`](slash-commands.md) | **NATIVE** | Built-in, extension, skill, and prompt-template command resolution, including unknown-command rejection. |
| Safe mode (`/safe`) | [`safe-mode.md`](safe-mode.md) | **BUILD** (done) | First-party session-local tool-call allowlist allowing only `web_search` and `ask_questions` while enabled. |
| Native subagent / multi-agent + inter-agent messaging | [`multi-agent.md`](multi-agent.md) | **BUILD** (planned) | Authoritative core state, read-only TUI projections, mailbox steering, agent viewer/mailbox extensions, account-governed budgets/permissions. |
| Standalone worker runtime (`--no-supervisor`) | [`standalone-worker.md`](standalone-worker.md) | **BUILD** | Explicit ephemeral runtime opt-out; foreground Pyrun and ordinary tools without Supervisor or coordination. |
| Headless Pi integration fixture | [`headless-pi-test-fixture.md`](headless-pi-test-fixture.md) | **BUILD** | Disposable real-process RPC fixture with isolated state, private faux-provider control, multi-agent/mailbox assertions, and session-recovery scenarios. |
| Tool backgrounding | [`tool-backgrounding.md`](tool-backgrounding.md) | **BUILD** (done) | Shared detach registry with bash and Pyrun background job tracking. |
| Pyrun console streaming | [`pyrun-console-streaming.md`](pyrun-console-streaming.md) | **BUILD** (done) | Ordered line-buffered stdout/stderr JSONL events with retained final console history. |
| Runtime inventory commands | [`runtime-inventory.md`](runtime-inventory.md) | **BUILD** | `pi tools`/`pi extensions` plus `/tools`/`/extensions` for current tool and extension visibility. |
| Web search tool | [`web-search-tool.md`](web-search-tool.md) | **BUILD** | First-party `web_search` tool backed by OpenAI Responses hosted search; no legacy web-search flag. |
| Claude bridge | [`claude-bridge.md`](claude-bridge.md) | **BUILD** | First-party Claude provider; integration verification pending. |
| Codex hosted image generation | [`codex-image-generation.md`](codex-image-generation.md) | **BUILD** (done) | First-party `image_gen` tool backed by OpenAI Responses hosted image generation and shared image-result parsing. |
| First-party `ask_secret` tool | [`ask-secret-tool.md`](ask-secret-tool.md) | **BUILD** (done) | Interactive-TUI-only browser credential provisioning and single-value secret-file persistence without returning secret values. |
| Bubblewrap sandbox backend | [`bwrap-sandbox.md`](bwrap-sandbox.md) | **BUILD** | Linux `bwrap` backend for routing tool workers through sandbox profiles while leaving host Pi outside. |
| Resident Architect service | [`architect-service.md`](architect-service.md) | **BUILD** (done) | Systemd-supervised, event-driven Sol advisor that observes shared Pi state without dispatching or remediating. |
| Supervisor session | [`supervisor-service.md`](supervisor-service.md) | **BUILD** (done) | Interactive session policy engine for LLM approvals and goal completion/continuation decisions. |
| Prompt / context injection | [`prompt-context-hooks.md`](prompt-context-hooks.md) | **NATIVE** | `before_agent_start` / `context` / `before_provider_request` / `session_start`. |
| PreToolUse command rewrites | [`pre-tool-use-rewrites.md`](pre-tool-use-rewrites.md) | **NATIVE** | `tool_call` mutates `input` in place + `{block}`; `tool_result`. |
| Session lifecycle hooks | [`session-lifecycle-hooks.md`](session-lifecycle-hooks.md) | **NATIVE** | 8 session events + `resources_discover` + `project_trust`, with cancel/replace semantics. |
| Model-request extension events | [`model-request-extension-events.md`](model-request-extension-events.md) | **NATIVE** | `model_request_start`/`model_request_end` ExtensionAPI hooks and complete foreground-request TPS instrumentation. |
| OpenRouter model catalog cache | [`model-catalog-cache.md`](model-catalog-cache.md) | **BUILD** | Fresh XDG cache augments bundled metadata during normal startup; `--refresh-models` is the only network refresh. |
| Resume session tool (`resume_session`) | [`resume-session-tool.md`](resume-session-tool.md) | **BUILD** (done) | Built-in tool for explicit main-thread session replacement with optional caller-provided instructions. |
| Change working directory tool (`change_working_directory`) | [`change-working-directory-tool.md`](change-working-directory-tool.md) | **BUILD** (done) | Built-in tool for persistent cwd changes by path or another session's recorded cwd without switching session identity. |
| Signed assistant public narration | [`assistant-narration.md`](assistant-narration.md) | **BUILD** (done) | Public prose in TUI/print, including late streamed signatures; signed thinking preserved for replay. |
| End-turn tool (`end_turn`) | [`end-turn-tool.md`](end-turn-tool.md) | **BUILD** (done) | Built-in default tool requiring a nonblank reason; text-only model responses continue until a terminating tool batch. |
| Current session history search (`search_current_session_history`) | [`current-session-history-search.md`](current-session-history-search.md) | **BUILD** (done) | Active-branch search across conversational entries, including content omitted by compaction. |
| Session directory tool (`list_sessions`) | [`session-directory-tools.md`](session-directory-tools.md) | **BUILD** (done) | Heartbeat-backed current-session inventory and eligibility. |
| Session archive state | [`session-archive.md`](session-archive.md) | **BUILD** (done) | Control-DB archive state, Archived picker scope, Ctrl+A selected-session archive, age-based archive CLI, first-party `/archive` current-session archive-and-quit, and `/delete` current-session deletion with child agent sessions. |
| Session move (`move_session`) | [`session-move.md`](session-move.md) | **BUILD** | Moves an idle session to another `pi server` machine through the hub: transcripts and metadata, folder at the same path (existing, git clone or worktree, or created), compaction tail above 50 MB, archived copy on the source. |
| Session naming | [`session-autoname.md`](session-autoname.md) | **BUILD** (done) | Default first-party extension that lets the model name the current persisted main session through the `set_session_name` tool, with no extension-initiated provider request. |
| User questions | [`user-questions.md`](user-questions.md) | **BUILD** | Central three-day question store, runtime mailbox delivery, explicit answer tool, and tested main-session follow-ups; remote-host routing remains open. |
| Session selector search | [`session-selector-search.md`](session-selector-search.md) | **NATIVE** | Resume-picker phrase and regex search with literal-first fuzzy fallback, relevance ranking, and named-session filtering. |
| Shared channel (`channel_post`) | [`shared-channel.md`](shared-channel.md) | **BUILD** (done) | Single SQLite-backed global coordination log with per-session cursors and idle drain delivery. |
| Idle prompt-cache compaction | [`idle-compaction.md`](idle-compaction.md) | **BUILD** | Large idle sessions compact at 90% of assigned API cache TTL; Codex retention verification remains open. |
| Compaction length-retry | [`compaction-length-retry.md`](compaction-length-retry.md) | **BUILD** (done) | Threshold auto-compaction resumes a `"length"`-truncated turn once instead of idling. |
| Speculative background compaction cache | [`speculative-background-compaction-cache.md`](speculative-background-compaction-cache.md) | **BUILD** | Starts cache-only compaction at 70% context and commits it through normal safe-point compaction. |
| OpenAI Codex Responses transport | [`openai-codex-transport.md`](openai-codex-transport.md) | **NATIVE** | Explicit SSE or WebSocket selection; WebSocket-selected requests never fall back to SSE. |
| Codex fast mode (`/fast`) | [`codex-fast-mode.md`](codex-fast-mode.md) | **BUILD** (done) | Per-session priority/ultrafast processing query and control for OpenAI Codex providers, with an optional merged settings default used only when the session has no valid persisted fast-mode entry. |
| Codex Daybreak Blue (`/daybreak`) | [`codex-daybreak.md`](codex-daybreak.md) | **BUILD** | Main-thread, per-session opt-in that adds `access_programs.cyber: "daybreak_blue"` to Blue-eligible Codex requests; does not grant entitlement. |
| TUI customization | [`tui-customization.md`](tui-customization.md) | **NATIVE** | Themes, keybindings, `registerShortcut`, header/footer/widget/editor swap, `ui.custom()`. |
| Thinking status indicator | [`thinking-status.md`](thinking-status.md) | **BUILD** (done) | Default working ticker reports elapsed thinking time without replacing tool-wait messages. |
| Agents status widget | [`agents-status-widget.md`](agents-status-widget.md) | **BUILD** (done) | Live one-line-per-agent list above the editor showing current tool, arguments, and elapsed time. |
| Reasoning effort and delegation | [`reasoning-effort-delegation.md`](reasoning-effort-delegation.md) | **BUILD** (done) | GPT-5.6 Sol `max`/`ultra` effort plus active/disabled delegation control. |

## Build priority

1. **`/goal`** + **`/run-plan`** — daily workflow; `/goal` is the headline feature and depends on
   the NATIVE context-injection + lifecycle contracts already documented.
2. **user-rules-loader**, **worktree-startup** — small, high-value, low-risk.
3. **permission-prompt-tool** + **approval-system** — needed to reuse the existing
   `claude-bash-hook-approval` MCP approval flow; build together (shared `core/permissions/`).

`loop` is already native and specced; remaining work is test coverage for unverified contract bullets.

## Dropped codex features (recorded, not specced)

These carried no portable value for Pi:

| Codex feature | Why dropped |
|---|---|
| Apply-patch → Claude `Write` translation | Pi has no `apply_patch`; native Write/Edit tools. |
| Unified-exec shell tool (legacy alias removal) | Codex upstream-divergence; Pi has its own shell tool. |
| Multi-agent v1 removal | Rebase housekeeping. (Multi-agent *v2* itself was deferred, not dropped.) |
| Skip `PWD` in shell env | Narrow codex parent-process fix. |
| Deploy + Osso branding (`-osso` suffix, LTO) | Codex fork-maintenance artifact. |
| Model prompt hygiene (GPT-5.4 apply_patch tuning, `*.snap.new`) | Codex/OpenAI + Rust-insta specifics. |
| Resume picker SQLite-first listing | Codex thread-store/rollout architecture; Pi uses JSONL sessions. |
| Session-end transcript parser | Pi exposes `SessionManager` API; no jq-in-shell-hook need. |
| App-server / MCP robustness fixes | Codex-specific bugs. |
| Upstream removals (~170k LOC) | Pure codex rebase deletion. |

## Deferred (not yet specced, may build later)

| Feature | Why deferred |
|---|---|
| None | Current deferred multi-agent work now has a tracked BUILD spec. |

## Conventions

See the `spec-format` skill for the 7-section template. A bullet is `- [x]` **only** when a
named test asserts it; otherwise `- [ ]`. NATIVE specs already carry a few `- [x]` where Pi tests
exist; their remaining `- [ ]` bullets are untested-but-present behaviors that need coverage.
