# Goal System

The goal system is implemented as a first-party coding-agent extension in
`packages/coding-agent/extensions/goal/`. It provides `/goal` plus a
`manage_goal` tool, persists one active objective per session in control SQLite
metadata, and keeps that objective in the system prompt until it is completed or
another continuation stop condition is reached.

The contract lives in the [goal system spec](../../specs/goal-system.md).

## State

Goal state is stored as JSON in the current session's `session_metadata.goal_json`
row in the control SQLite database. The same `session_metadata` row stores
`is_subagent` and `subagent_name` for session classification. Production-created
`spawn_agent` children and `/bg` jobs start without goal metadata; production
`attach_session_agent` runtimes reuse the target session and may retain existing
`goal_json`, but all three runtime paths exclude this extension.

The persisted record contains:

- `objective`: the active goal text.
- `branch`: the git branch when the goal was created, or `(no branch)` if branch
  lookup fails.
- `createdAt`: ISO timestamp for creation.
- `completedAt` and `completionReason`: set when `manage_goal` marks the goal
  complete.
- `continuationTurns`: number of automatic continuation turns already sent.
- `pausedAt`: timestamp set by an explicit pause action.
- `pauseReason`: concrete reason supplied to `manage_goal pause`, or `Paused by user.` for `/goal pause`.
- `reviewEvidence`: ordered unconsumed events from non-extension user input and successful `end_turn` calls, represented as `{ kind: "user", text }` or `{ kind: "end_turn", reason }`.

Missing state means no active goal. Corrupt JSON is also treated as no active
goal; the command and prompt hook do not throw.

## Slash Command

`/goal` is registered by the extension as a normal Pi slash command.

`/goal set <objective>` creates or replaces a goal, persists it, and notifies the UI.
Bare `/goal <text>` input is rejected so words such as `continue` cannot replace durable goal state.
Pi sends the unambiguous reminder for goal-start actions:

```text
Continue working toward the active goal. Ask questions and report blockers with ask_questions, not in plain text.
```

`extensions/goal/src/goal-work.ts` is the only code that sends this reminder as a raw user message; its text is `GENERIC_GOAL_CONTINUATION` in `src/supervisor/goal-continuation.ts`, shared with Supervisor reviews and the veto fallback. Supervisor `continue` decisions are separate: an idle review or a completion-wait re-review delivers its own wrapped `supervisor` instruction (which can be this exact text after a veto fallback) as one follow-up, and a completion review returns it in the `manage_goal` result. `GoalWorkStarter.start` sends it as a follow-up only when no run is active and no reminder is outstanding. A run is active while the session is not idle, except inside the goal `agent_end` handler: that run is over, but listeners run before the session becomes idle, so a Supervisor decision applied there can still start the next run. The `agent_start` event clears the outstanding reminder, and `session_shutdown` clears all state. During a run it sends nothing, because the run's own `agent_end` review continues the current goal. Pending queued input also suppresses it, because that input starts a run whose review continues the goal. So at most one reminder is outstanding, however many goal or mission actions happen in a run or before the next run starts. `/goal set`, `/goal resume`, `manage_goal set` and `resume`, the empty-response retry, mission copies, and a Supervisor `complete` decision on a mission goal all call `start`. The interactive pending-follow-up preview renders this exact raw goal reminder as `Follow-up from goal: ` followed by the first 50 characters of that reminder These reminders never restate the objective or `/goal set` syntax.

`/goal` with no arguments displays the current objective or a no-goal notice.

`/goal clear` clears the current session's `goal_json` metadata and reports whether anything was cleared.

A second `/goal set <objective>` replaces the active incomplete goal.

Objective text and production-created child prompts are limited to 10,000 characters. Longer objectives are rejected before state is written; longer child prompts are rejected before dispatch and child-session creation.

The command rejects flags with a visible error and does not write state. Removed budget flags keep specific error messages.

The `manage_goal` tool exposes an `action` parameter with optional `objective`,
pause-only `reason`, and `completionReport` parameters. It can set, pause, resume,
complete, clear, or view the current active goal. Pause requires a non-empty reason
and persists it with the pause timestamp. `/goal pause` uses the explicit reason
`Paused by user.`. Complete requires a nonblank free-form Markdown
`completionReport`; missing or blank reports fail locally before any Supervisor
request is created. The report is passed verbatim to `goal_completion_review`,
retained across wait/re-review, and stored as `completionReason` only after a
`complete` decision. The set action rejects reserved goal-control words such as
`continue`, preventing model-generated continuation instructions from becoming
objectives. Paused goals remain active and show their reason in `/goal`, startup
notifications, and footer status; legacy paused state without a reason shows
`No pause reason recorded`. They can be completed directly without resuming, but
do not inject prompt context or continue automatically until the resume action
removes both pause fields. Completion evidence is never inferred automatically.

