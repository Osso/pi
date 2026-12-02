Session control DB is the global control channel for the coding-agent runtime.
It lets an outside harness submit one incoming prompt and read the last assistant
reply without changing the JSONL transcript format. Its multi-agent liveness integration is described
in [docs/wiki/systems/multi-agent.md](../wiki/systems/multi-agent.md) and
[docs/wiki/systems/session-directory-tools.md](../wiki/systems/session-directory-tools.md).

## What it must do

- [x] Store the configured control database at `$XDG_STATE_HOME/pi/control.sqlite`, or
  `~/.local/state/pi/control.sqlite` when `XDG_STATE_HOME` is unset.
- [x] `PI_CODING_AGENT_STATE_DIR` overrides the state root, so the configured database is
  `<PI_CODING_AGENT_STATE_DIR>/control.sqlite`.
- [x] Explicit directory arguments remain available and resolve to `<directory>/control.sqlite`
  for isolated internal and test databases.
- [x] When a fork or in-place JSONL import reopens a transcript, use the running session manager's
  explicit control DB path instead of the default path.
- [x] Do not automatically fall back to or migrate a legacy control database from the agent config
  directory. Deployment moves the live database to the state-root path while all runtimes are stopped.
- [x] Open the control database with multi-consumer SQLite settings (WAL journal
  mode, busy timeout, NORMAL synchronous) to support concurrent Pi sessions;
  these settings do not guarantee freedom from `SQLITE_BUSY`. Bun connections must finalize every
  prepared statement before close so polling runtimes do not retain database file
  descriptors or eventually block coordination through descriptor exhaustion.
- [x] Default the shared SQLite busy timeout to 10,000 ms (previously 5,000 ms)
  for both read-only and shared configured connections; honor explicit caller
  `busyTimeoutMs` overrides. Existing retained connections keep their configured
  timeout; the new default applies only to newly configured connections using
  the updated code, so running old binaries require restart to adopt it.
- [x] Store incoming harness messages outside the JSONL transcript.
- [x] Address incoming messages: `pi control send --pid <pid>` requires the PID to be a live, verified Pi process,
  resolves it to the session of its newest healthy session-health row, and stores that session ID on the message; it
  fails with exit code 1, without queuing or signaling, otherwise. Without `--pid`, the message is unaddressed.
- [x] At startup a session claims the newest pending message addressed to it or unaddressed, and supersedes its other
  pending addressed and unaddressed messages. Messages for other sessions stay pending, so concurrent sends to several
  restarting sessions each reach their own session. Only interactive sessions with the Supervisor enabled claim.
- [x] Submit a claimed message with `streamingBehavior: "steer"`, because a restarted session may already be
  continuing its interrupted turn. Mark it completed after it is submitted to the agent.
- [x] Renew Architect request claims by deduplicating request IDs before persistence,
  applying one set-based update, and validating every requested row in the same
  immediate transaction. Completed rows remain acceptable; any missing, foreign,
  or otherwise lost claim rolls back the entire renewal. Architect and Supervisor claim result rows are mapped to
  public request objects after the transaction releases the writer slot.
- [x] A Supervisor caller can atomically cancel only its own pending or claimed request; cancellation stores terminal `cancelled` state and a typed error response, clears claim authority, excludes the row from future claims and recovery, and makes late completion fail closed.
- [x] Claim, release, fail, and deliver runtime-directed messages only on their canonical `multi_agent_mailbox_messages` row. Eligible delivery records `status: claimed`, `claimedAt`, and exact `claimantProcessIdentity`, never deleting at claim time.
- [x] CAS-delete a claimed session-directed message only after recipient acceptance is durable in the transcript. Accepted user/steer/tool-result entries carry `(storeRef.sessionPath, messageId)` metadata in the same record; handled interception uses a small custom entry. Flush acceptance before the first assistant response and before deletion. Unaccepted hand-off failures return the claim to pending.
- [x] At listener registration recover only exact dead claimants or superseded same-PID runtime incarnations. Inspect the registered recipient transcript, including inactive branches: marker present deletes the exact claim without redelivery; marker absent resets it to pending. No receipt/tombstone table or schema-version change (15).
- [x] Store only the latest assistant message for external readers.
- [x] Provide `pi control send`, `pi control restart --session-id <session-id>`,
  `pi control last`, and `pi control path` so harnesses and operators use the CLI
  instead of reading or writing SQLite directly. Session restart resolves the exact
  live session health row and signals its PID with `SIGHUP`. The send subcommand
  treats `-h`/`--help` as a help request: it prints usage to stdout, exits 0, and
  enqueues nothing.
