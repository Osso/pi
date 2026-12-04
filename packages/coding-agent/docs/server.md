# Pi Server

`pi server` runs a per-user session host. It owns RPC workers until they stop or the server exits. Client disconnects detach only the client; they do not stop a worker.

## Run

Start the resident service with:

```sh
pi server
```

The server listens on `$XDG_RUNTIME_DIR/pi/server.sock`. It creates the parent directory with mode `0700` and the socket with mode `0600`. `XDG_RUNTIME_DIR` must be set.

Connect over the local socket with a client, or use SSH stdio on a remote host:

```sh
ssh agent-server pi server --stdio
```

`--stdio` forwards JSONL frames to the resident socket. It does not start the daemon or own workers. Install `systemd/pi-server.service` as a user unit to run the daemon under systemd. Enable linger separately only on hosts where the user requires service operation after logout.

## Worker executables

To run one saved session with a different RPC worker, add its exact session ID and the absolute path to the worker binary to the server user's global `~/.config/pi/agent/settings.json`:

```json
{ "server": { "workerExecutables": { "pilot-session-id": "/opt/workers/pi-rust" } } }
```

The server reads this map at startup. It uses the mapped binary when a client resumes that session or when the server restores it after a restart. It passes the usual RPC arguments directly, for example `--mode rpc --session <saved transcript path>`, without a shell, runtime flags, or a TypeScript entry point. New sessions and unmapped IDs use the normal worker. Project settings and client requests cannot select an executable.

The server sets `argv[0]` to `pi-rpc` for mapped workers only. This lets Pi recognize a live native worker even if its filename is not `pi`. On Linux, a `#!` script runs under its interpreter and does not retain this `argv[0]`. A script worker must set its own process title to `pi-rpc` if its command line would not otherwise identify it as Pi.

An invalid map or relative path prevents server startup. The server does not check the file until it launches the worker. An executable text file needs a shebang; the server does not retry it with a shell on an executable format error (`ENOEXEC`). If launch fails or the worker reports a different session ID, the server does not retry with the normal worker.

## Protocol v1

Each request and response is one JSON object per line. Every client request has a connection-scoped `id`. Responses use `{ "type":"response", "id", "command", "success", "data" }`; failures contain `{ "code", "message" }`. Send `hello` with version `1` before commands.