All `manage_goal` actions (`status`, `set`, `pause`, `resume`, `clear`, `complete`)
return useful success, no-op, or error results without duplicate human-facing
`ctx.ui.notify` acknowledgements or errors. `status` is read-only and does not
start continuation. `/goal` commands retain visible acknowledgements and errors.
Footer updates and autonomous Supervisor waiting, failure, and decision status
feedback remain unchanged; this separation does not alter continuation scheduling.

`manage_goal set` is reviewed by the Supervisor session before state changes. The
request includes the current objective when one exists and the proposed objective.
The Supervisor reconciles current and proposed objectives against explicit user
instructions and persistent project contracts. Shared context and KB memory can
supply evidence, but repeated assistant-authored objectives or plans do not
establish authorization. A `set` decision preserves grounded unfinished parent
requirements, exclusions, and completion criteria while removing unsupported
constraints; only an explicit user instruction may reset or narrow that parent. Before persistence, the extension collapses exact repeated copies of
the current objective so successive additive updates remain idempotent. Without
a grounded parent objective, review derives the objective from the user request
and supported parts of the proposal rather than copying unsupported constraints. A review error or stale
review leaves the existing goal state unchanged.

`manage_goal` is supervisor-only. The SDK denylist removes that capability from
spawned, attached/resumed, and `/bg` child sessions, and from the resident
Architect service, after extension registration. This blocks external extensions
that try to register the same tool name; `pi.tools.call` also fails because the
tool is inactive. The supervisor keeps the capability.

## Prompt Injection

The extension listens for `before_agent_start`. When an active goal exists, it
appends a `<goal>` block to the assembled system prompt. The block includes the
objective, branch, creation timestamp, and continuation turns.

The injected instructions tell the model to keep working until the goal is
achieved and to report blockers instead of stopping silently.

## Footer Status

The extension shows the active objective on its own footer status line as
`goal: <objective>`. A paused goal instead shows `goal paused: <reason>`, keeping the stop reason visible. Other extension statuses remain grouped on their shared footer line. Setting, restoring, pausing, resuming, clearing, or completing a goal updates that status.

## Mission

`/mission improve` takes no arguments and sets a predefined continuous-improvement mission: fix bugs, make behavior-preserving readability refactors, and ask for approval through `ask_questions` before features or intentional behavior changes. It is a shortcut for `/mission set`, not additional policy enforcement.

`/mission set <objective>` stores a continuous, user-owned objective as a `mission` custom session entry; the newest entry wins. `extensions/goal/src/mission.ts` owns it. Only the `/mission` command writes it; `manage_goal` cannot. While the mission is set and not paused, `continueMission` saves the mission text as a goal flagged `mission: true` whenever the working goal is absent, completed, cleared, or paused with a reason other than the user's `/goal pause`. A copy starts work through `GoalWorkStarter.start`, so it follows the single-reminder rule above. `index.ts` calls it after `manage_goal` actions other than `status`, after a Supervisor or completion-wait completion, and after `/goal clear`; `/mission set` and `/mission resume` call it too. A copy made by `manage_goal` inside a run sends nothing, because that run's `agent_end` review picks up the copied goal. `session_start` copies without starting work, because resume continuation already starts the turn. A user `/goal set` goal runs first, and the mission resumes when it stops. `manage_goal complete` rejects mission goals, and a Supervisor `complete` decision on one becomes the generic continue reminder. `/mission pause` pauses the mission goal; `/mission resume` replaces it with a fresh copy; `/mission clear` removes both. The mission shows on its own footer line as `mission: <objective>` or `mission paused: <objective>`, separate from the working goal and grouped extension statuses. When no mission is set, it adds no footer line.