- [x] Store each session display name only in `session_metadata.name`. The v14→v15 control-DB migration runs under lifecycle quiescence, normalizes legacy `named_sessions.name` values, applies them only to matching `session_metadata` rows, gives legacy values precedence when both stores diverge, discards orphan legacy rows, and drops `named_sessions`. `NULL` means never named and remains autoname-eligible; `''` means explicitly cleared and blocks autonaming; a nonempty value is the current name. Name persistence uses only metadata; active-session rename and clear operations also update runtime state and emit `session_info_changed`; JSONL `session_info` entries remain parseable historical records but are ignored and never newly written.
- [x] Store the current session cwd, model provider/model ID, and thinking level in the
      session metadata row. Resume and restart treat these values as authoritative; ordinary
      metadata snapshots preserve them when callers update unrelated fields, and model/thinking
      changes do not append new JSONL setting entries. When the current cwd is known in the control
      DB, startup restores it without searching history before the latest compaction. Without that
      metadata, restore retains the existing transcript-based cwd behavior. Existing sessions without
      model or thinking values use configured defaults; no existing-session settings backfill runs.
- [x] Session-listing metadata is maintained incrementally: appended entries fold into a
      per-session accumulator (rebuilt only after wholesale entry replacement such as resume,
      branch, or new session), and entries that cannot change session metadata (custom entries,
      labels, compaction records) do not trigger a metadata write at all. Generic metadata
      snapshots never write `goal_json`; goal mutations use the dedicated goal writer so stale
      snapshots cannot overwrite newer active, paused, or completed state. Each resident Architect and
      Supervisor role retains metadata for exactly one archived service-history transcript; opening a role
      prunes stale resident transcript metadata.
- [x] `session_metadata` stores only the first user message, never accumulated transcript text, so
      per-append metadata rewrites stay bounded. Opening a control DB whose `session_metadata` still has
      the legacy `all_messages_text` column drops that column.
- [x] Resume lists read `session_metadata`: Current Folder,
      All, and Archived return only non-resident main-session rows matching archive state, cwd, and
      configured session-directory scope; resident Architect histories are excluded from
      every picker scope. The first active-session list for a session root (the default sessions
      directory or a configured session directory) indexes every transcript under that root once and
      records the root in `session_metadata_indexed_roots`; transcripts that already have a row keep it.
      After that the index is authoritative for the root and no transcript scan runs, so `--session <id>`
      finds sessions from every project even when they were written before the index existed. Startup
      empty-session cleanup uses an index-scoped lookup of active non-subagent zero-message candidate IDs
      and paths; it does not scan the full `session_metadata` table, while resident, file, liveness, and deletion checks remain unchanged.