Supported commands are `hello`, `list_machines` (hub only, see [Hub](#hub)), `list_sessions`, `start_session`, `stop_session`, `delete_session`, `rename_session`, `archive_session`, `list_archived_sessions`, `unarchive_session`, `attach_session`, `detach_session`, `session_rpc`, `list_questions`, `answer_question`, `list_directory`, `move_session` (see [Moving a session to another machine](#moving-a-session-to-another-machine)), and the [local grant commands](#granting-one-session). The server emits `session_updated`, `session_event`, and question updates while subscribed. `list_sessions` returns every main session that runs now (not a sub-agent or remote tool session) and the ended sessions `pi -r` offers (indexed, not archived, not a sub-agent, with at least one message). An entry in the resume index has `firstMessage`, which clients show when `name` is null. The configured Supervisor session (`supervisor.sessionId`) has `supervisor: true`, and the name `Supervisor` when it has no name of its own. `delete_session {sessionId}` deletes an ended session and its sub-agent transcripts as `pi -r` does (to the trash when the `trash` command exists); a running session fails with `running`. `rename_session {sessionId, name}` sets a session's name (an empty or absent `name` clears it); a server worker renames its own session, and a running terminal session fails with `running`. `archive_session {sessionId}` archives an ended session as `pi -r` does (its transcript is compressed and leaves the list); a running session fails with `running`. `list_archived_sessions` returns the machine's archived sessions in the same entry shape as `list_sessions` (`status: "ended"`, `attachment: "none"`, `sessionPath` of the compressed transcript): main sessions with at least one message, not sub-agents, newest first, at most 500. A session ID that `list_sessions` also lists (an archived copy left by a move) is left out. `unarchive_session {sessionId}` restores an archived session as `pi -r` does: the transcript is decompressed, its control data (sub-agent records included) moves back to the plain path, and the session returns to `list_sessions` with a `session_updated` event. The response is `{ session }`, its `list_sessions` entry; open it with `start_session { resumeSessionId }`. An ID that is not archived fails with `not_found`. Both commands act on one machine: pass `hostId` to reach another machine through the hub. Session ownership distinguishes server-managed RPC workers from external sessions. When a server worker reopens a known session, summaries report `owner: "server"` during startup, even before the first `get_state` reply. Ownership does not indicate worker readiness. External running sessions are read-only and use terminal attachment metadata; RPC attach and server stop are not available for them.

A session summary (a `list_sessions` entry, or the `session` of `session_updated`) has `sessionId`, `name`, `firstMessage?`, `cwd`, `status` (`running`, `idle`, or `ended`), `checkStatus`, `eligibleToReceive`, `agentGeneration`, `lastActiveAt`, `owner`, `attachment`, `runtimeInstanceId?` (server workers), `sessionPath`, `model?`, `agents?`, and `turn?`. `model` is `"<provider>/<modelId>"` of the main thread: the model the session last selected or answered with; it is absent until the session selects a model or gets its first answer. `agents` lists the sub-agents of a session that is not ended and whose lifecycle is not terminal (not `completed`, `failed`, or `aborted`), in creation order; it is absent when there are none. Each entry is `{ id, parentId, displayName, agentType, lifecycle, activity, model? }`; `model` is `"<provider>/<modelId>"` when the agent's snapshot records one. `parentId` is `"main"` for a direct child of the session's main thread. `activity` is `"thinking"`, `"<tool>: <detail>"` or the tool name while the agent works, else its last activity description, else `""`. The server reads the agents from the shared control database, so terminal sessions carry them as well as server workers, and clients see them without attaching. A sub-agent that starts, changes its lifecycle or activity, or finishes changes the summary, which reaches `sessions` subscribers as `session_updated`.

A live server worker (`owner: "server"`) has `turn: { busy, since }`. `busy` is `false` when the worker starts, becomes `true` at `agent_start`, and stays `true` until `agent_settled`, after retries and queued continuations finish. `since` is the ISO 8601 timestamp of the last change to `busy`, or of worker startup if still in its initial idle state. This field measures turn activity, not heartbeat health (`status` and `lastActiveAt`). External and ended sessions omit it.

Turn changes also reach `sessions` subscribers as `session_updated`. The server sends at most one `session_updated` per session every 2 seconds. If changes occur during that interval, it sends the latest summary after the interval. Spoke summaries on the hub carry `agents` and `turn` the same way.

Single-session summaries for attach, start/resume, and stop resolve the exact non-archived session ID from the metadata index, including sub-agent and tool sessions omitted from `list_sessions`. They reconcile the requested session's heartbeat and competing main bindings for its PID without listing unrelated historical sessions. Duplicate paths retain the directory's newest-path selection and the resume index's separate `firstMessage` and `model` selection.

A session attachment includes a snapshot of RPC state, messages, and agents plus a runtime instance ID and event sequence. Frames are JSON lines of up to 64 MiB, so the snapshot of a long session fits in one frame; a larger frame closes the connection. A frame ends at LF only: message text can contain U+2028 and U+2029 unescaped, so clients must not split frames with a reader such as Node `readline` that also ends lines there. Send RPC commands inside `session_rpc`; the server maps inner request IDs to the worker. Observers can request state only. Control attachments can mutate the same session. The server rejects `new_session`, `switch_session`, `fork`, and `clone` inside `session_rpc`. The `call_tool` RPC command invokes an active tool in the attached worker and returns its result. A dialog answer (`extension_ui_response`) goes to the worker with its dialog `id` and gets an immediate success response. The first answer settles the dialog; the worker ignores a later answer from another client. The snapshot's `pending_dialogs` lists the worker's open `select`, `confirm`, `input` and `editor` dialogs, oldest first, as the `extension_ui_request` frames the worker sent (`secret` included), so a client that attaches after a dialog was sent can show it. The list is taken at the snapshot's watermark. When the server forwards an answer to a known pending dialog, it removes the dialog from the list and publishes `{ "type": "extension_ui_dismiss", "id": "<dialogId>" }` as a sequenced session event to all attachments. The same sequence and buffering rules apply to this event and worker events, including during attachment from `firstSequence` on. Answers to unknown or already closed dialogs do not generate this event. A dialog also leaves the list when the worker dismisses it or exits. The server keeps only requests, never answers, and does not publish response values in events. `questions` dialogs are not in it: clients get them from `list_questions`. `prompt`, `steer`, and `follow_up` have no response time limit, because an extension command such as `/delete` answers only after its dialog closes; other RPC commands fail after 30 seconds. `/delete` and `/archive` end the worker, and the session leaves `list_sessions`.

On attach, the server sends [`get_messages`](rpc.md#get_messages) with `includeStreaming: true`. If an assistant reply is in progress, `snapshot.get_messages.streamingMessage` holds its current partial message. It is separate from `snapshot.get_messages.messages` and is absent when no assistant message is streaming. An ordinary `get_messages` request through `session_rpc` still returns history only. The history response sets the replay boundary: `firstSequence` is the first event sequence after that response, even when later events arrive in the same batch.

`hello` reports `home`, the server machine's home directory (`os.homedir()`), so a client can expand and shorten `~` in paths on that machine. `start_session` with `cwd: "~"` starts in the same directory.

`start_session {cwd, name?, resumeSessionId?, toolSession?, parent?}` starts a server worker in `cwd` and returns `{ session }`. `resumeSessionId` reopens an ended session, main or sub-agent. When the session's model is not available, it still starts, without a model: the worker's `get_state` has `modelError` (`Could not restore model …`) and `prompt` fails with it until `set_model` selects a model (see [RPC `get_state`](rpc.md#get_state)). `toolSession: true` marks a [remote tool](#running-tools-on-another-machine) session. `parent: { hostId, sessionId, agentId }` (non-empty strings without `/`) starts the new session as a sub-agent of that agent on that machine (see [Sub-agents on another machine](#sub-agents-on-another-machine)); with `resumeSessionId` it fails with `invalid_request`.

`list_directory {path}` lists one level of a directory on the server machine, so a client can complete paths there. `path` must be absolute; it is not expanded (expand `~` with `home` first). The result is `{ entries: [{ name, dir }] }`: every entry, hidden ones included, sorted by name in UTF-16 code unit order and capped at the first 500. `dir` is `true` for a directory and for a symlink to one. A missing path fails with `not_found`, a path that is not a directory with `not_a_directory`, and a relative path with `invalid_request`. On the hub, send it with a spoke's `hostId` to list that machine's disk.

`hello` reports `questionStoreHost`: the configured `supervisor.host`, or this host when no Supervisor host is set. `list_questions` returns the pending `ask_questions` dialogs of this host's server workers (question ID `<sessionId>:<dialogId>`) and, only on the Supervisor host, the Supervisor store questions of TUI sessions escalated to the user (review `escalated`, question ID `a<id>`). Each call has exactly one question ID. For a server session, the dialog is the question and its Supervisor store record is a review job that is never listed: the dialog has review `none` with no Supervisor, `supervisor` while the Supervisor reviews it, and `escalated` after the session's `extension_ui_update` reports the escalation (the server then publishes `question_updated`). A TUI session's dialog is not visible to the server, so its store record (marked `inbox` in the request payload) is listed instead once escalated. Clients show only pending questions with review `none` or `escalated`; an answered or withdrawn question leaves the list. Answer an escalated dialog on the session's own host, like any dialog: that settles the call and withdraws the store record. An answer from the Supervisor or in the Supervisor session settles the call too and dismisses the dialog. Questions under parent review, child-agent questions, and unsupervised TUI dialogs are not included in this slice. Clients merge `list_questions` results from every machine. Answer a direct question on its origin host; answer an escalated question on the Supervisor host. A question ID that belongs to another host returns `not_found`.

`stop_session` ends the worker and returns `{ session }` with the session's ended summary from the session directory. A session that never persisted a transcript leaves the directory when its worker exits; the response is then its last directory entry with `status: "ended"`, `owner: "external"` and `attachment: "none"`. A worker that already exited on its own is no longer owned, so `stop_session` for it fails with `not_managed`.

## Hub

One machine is the hub; clients such as pi-desktop connect to the hub only, and the hub reaches every other machine (a spoke). Set `server.hub` in pi settings to the hub's SSH destination on every machine:

```json
{ "server": { "hub": "agent-server" } }
```

- On the hub, `server.hub` equals the local host ID (`PI_SERVER_HOST_ID`, else the hostname). The hub accepts spoke links.
- On any other host, `pi server` keeps one outbound link to the hub and reconnects after it ends, with exponential backoff from 1 s to 30 s with jitter. Spokes dial out, so a laptop behind NAT works.
- Without `server.hub`, `pi server` runs alone, as before.

The link command is `server.hubCommand` (an argv array). The default is:

```sh
ssh -T -o BatchMode=yes -o ConnectTimeout=10 <hub> ~/.local/bin/pi server --link
```

A non-interactive SSH shell often does not have `~/.local/bin` on `PATH`, so `ssh <hub> pi ...` fails with `pi: command not found`. The default names the installed binary, and the remote shell expands `~`. If pi is installed somewhere else on the hub, set `server.hubCommand`, for example `["ssh", "-T", "agent-server", "/usr/bin/pi", "server", "--link"]`. The command must start a JSONL stream to the hub's `pi server` on stdin and stdout.

`pi server --link` is the hub end of the link. Like `--stdio`, it connects stdin and stdout to the local socket. The spoke sends `{"type":"link_hello","version":1,"hostId","serverInstanceId","home"}` first; `home` is the spoke's home directory, which the hub reports in its machine entry. The hub answers `{"type":"link_hello_ack","version":1,"hostId"}`, or `{"type":"link_hello_rejected","error":{code,message}}` and closes. Codes: `not_hub`, `invalid_link_hello`, and `duplicate_host` (another link for the same `hostId` is still connected; a link replaces an earlier one only after that one has closed).

### Routing

Routed commands take an optional `hostId`. The [local grant commands](#granting-one-session) are not routed; their `hostId` names the grantee, not the server that handles the command.

- No `hostId`, or the hub's own `hostId`: the hub handles the frame locally.
- Another `hostId`: the hub forwards the frame over that spoke's link with its own request ID, and returns the spoke's response with the client's `id` and `hostId` added. A frame for an offline or unknown machine fails with `machine_offline`; a forwarded request that is pending when the link drops fails with `machine_offline` as well. A `hostId` on a server that is not the hub fails with `not_hub`.
- Attachments, control, and subscriptions stay per client connection on the spoke. When a hub client disconnects, the spoke releases its attachments.
- `session_event` frames from a spoke have `hostId`. Events from the hub itself can omit `hostId`.

### Machines and aggregated lists

`list_machines` returns `{ machines: [{ hostId, status: "online"|"offline", lastSeenAt, home?, serverInstanceId?, load? }] }`, with the hub first. `home` is the machine's home directory; it stays while the machine is offline, and it is absent for a spoke whose `link_hello` has none (an older pi). `serverInstanceId` is present only while the machine is online. `load` is `{ cpu, memory }`, whole percents: CPU busy over the last 5 seconds and memory in use (total minus available). It is present only while the machine is online: the hub samples its own every 5 seconds, and a spoke sends `{ "type":"link_load", "load": { cpu, memory } }` over its link when the hub accepts it and every 5 seconds after (an older spoke sends none). The request subscribes the connection to `{ "type":"machine_updated", "machine": { hostId, status, lastSeenAt, home?, serverInstanceId?, load? } }`, sent on every status change and every load sample.

On the hub, every entry in `list_sessions` and `list_questions` has `hostId`.

- With no `hostId`, the result has the hub's entries and the last known entries of every spoke. Spoke entries have `stale: false` while the spoke is online and `stale: true` while it is offline. The hub keeps the snapshots current from the spoke's `session_updated`, `session_removed`, and `question_updated` events. A pending question that ends without an answer (its dialog is dismissed or its worker stops) gets a `question_updated` with `state: "cancelled"`. Those events reach hub clients with `hostId` and the spoke's own `revision`; revisions are per machine.
- With the hub's `hostId`, the result has only the hub's entries.
- With a spoke's `hostId`, the spoke answers. When a spoke comes back online, clients should send `list_sessions` and `list_questions` with that `hostId` again to refresh it. The hub also sends `{ "type":"resync_required", "scope":"sessions"|"questions", "hostId" }` after it reloads a spoke's snapshot.

An offline spoke keeps its last snapshot on the hub until it reconnects. The hub keeps snapshots in memory only.

### Sub-agents on another machine

`spawn_agent` with `host` (a host ID such as `aso`) and optional `cwd` (default: the parent's cwd) runs the child as a worker on that machine through the hub. The parent connects to the hub as a protocol client: over the local socket on the hub, else with the `server.hubCommand` link command. It sends `start_session` with `hostId`, `cwd`, the child's display name, and `parent` (the parent's host ID, session ID, and agent ID), `attach_session` in control mode, and the assignment as a `session_rpc` `prompt`. The child is complete at its run's `agent_settled` event; its last reply is the result that `wait_agent`, the agent list, and the parent's mailbox receive, as for a local child. Then the parent sends `stop_session`. `host` set to the local host ID runs a local sub-agent in `cwd`, not a server worker.

- The child is a fresh session on that machine, with its default model and tools; `context: "inherit"` is refused. Because of `parent`, the target starts the worker with `--subagent-of pi-host://<hostId>/<sessionId>/<agentId>`: its session metadata has `is_subagent = 1` and that reference as `parent_session_path` (also the transcript header's `parentSession`). So the target's `list_sessions`, `session_updated`, and `pi -r` do not show it; it shows once, as an agent of the parent session. `start_session` with `resumeSessionId`, `attach_session`, `session_rpc`, and `stop_session` still answer for it, and the target server reopens it after a restart. `delete_session`, `rename_session`, `archive_session`, and `move_session` fail with `not_found` for it; the idle archive compresses its transcript like any other. Its assignment ends with the parent's session ID and host, so it can use `send_agent_message` with `toHost` over the [relay](../../../docs/specs/multi-agent.md#cross-host-messaging) before it finishes.
- The agent records `transcript: { host, sessionId }` and no local path. When the parent restarts, the worker keeps running; the restarted parent attaches to it again, does not prompt it again, and waits until it is idle. `close_agent` sends `abort` to the worker.
- `steer_agent` is not delivered to a remote child.
- A target with `server.allowRemoteExecution: false` refuses the child; see [Refusing remote execution](#refusing-remote-execution).
- `grantHostAccess: true` lets the child run tools and sub-agents on this machine when this machine refuses remote execution; see [Granting one session](#granting-one-session).

### Running tools on another machine

The `bash`, `pyrun_eval`, and `browser-cli` tools accept `host` with a pi server host ID. Omit `host`, or set it to the local host ID, to keep the existing local execution path. `bash` and `pyrun_eval` also accept `cwd` for the remote worker; it defaults to the caller's current working directory. The target machine must have the requested tool available, including its executable dependencies.

Remote tool calls use the same hub connection as remote agents. The first call from a session agent to a host and `cwd` sends `start_session` to the target with `hostId`, `cwd`, and `toolSession: true` and attaches in control mode; each call then sends `session_rpc` with `call_tool`, and the tool result returns in the RPC response. `browser-cli` has no `cwd`: its remote session starts in the target's home directory (`start_session` takes `cwd: "~"` as the server machine's home). Later calls from the same agent to the same host and `cwd` reuse that remote session, so remote state carries over between calls: the `browser-cli` tab, and Pyrun `session_id` ctx. The remote session is stopped with `stop_session` when the local session ends, or when a call is aborted (which ends the remote tool) or fails; the next call then starts a new one. Unknown or offline host IDs return a `machine_offline` error. A tool session is not in `list_sessions` or `session_updated` and is not reopened after a server restart; `start_session`, `attach_session`, `session_rpc`, and `stop_session` still answer for it. A target with `server.allowRemoteExecution: false` refuses the call; see [Refusing remote execution](#refusing-remote-execution).

### Refusing remote execution

Set `server.allowRemoteExecution` to `false` on a spoke so that other machines cannot run tools or sub-agents on it:

```json
{ "server": { "hub": "agent-server", "allowRemoteExecution": false } }
```

The spoke then refuses a `start_session` that arrives over its hub link with `toolSession: true` or `parent`. The error code is `remote_execution_refused` and the message is `<hostId> refuses remote tools and sub-agents (server.allowRemoteExecution is false)`. The remote `bash`, `pyrun_eval`, or `browser-cli` call, or the `spawn_agent` call, returns that error as its result and does not retry. The default is `true`. The server reads the setting when it starts.

#### Granting one session

A session on the spoke can start a child on another machine with `spawn_agent` `host` and `grantHostAccess: true`. The spoke then lets that child run tools and sub-agents on it, despite `allowRemoteExecution: false`:

1. After the child's `start_session` succeeds, the spoke mints a random token and keeps only its SHA-256 hash: one file `remote-grants-issued/<hash>.json` in its agent directory, with the child's host and session ID.
2. The spoke sends `store_remote_grant` (`hostId`, `sessionId`, `grantorHostId`, `token`) to the child's machine. That server accepts it only for a session it runs and keeps the token in `remote-grants/<sessionId>.json` in its agent directory (mode `0600`).
3. The child's remote tool sessions and remote `spawn_agent` calls to the spoke send the token as `grant` in `start_session`. The spoke accepts a `start_session` from its hub link with an issued grant.
4. A local sub-agent of the child gets a copy of the child's grants, so the grant covers every tool call and sub-agent of that session tree.
5. When the child agent leaves the running state (completed, failed, or closed), or the spoke cannot attach to it again after a restart, the spoke removes the hash. New `start_session` requests with the token are then refused with `remote_execution_refused`; the child's tool sessions end when its worker stops.

`grantHostAccess` requires `host` on another machine. The grant is not a sandbox: the child gets the same access to the spoke as a local session, and anyone who can read the child machine's agent directory can use the token until the child finishes.

To grant access to an existing session, connect to the grantor's local socket with `pi server --stdio` and send `hello` with version `1`. Then send one command per line:

```jsonl
{"id":"1","type":"grant_remote_execution","hostId":"agent-server","sessionId":"<sessionId>"}
{"id":"2","type":"list_remote_grants"}
{"id":"3","type":"revoke_remote_execution","hostId":"agent-server","sessionId":"<sessionId>"}
```

- `grant_remote_execution` sends a new token over the grantor's hub link. It returns `data: {}` after the grantee's server accepts it. The grantee must be a running server worker (it can be idle); an ended or unmanaged session returns `not_managed`. If delivery fails, the grantor removes the new hash.
- `list_remote_grants` returns `data: { grants: [{ hostId, sessionId, createdAt }] }` from the grantor's issued grants. `createdAt` is a UTC ISO 8601 string. The response includes no tokens or hashes.
- `revoke_remote_execution` removes all issued grants for the pair and returns `data: {}`. Unlike a `spawn_agent` grant, a manual grant is not revoked when the grantee ends. Revocation refuses new remote tool calls (including on cached tool workers) and new remote sub-agents. It does not cancel work already dispatched.

These three commands return `not_allowed` over a hub link. A manual grant takes effect for later calls from the existing session and for its new local sub-agents.

The setting does not change:

- Local clients of the spoke and its own sessions, including their tools and sub-agents on other machines.
- Other commands that arrive over the hub link: listing, attaching, prompting, starting and resuming normal sessions, answering questions, and moving sessions.
- Cross-host messages (`send_agent_message` with `toHost`, the relay).

On the hub the setting has no effect, because spokes do not send `start_session` to the hub.

### Moving a session to another machine

`move_session { hostId?, sessionId, toHostId, dryRun? }` moves a session from its machine (`hostId`, routed as any command) to `toHostId`, through the hub. The session's machine runs the move and streams the files to the target over the hub link; no other connection is made. A spoke sends its frames to the hub as `{ "type":"link_request", "frame" }` link frames and gets `{ "type":"link_reply", "frame" }` back; the hub also accepts `store_remote_grant` over that link when the grantor ID matches the connected spoke. `move_session_receive { step, ... }` is the target side (`probe`, `prepare_cwd`, `begin`, `chunk`, `commit`, `abort`); clients do not send it.

- Only an idle session moves. A server worker must have no running turn; it is stopped before the copy. A session open in a pi process that the server does not own (a terminal) is refused. Running sub-agents and background jobs are refused. The refusal is `not_idle`, and its message names the reasons.
- The session keeps its ID. The target registers it in its control database with the same name and metadata (goal, model, thinking level). The transcripts of its sub-agents (usually `.jsonl.zst`) move with it; their `parentSession` header and parent path point at the new location. A session moving back to a machine that archived it on an earlier move replaces that archived copy (its transcripts and control rows are removed); a file name still taken on the target gets a new timestamped name.
- After the target commits, the source archives its copy as `archive_session` does. The response names the machine (`archivedOn`) and file (`archivedPath`) of the archived copy.
- Above 50 MB on disk (all transcripts), only the tail moves: the target gets a new transcript with the header, an `older_history` custom entry as its root (`{ hostId, sessionId, sessionPath }` of the archived copy on the source), and the current branch from the latest compaction's kept entries on. A large session without a compaction is refused with `no_compaction`.
- The folder (`cwd`) keeps its path. When the target has it, the session uses it (`existing`). Otherwise, when the folder is in a git repository with an `origin` remote, the target clones origin to the repository's path and checks out the same branch (`clone`); for a worktree it clones the main repository (or fetches it, when the target has it) and runs `git worktree add` for the same path and branch (`worktree`). The move is refused first, with `unpublished_changes` and a list, when the repository has uncommitted changes, commits that are not on `origin/<branch>`, or a branch that is not pushed. A repository without `origin` fails with `no_origin`, a detached HEAD with `detached_head`. A missing folder that is not a repository is created empty (`create`).
- A session the target already has (not archived) fails with `already_exists`.

`dryRun: true` runs every check and returns the plan without changes: `{ dryRun, sessionId, name, fromHostId, toHostId, cwd, mode: "full"|"tail", bytes, folder }`, where `folder` is `{ action: "existing"|"create" }`, `{ action: "clone", origin, branch, repoPath }`, or `{ action: "worktree", origin, branch, repoPath, worktreePath }`. A move returns the same fields without `dryRun`, plus `folder.message` (what the target did), `targetSessionPath`, `archivedOn`, `archivedPath`, and, for a tail move, `olderHistory`. Open the moved session with `start_session { hostId: toHostId, cwd, resumeSessionId }`.

Test options (environment of the server): `PI_SERVER_MOVE_FULL_COPY_MAX_BYTES` lowers the 50 MB limit on the source; `PI_SERVER_MOVE_TARGET_ROOT` puts every folder the target checks or creates under that root, so a test with both servers on one disk sees the folder as missing.

## Limits

The server records the sessions its workers own in `server-sessions.json` in the agent directory. When it starts, it reopens each recorded session whose worker was killed with the server (a restart, a signal, a crash); a reopened worker continues an interrupted run as any resumed session does. A session stopped with `stop_session`, or whose worker quit with exit code 0, is not reopened. A session that has a live writer elsewhere, or that left the session directory, is skipped and forgotten. Use `pi server --help` is not currently supported; see this page for the v1 contract.