On startup, mission hydration uses the existing bounded reverse active-branch history traversal to find the latest literal `mission` entry, including entries before compaction and paused or cleared state. It preserves the working goal under the existing mission-copy rules and uses no fallback storage or inferred mission state; mission authority is unchanged. Persisted compaction/reopen tests cover restoration; see the [mission contract](../../specs/goal-system.md#mission-mission).

## Implementation inventory

- `packages/coding-agent/src/utils/footer-status.ts` — shared footer-status formatter that sanitizes values, groups ordinary statuses, and emits `mission` and `goal` on separate lines.
- `packages/coding-agent/extensions/default-footer/src/index.ts` — default-footer renderer that truncates each formatted extension-status line to the terminal width.
- `packages/coding-agent/src/modes/interactive/components/footer.ts` — core `FooterComponent` fallback that uses the shared formatter when no extension default footer replaces it.

## Session Start

The extension listens for `session_start`. If the current session's `goal_json`
contains a goal, Pi notifies the user with the restored objective and shows it in
the footer. Resume restores only the resumed session's own goal state; it does not
inherit from `previousSessionFile`.

Capability filtering is separate from first-party extension filtering: child
factories still omit `<first-party:goal>`, while the SDK denylist filters every
registered tool named `manage_goal` regardless of source.

Fork is the only start reason that inherits from `previousSessionFile`. When a
normal fork starts with a new session id and no current goal, the extension reads
the parent's `goal_json` and copies the parent's active goal into the fork's
metadata row. Production-created `spawn_agent` children and `/bg` jobs are marked
with `is_subagent`, exclude the goal extension, and do not seed or inherit goal
state. Production `attach_session_agent` runtimes also exclude the extension and
never seed or copy goal metadata; any existing target `goal_json` remains inert.

## Automatic Continuation

The [display contract](../../specs/goal-system.md#starting-and-continuing-work) requires the Supervisor answer to replace `Waiting for Supervisor…` in the same displayed block, without a second `[Supervisor]` block. This changes presentation only; continuation payload, persisted model-facing content, provenance, and delivery remain unchanged.

The extension listens for `agent_end`. If a goal is active, incomplete, and there are no pending messages, a non-empty response requests `goal_idle_review` from the Supervisor session. Before awaiting the decision, Pi appends `Waiting for Supervisor…`; each goal-review request has a fifteen-minute deadline and one attempt. Each goal review receives the goal's unconsumed `reviewEvidence` as ordered `conversationEvents`; the legacy `terminalTurn` payload is not sent. Non-extension interactive or RPC user text and successful `end_turn` reasons are appended while the goal is running or explicitly paused. Failed `end_turn` calls, generated goal/Supervisor messages, other tool results, and status messages are excluded. Evidence remains stored through review errors, stale decisions, and cancellation, then is consumed only after an applied `complete`, `continue`, `wait`, or `pause` decision. `reviewEvidence` is cleared when a goal is replaced, completed, or cleared. Thrown review failures and timeout responses become durable reason-bearing status instead of ending silently. `continue` increments `continuationTurns` and submits the generic active-goal reminder when the agent can determine its own next step; it submits returned specific corrective instructions only for an evidence-backed omission, lost or narrowed scope, contradiction, repeated or circular work, or missing completion proof. `complete` closes the goal only when the full unfinished parent objective is proven; bounded objectives and progress reports are claims, not replacements for that parent. `wait` appends a durable Supervisor status entry with one fifty-five-minute countdown, starts a cancellable background `wait_agent` when agents are active, and re-reviews after the first agent wake or deadline; without active agents, the deadline alone triggers review, including when progress depends on an external condition that can be rechecked. `pause` is reserved for required user action or input that cannot advance automatically; it leaves the goal active without another turn and appends the reason. An aborted turn leaves the goal active and queues no continuation. An error turn schedules durable skipped-status output after the session becomes idle; a retry start or pending input cancels it, while retry exhaustion or cancellation emits it once. Pending input takes silent precedence over abort, error-stop, and empty-response handling: queued input runs next without a local `supervisor-status` deferral entry or Supervisor request. `Agent.steer` enqueues replacement input before aborting an active model request; that steering replacement is not a goal-review boundary. The former `Goal continuation deferred: pending input will run next.` message was local status from `goal-idle-selection.ts`, not a Supervisor decision. Without pending input, an aborted turn still reports `Goal continuation skipped: the model turn was aborted.` This does not change the independent explicit Escape contract.

A non-error empty assistant response no longer stops an active goal or emits the empty-response warning. It schedules a continuation check after 1 second and polls at 1-second intervals until the same goal remains active, the session is idle, and no messages are pending. Goal changes, pending input, and session shutdown cancel the polling.

### Supervisor wait countdown

The fifty-five-minute maximum automatic review wait is separate from `wait_agent`'s unchanged twenty-five-minute foreground slice.

Every automatic Supervisor wait calculates one absolute fifty-five-minute `reviewAt` deadline and persists that same value in its durable `supervisor-status` entry, including active-agent `wait_agent` waits. Construction samples the current clock; subsequent countdown changes commit only when the entry's scoped redraw succeeds. Refused ticks restore the previous label, so an unrelated root render cannot discover a changed offscreen countdown and replay history. Countdown text retains its wrapped row count at a fixed width; resize or reconstruction recalculates it. A refused expiry redraw retries once per second while its binding exists, stopping on success, unbinding, or cancellation. The refresher never appends entries, invokes Supervisor review, or changes the fifty-five-minute schedule. See the [display requirements and proof limits](../../specs/goal-system.md#starting-and-continuing-work).

Active-agent completion may wake review before the deadline. If the deadline arrives first, it cancels `wait_agent` and starts review; the first path wins, cancels the losing path, and schedules no duplicate review. A `wait_agent` failure retains the original deadline for timed review. Input, new turns, goal changes, review start, session replacement, and shutdown clear redraw timers beside the existing review schedules. Resume restores redraw-only refresh from the newest future deadline but does not recreate review work.

Review does not start when:

- the goal has `completedAt` or is paused;
- pending messages exist;
- the last assistant response was empty.

Pending input is checked before abort, error-stop, and empty-response handling. Interactive replacement input remains pending through `AgentSession.hasPendingMessages()` while its external-input reservation exists, even after the steering queue entry is consumed. A decision returned while pending state exists is retained and applied if that state drains without starting a turn. Input, a new turn, goal replacement/pause/completion/clear, or shutdown cancels deferred decisions, background waits, and review timers. Every asynchronous review rechecks goal identity before applying its decision. Scheduling or review failures append durable `supervisor-status` errors, keep the goal active, and use the same countdown when timed re-review remains scheduled. Aborted turns do not change persisted goal state or set `pausedAt`; only explicit pause actions set `pausedAt`.

## Completion Tool Action

Calling `manage_goal` with action `complete` requires a nonblank free-form
Markdown completionReport and requests `goal_completion_review` before changing
state, whether the active goal is running or paused. The review receives the same
ordered unconsumed `conversationEvents` as idle review, while the resident
Supervisor's own instructions are not re-sent because they already exist in its
persistent transcript. Missing or blank reports fail locally without creating a
Supervisor request. Pi appends `Waiting for Supervisor…` while the review is in
flight and passes the report verbatim; wait/re-review preserves the same report and
conversation evidence. `complete` writes `completedAt` and that report as
`completionReason`; `continue` keeps the goal active and returns the generic
active-goal reminder, or a specific corrective instruction when an evidence-backed
exception requires one, in the `manage_goal` result wrapped in
`<supervisor-instruction>` tags. The review runs inside the agent's tool call, so the
run reads the instruction at once and nothing is queued; repeated completion attempts
in one run add no follow-ups, and the run's `agent_end` review still follows; `wait` appends durable status and schedules agent wake or fifty-five-minute
re-review, including when progress depends on an external condition that can be
rechecked; `pause` is reserved for required user action or input that cannot advance
automatically, leaves the goal active without another continuation, and appends
`Goal waiting: <reason>`; rejected reports append durable status containing the
Supervisor reason; `error`, timeout, and thrown review failures leave the goal active
and report `Goal review failed: <reason>`. If no active goal exists, the tool returns
"No active goal to complete.". The system does not infer missing completion evidence.

Completed and paused goals do not trigger automatic continuation.

## Tests

`packages/coding-agent/test/goal-extension.test.ts` covers the implemented
behavior: first-party registration, explicit `/goal set`, bare-objective and reserved-control-word rejection, `manage_goal`, Supervisor-reviewed additive `manage_goal set`, view/clear, `/goal` replacement, removed replacement flag rejection, objective length rejection,
prompt injection, continuation state without budget lines, footer status,
session-start restore notifications, fork-only goal inheritance, corrupt state
handling, start-on-set follow-up scheduling, automatic continuation, ordered idle and completion conversation evidence, paused accumulation, generated/failed-event filtering, error/cancellation preservation, lifecycle clearing, deferred error-status cancellation, retry exhaustion and cancellation, empty-response polling and cancellation, per-session isolation, budget flag rejection, and legacy
budget field ignorance. `packages/coding-agent/test/default-footer-extension.test.ts` covers separate mission and goal lines, grouped other statuses, narrow-width truncation, and selected-child footer rendering. `packages/coding-agent/test/footer-width.test.ts` covers the core `FooterComponent` fallback's separate mission and goal lines and grouped other statuses. `packages/coding-agent/test/suite/goal-extension-runtime.test.ts` verifies that `manage_goal set` during an active turn continues the current round and queues no follow-up. `packages/coding-agent/test/supervisor-service.test.ts` verifies additive `goal_set_review` parsing and prompt instructions. Production child exclusion,
external-tool denial for spawned and attached sessions, inactive Pyrun calls,
supervisor retention, and no-continuation behavior are covered by
`packages/coding-agent/test/multi-agent-extension.test.ts`; the Architect policy
is covered by `packages/coding-agent/test/architect-service.test.ts`.