- [x] Store multi-agent state as per-entity rows keyed by session path
      (`multi_agent_agents`, `multi_agent_runtime_owners`, `multi_agent_terminal_outbox`,
      `multi_agent_mailbox_messages`, `multi_agent_counters_v2`): one row upsert per mutation, restore
      selects the session's rows. Runtime ownership acquisition is transactional and stores the exact Linux
      process identity `(pid, /proc/<pid>/stat startTimeTicks)`; a live exact owner rejects replacement,
      while a dead identity permits takeover without timers, heartbeats, expiry, renewal, lease IDs, or
      fencing counters. Attached ownership acquisition preflights supervisor, agent, ownership, and
      process-liveness state read-only, returns an unchanged exact existing ownership without reserving the
      writer lock, and revalidates the supervisor, agent payload snapshot, and ownership snapshot before
      atomically taking over ownership and advancing the agent revision. Session-owned agents recover through
      the registered owning supervisor; startup also
      globally reconciles exact dead detached runners without a recovery-leader lease. Dead detached-runtime candidate
      lookup uses the persisted detached/lifecycle index before exact owner and liveness validation. Lifecycle mutations
      validate the agent, exact process ownership, and requested transition from read-only snapshots, and
      prepare any detached-cancellation payload before reserving the writer; the commit revalidates the exact
      agent snapshot and owner predicate, then atomically updates lifecycle state and persists the cancellation
      command. Steering mutations likewise validate the agent, exact ownership, transition, and sender/
      recipient listener identities before reserving the writer; agent serialization plus mailbox JSON and routing
      preparation run read-only before the coupled transaction. The prepared mailbox uses a validated generated-ID
      template; message-counter allocation remains inside that transaction, where the allocated ID is spliced into
      the template, so rollback preserves numbering and agent/mailbox atomicity. The commit revalidates those
      snapshots and atomically updates the agent and persists the prepared canonical mailbox payload.
      Steering delivery validates the agent, exact ownership, transition, and canonical message payload before
      reserving the writer; the runtime-readiness commit revalidates both payload snapshots and atomically updates
      the agent and claims the message row. Deletion follows durable recipient transcript acceptance. Terminal mutation preflights exact ownership, replay identity, transition legality, and
      descendant state read-only; its commit revalidates the agent snapshot and owner predicate, recursively
      rechecks that no persisted descendant is nonterminal, and atomically persists the terminal agent and one
      outbox row. Detached-job finalization resolves the candidate session path from exact ownership rows and
      preflights path uniqueness, replay identity, terminal payload, lifecycle, ownership, and descendant state
      read-only. Its commit revalidates unique ownership, the agent snapshot, and recursive descendant absence in
      one CAS fence, then atomically persists the terminal agent, outbox row, and optional detached transport
      insert. Detached terminal/recovery transport JSON and routing are prepared before the transaction; only the direct insert of the prepared canonical
      transport payload is coupled to terminal state. Exact replays return the existing terminal result
      without reserving the writer. Lifecycle transactions read revision internally, verify session/agent/process ownership, update
      the agent row, and enqueue one pending completion notification in the same immediate SQLite transaction.
      The agent row is terminal truth; the outbox is only a delivery queue.
      Exact retries return the committed terminal revision without rewriting rows; conflicting predicates fail
      without creating another notification. Outbox rows use atomic single-claim delivery; failures return
      the same row to pending with an incremented attempt count and retained error, while successful projection
      acknowledgement atomically deletes the exact claimed outbox row. No delivered status, receipt, or tombstone
      is retained; the legacy `delivered_at` column stays unused because dropping it needs a quiescent migration. Poisoned rows remain failure records for seven days and are cleaned hourly;
      cleanup never expires pending or claimed outbox work. Exact terminal/finalization replays validate durable
      terminal agent state and matching ownership/result details without requiring an outbox row or enqueueing again.
      Authorized recovery replay returns the committed lost-runtime terminal revision only with released ownership;
      ordinary reconciliation selects nonterminal agents. The schema version is unchanged, so old and new runtimes
      share the control DB during rolling restarts. An idle outbox claim performs a read-only eligibility probe and
      returns without reserving the writer lock; when stale claims need recovery, that recovery remains in the
      immediate transaction, and the pending-row selection plus claim is one atomic `UPDATE ... RETURNING`.
      Runtime-mailbox claim, delivery, and dead-claim recovery prepare and serialize transition payloads before
      each short transaction; the transaction revalidates authority and performs the exact-payload compare-and-swap,
      while public message mapping occurs after commit. Child construction occurs before persistence: pure child payload, ID, lifecycle, parent-ID
      validation, and serialization complete before writer acquisition; parent lifecycle validation and
      uniqueness run as read-only preflight, while the commit revalidates the exact parent snapshot and
      atomically inserts the child and ownership rows. Failed-child persistence applies the same pre-lock
      boundary to payload/lifecycle/revision/parent-ID validation and serialization; its commit revalidates
      the exact parent snapshot and uniqueness before atomically inserting the failed child and terminal
      outbox rows. Success commits the child row as `running` revision 1 with ownership, while construction
      interruption or failure commits `failed` revision 1. Attachment payload, ID, origin, lifecycle,
      revision, and serialization complete before writer acquisition; parent lifecycle and permission
      validation plus uniqueness run read-only, while the commit revalidates the exact parent snapshot and
      atomically inserts the attachment. No persisted `queued` or `starting` startup row exists. Multi-agent
      activity, transcript, and slot metadata updates validate read-only, then use bounded exact-payload
      compare-and-swap writes; activity updates also require the exact persisted runtime owner in the
      update predicate. Detachment marking likewise validates lifecycle and exact ownership without
      waiting for an unrelated writer; a valid mark atomically sets `detached` and advances revision,
      while stale or foreign ownership rejects without side effects. Repeated identical transitions are
      idempotent. Concurrent SQLite contenders serialize, repository code reads/increments revision
      internally, and mismatched process ownership rejects without side effects. Legacy
      artifact tables/columns are not initialized, read, written, or relocated; the legacy
      `multi_agent_counters` table is only migrated into `multi_agent_counters_v2`.
- [x] Allocate persisted multi-agent agent and message IDs with one atomic incrementing upsert
      that returns the allocated value. Legacy counter rows are merged by maximum value during
      migration, then the legacy counter and artifact tables are dropped so relocated state cannot
      be resurrected or reuse IDs; concurrent allocators receive unique contiguous values without a
      read/increment/upsert race.
- [x] During schema initialization, perform an atomic, durable, one-time cleanup of legacy
      `artifactIds` and `artifactRefs` fields in persisted agent and mailbox payloads, rewrite cleaned
      rows, install schema-versioned SQLite INSERT/UPDATE triggers on both payload tables, and continue
      restoring supported state. Already-migrated opens skip the writer transaction and full-table scan;
      the triggers prevent older binaries from reintroducing legacy keys. Malformed rows remain stored
      for contextual restore validation.
- [x] Fence lifecycle writers by control-DB protocol version. A runtime rejects databases with a newer
      schema before initialization. Protocol activation scans listener, health, and exact runtime-owner
      process identities before reserving the writer, refuses to upgrade while any verified Pi or detached
      runner remains active, then revalidates the exact persisted migration-state snapshot inside the
      immediate transaction before converting legacy rows. A changed listener, health, owner-table shape,
      or persisted process-identity set aborts migration for retry; legacy rows convert only after full
      runtime quiescence. No connection-local authorization UDF, trigger token, compatibility writer, or
      fallback mutation path
      exists; construction/source-scan tests keep production lifecycle calls behind `LifecycleCoordinator`
      plus the detached runner's narrow exact-owner finalizer from in-memory identity, outcome, and output
      metadata; output artifacts remain diagnostic only. Migration is an intentional atomic writer fence: legacy payload
      enumeration, transformation, validation, serialization, and rewrites remain inside the one migration transaction
      after the quiescence snapshot is revalidated.
- [x] Detached terminal lifecycle mirroring uses the committed agent's `detached === true` and
      `suppressTerminalNotification !== true` predicate, not retained mailbox rows. Finalization and
      dead-runtime recovery persist that job's terminal transport with the terminal agent row; delivery
      deletion and listener rebind must not produce a second terminal transport.
- [x] Delete every `multi_agent_mailbox_messages` row whose `createdAt` age is >=24 hours,
      regardless of undelivered status (`pending`, `claimed`, `accepted`, `rejected`, or `failed`).
      Delete preexisting rows with missing/null or unparseable `createdAt`; never use `updated_at` as an age fallback.
      Do not backfill unknown births or repair them on update.
- [x] Expired mailbox messages cannot replay, deliver, or resurrect from in-memory projections,
      persisted state, or terminal-notification retries, including across restart. Reads, restore,
      claims, and delivery compare-and-swap writes reject expired messages even between cleanup ticks.
      Stale upserts skip persistence, enqueues fail explicitly, and updates preserve original `createdAt`.
      Store exposure, consumption, and projection enforce expiry; coordination polling prunes memory.
      Terminal retries do not reemit notifications for agents whose `updatedAt` is already expired.
- [x] Default missing/null `createdAt` to now once at the creation boundary for genuinely new
      canonical messages, including new inserts from already-running legacy SQL producers.
      Never default supplied invalid or stale dates. Preserve existing birth on updates and
      duplicate retries; defaulted retry dates do not change duplicate identity.
- [x] Every new canonical envelope receives a valid `createdAt`. Detached status requests/responses,
      Pyrun bridge requests/responses, and coordinator cancellation remain deliverable under expiry.
      Cancellation birth uses the mutation creation clock (`input.updatedAt`), never an old row's timestamp.
      Preserve payloads, routing, duplicate identity, and exact runner ownership.
- [x] Automatically clean expired mailbox messages on database initialization and every 60 seconds
      while a connection is retained. Stop maintenance after the final connection release; maintenance
      must not keep the process alive. A no-due cleanup remains read-only; a due cleanup deletes all
      expired canonical rows.
      Retention applies only to `multi_agent_mailbox_messages`, not transcripts, other history,
      or the separate shared-channel log.
- [x] Stored runtime-mailbox enqueues prepare and validate payloads before writing. Existing duplicate or
      conflicting rows are handled read-only; absent rows use one conflict-safe insert and validate a
      concurrent winner without rewriting it.
- [x] Multi-agent mailbox upserts prepare parent-target authorization, collision validation, and
      canonical claim-preserving merges from read-only snapshots. Unchanged canonical rows return
      without reserving the writer lock; changed or inserted rows revalidate the exact parent and
      mailbox snapshots before one atomic upsert, retrying bounded snapshot conflicts explicitly.
- [x] Reject conflicting reuse of a persisted mailbox message ID transactionally: updates are allowed
      only when both stored and incoming identities are complete and the sender, recipient, kind,
      thread, and message ID identity match; incomplete or conflicting reuse fails explicitly without
      overwriting the existing row.
- [x] Store per-session health state (`session_health`) for heartbeat-backed liveness used by
      `list_sessions` and Architect snapshots, including agent generation and last
      heartbeat/check fields.
- [x] Provide exact-owner lifecycle transactions for session-owned orphan reconciliation. Session health
      and exact listener-path assertions identify the one owning supervisor; unrelated sessions do not
      elect or share a recovery leader. Mutations use the persisted owner session/agent plus exact process
      identity; revision is repository-managed and never supplied by tools. Verified administrative restart
      may commit an explicit interruption; confirmed exact owner-process exit commits `failed/lost_runtime`
      from `running` or `aborted/lost_runtime` from `cancelling`, never a direct JSON rewrite or inferred result. Attached, terminal, current-live,
      and uncertain process-backed rows follow their explicit recovery policy. Detached-runtime
      reconciliation prepares candidate and exact runner-liveness scans without reserving the writer
      lock, then revalidates each confirmed dead owner and commits one recovery at a time in a short
      immediate transaction; unrelated candidates remain eligible for later passes. Direct dead-runtime
      recovery applies the same boundary to one expected owner: supervisor authority, agent, owner,
      descendant, and process-liveness checks run read-only first. Commit-time CAS revalidates the
      persisted supervisor/listener authority, exact owner and agent snapshots, and recursive descendant
      absence before atomically releasing ownership and persisting terminal state, the outbox row, and any
      prepared detached transport insert. Detached transport JSON and routing are prepared before the
      transaction; the canonical insert remains coupled to recovery state.
- [x] A main-thread listener registration persists its exact session path and assertion timestamp,
      atomically retires other main-session bindings for the same PID, marks their matching health
      rows ended and confirms the registered binding `ok`. Listener retirement removes only the
      `(session_id, agent_id, pid)` binding being disposed. A conflicting live owner fails with an
      actionable recovery message naming the PID and verified session cwd when available; it never
      guesses cwd.
- [x] Session-path relocation updates the main-listener path assertion in the same SQLite transaction
      as metadata, multi-agent rows, counters, and mailbox references, so no live-store mismatch is
      externally observable.
- [x] Store shared-channel messages and per-recipient cursors in `control.sqlite` so idle
      sessions can catch up from an append-only global coordination log.
- [x] `multi_agent_mailbox_messages` is the sole per-message runtime-delivery authority: each row owns payload, routing, claim identity, status, and failure until delivery deletes it. Runtime listener rows provide address resolution and wakeups only; no per-message runtime transport table exists. Schema migration folds valid legacy routing into undelivered canonical rows, deletes already-delivered legacy messages, resets legacy claims to reclaimable pending state, and drops the legacy table without a compatibility path. Dead claimed-row recovery scans authority and claimant liveness without reserving the writer lock, then revalidates each candidate and resets it to `pending` in a short immediate transaction. Runtime routing returns unchanged canonical payloads from read-only state; changed payloads use bounded compare-and-swap retries and fail explicitly if contention prevents routing.
- [x] A recipient that is not ready for direct active-input delivery leaves canonical mailbox rows
      `pending` and does not read their payloads into runtime memory. Once ready, delivery evaluates
      eligibility without reserving the writer lock. Claims prepare transition payloads before each short
      transaction; delivery revalidates exact listener/ownership authority and the observed canonical
      payload, then deletes the row atomically. Claimed delivery also validates exact claimant identity.
      Steering acceptance deletes its mailbox row in the same transaction as its owned lifecycle mutation.
      Live store projections discard delivered messages; status updates cannot recreate a deleted row.
      No delivered status, tombstone, or receipt table remains. The 24-hour expiry applies only to messages
      not yet delivered. A stored enqueue after delivery is a new message, not an idempotent retry; production
      producers do not re-enqueue a delivered store reference. Selected payloads proceed directly to active session
      input without an intermediate volatile queue. `wait_agent({})`
      uses the same delivery boundary on a coordination wake and returns all currently pending
      deliverable runtime-mailbox inputs, preserving sender/body formatting. Restart before a
      per-message write leaves the messages pending and recoverable. If another turn starts while
      idle delivery waits for the turn-start lock, delivery rechecks the active state and steers
      the message instead of attempting a conflicting prompt. Terminal notifications for
      completed agents and detached jobs interrupt active model thinking after durable delivery,
      while active tool execution remains uninterrupted.
- [x] Store prompt history in the control DB so concurrent Pi sessions append
  without overwriting each other's prompt history entries.
- [x] Migrate legacy JSON prompt history into the control DB when DB prompt
  history is empty. Legacy rows are trimmed and adjacent duplicates are removed read-only; blank input
  returns without reserving the writer, and nonblank rows use one conditional bulk insert so a concurrent
  winner leaves the existing history unchanged.
- [x] `/name <name>`, `/unname`, and active-session selector rename/clear persist the
  current value or an explicit clear in `session_metadata.name`. Active-session changes
  update runtime state and emit `session_info_changed`; the clear survives restart and
  blocks automatic renaming.
- [x] Opening the session picker opens it once per request.
- [x] Session restore lists show named sessions first in Current Folder and All
  scopes, including threaded restore mode; Archived scope preserves recent
  ordering; all scopes display session names and support clearing a selected
  session name from rename mode with an empty value.
- [x] Copied imports and forked/new sessions do not inherit the source session name;
  only an explicit rename stores a name for the new session.
- [x] On SIGHUP, restart the interactive process so startup can consume the
  control DB incoming message.

### Cross-host relay storage

- [x] `shared_channel_messages` adds nullable `origin_host` and `origin_id` columns and a unique `(origin_host, origin_id)` index where `origin_host IS NOT NULL`. Local posts leave both NULL; imports preserve peer origin and do nothing on conflict. Initialization is additive; control schema version stays 15, avoiding a rolling-deployment quiescence fence.
- [x] Canonical mailbox JSON carries optional `recipientHost` and persisted `relaySeq`. Foreign-host routing is excluded from local claims and delivery. Imported messages drop outbound host/sequence fields before local insertion; sender payloads remain pending until exact-payload acknowledgement deletion or 24-hour expiry.
- [x] `shared_channel_cursors` reserves three rows per peer with empty `agent_id_key`: `relay:<peerHost>` for channel forwarding, `relay-out:<peerHost>` for the outbound mailbox counter, and `relay-in:<peerHost>` for the highest applied inbound sequence. Mailbox sequence allocation and payload persistence share one transaction; resends reuse the stored sequence. Receiver import and high-water advancement share one transaction, and sequences at/below the high-water mark are acknowledged without reinsertion even after recipient delivery deletes the row.
- [x] Relay metadata stays bounded by peer count, without per-message receipts or tombstones. Sequence gaps caused by mailbox expiry are allowed; remaining messages forward in increasing sequence order.

## How it works

- [docs/wiki/systems/session-control-db.md](../wiki/systems/session-control-db.md) — storage,
  mailbox listing, and retention implementation status.
- [docs/wiki/systems/multi-agent.md](../wiki/systems/multi-agent.md) — coordinator-owned startup
  recovery and persisted agent lifecycle.
- [docs/wiki/systems/session-directory-tools.md](../wiki/systems/session-directory-tools.md) —
  liveness synchronization followed by owning-session recovery.

## Implementation inventory

- `packages/coding-agent/src/core/session-control-db/` — global SQLite path and schema,
  incoming-message claim/complete API, canonical mailbox delivery and listener/health lifecycle,
  per-session cwd/model/thinking metadata, multi-agent rows and counters, prompt-history and
  session-metadata APIs, and
  persisted spawned-agent ghost reconciliation.
- `packages/coding-agent/src/core/detached-job-control.ts` — timestamps status request/response envelopes.
- `packages/coding-agent/extensions/pyrun/src/detached-bridge.ts` — timestamps bridge request/response envelopes.
- `buildDetachedCancellationMessage` in `session-control-db/multi-agent-lifecycle.ts` — timestamps cancellation from the mutation creation clock.
- `packages/coding-agent/src/core/sqlite.ts` — shared multi-consumer SQLite open
  configuration helper used by the control DB.
- `packages/coding-agent/src/core/tools/channel-post.ts` — built-in tool that appends to the
  shared channel.
- `packages/coding-agent/src/cli/control-command.ts` — `pi control` command
  parser and output.
- `packages/coding-agent/src/main.ts` — claims a pending incoming message before
  interactive startup and dispatches `pi control`.
- `packages/coding-agent/src/modes/interactive/interactive-mode.ts` — submits a
  claimed incoming message and records the latest assistant reply.
- `packages/coding-agent/src/core/self-restart.ts` — SIGHUP restart handoff keeps
  the resumed prompt list empty unless a caller explicitly provides a prompt.

## Tests asserting this spec

- `packages/coding-agent/test/sqlite.test.ts` with `test/fixtures/sqlite-contention.ts` — Node read-only configuration reports 10,000 ms by default and 150 ms explicitly; separate Bun writer/contender processes prove the default write succeeds after a lock held >=6,500 ms and persists both rows, while an explicit 150 ms contender fails before writer release and persists only the writer row. The four tests also cover Bun prepared-statement/file-descriptor cleanup.

- `packages/coding-agent/test/host-relay.test.ts` — atomic sequence persistence/import, deletion isolation, ordered retries and fixed cursor count.
- `packages/coding-agent/test/suite/server-hub-relay.test.ts` — relay delivery between real `pi server` processes on isolated control DBs.

- `packages/coding-agent/test/session-control-db.test.ts`
- `packages/coding-agent/test/session-name-schema-migration.test.ts`
- `packages/coding-agent/test/session-manager/active-slice-load.test.ts`
- `packages/coding-agent/test/session-manager/file-operations.test.ts`
- `packages/coding-agent/test/startup-session-name.test.ts`
- `packages/coding-agent/test/suite/regressions/3686-session-name-event.test.ts`
- `packages/coding-agent/test/suite/regressions/session-active-slice-restart.test.ts`
- `packages/coding-agent/test/suite/regressions/reopen-session-control-db.test.ts` — verifies the replacement runtime opens a fork or an in-place import with the session's explicit control DB path.
- `packages/coding-agent/test/supervisor-request-repository.test.ts` — pending/claimed cancellation, claim exclusion, and late-completion fencing.
- `packages/coding-agent/test/control-command.test.ts`
- `packages/coding-agent/test/custom-editor-history.test.ts`
- `packages/coding-agent/test/session-selector-rename.test.ts`
- `packages/coding-agent/test/interactive-mode-session-rename.test.ts`
- `packages/coding-agent/test/self-restart.test.ts`
- `packages/coding-agent/test/interactive-mode-startup-input.test.ts`

## Mailbox verification

- [x] `test/runtime-mailbox-deletion.test.ts` proves canonical deletion, live sender projection cleanup,
      restore without redelivery, claim/payload CAS, stale-status non-resurrection, and atomic steering
      acceptance. `test/suite/runtime-mailbox-terminal-deletion.test.ts` keeps a detached child live across
      supervisor restart, completes it once, delivers and deletes its terminal transport at a post-tool
      checkpoint, then restarts/rebinds again and observes exactly one parent notification. The single start
      marker proves no job rerun. Paths are relative to `packages/coding-agent/`.

- [x] Default-birth proof: `packages/coding-agent/test/runtime-mailbox-retention.test.ts`,
      `packages/coding-agent/test/runtime-mailbox-scope.test.ts`, and
      `packages/coding-agent/test/session-control-db.test.ts` passed.
      Covers missing/null creation, immutable birth and duplicate retries, invalid/stale rejection,
      legacy INSERT defaults independent of `updated_at`, preexisting unknown-birth deletion,
      and no repair on UPDATE. The retention file's live legacy SQL producer scenario keeps a
      SQLite connection and Pyrun job alive across parent restart, inserts an undated envelope
      afterward, and claims it alongside a new API envelope with fresh births; runner PIDs and
      job identity persist, one start marker proves no rerun, and the job completes. This uses
      Python sqlite3 with the legacy INSERT contract, not an archived old bridge binary.
      Merged integration and latest default-birth checks passed separately; neither extends proof to
      unrelated descendant changes.

- [x] Targeted tests prove detached agent-predicate terminal suppression, undelivered creation-age expiry,
      invalid timestamps, the exact 24-hour boundary, startup/ongoing cleanup, and in-memory/restart
      resurrection prevention. Backing tests:
      `packages/coding-agent/test/runtime-mailbox-scope.test.ts`,
      `packages/coding-agent/test/runtime-lifecycle-mirror-scope.test.ts`,
      `packages/coding-agent/test/runtime-mailbox-retention.test.ts`,
      `packages/coding-agent/test/multi-agent-mailbox-retention.test.ts`,
      `packages/coding-agent/test/multi-agent-store.test.ts`, and
      `packages/coding-agent/test/suite/regressions/agent-jsonl-restart.test.ts`.
- [x] Producer integration evidence, recorded separately from broader retention runs:
      `test/detached-job-control.test.ts` and `test/detached-pyrun-bridge.test.ts`;
      `test/detached-pyrun-runner.test.ts` (selected real-process cases);
      `test/suite/detached-status-retention.test.ts` (headless real-process cases).
      The headless cases request status and coordinator cancellation after parent restart while the
      job remains live, preserving status exchange, cancellation delivery, and no job rerun.
      Paths are relative to `packages/coding-agent/`.
- [x] Merged integration and default-birth verification passed their scoped root checks and tests.
      Deployment and activation evidence is recorded in the [system wiki](../wiki/systems/session-control-db.md).

- [x] Wire SIGHUP startup consumption and last-message recording into
  interactive mode.
- [x] Move runtime-mailbox selection and delivery marking to the recipient readiness boundary and
      remove volatile follow-up queuing for mailbox messages.

## Known gaps (current cycle)

No open mailbox contract gaps.

The timeout tests mapped above cover configuration, real Bun cross-process
contention, and file-descriptor cleanup. They do not establish the cause or
universal resolution of `SQLITE_BUSY`, server-load attribution, or a fix for
missing-editor/scrollback symptoms. SQLite lock waits remain synchronous: the
longer timeout can block UI/event processing longer while awaiting lock release.

## Out of scope

- JSONL transcript migration or JSONL control records.
- Full mailbox history beyond the newest pending incoming message and latest
  assistant reply.
