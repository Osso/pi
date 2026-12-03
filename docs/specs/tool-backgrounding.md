# Tool Backgrounding

Module boundary: core subsystem plus first-party tool integrations.

Tool backgrounding lets sessions detach supported in-flight tool calls from the current turn and track their completion as background jobs.

## What it must do

- [x] `Ctrl+B` detaches a supported running tool through the shared tool detach registry.
- [x] Supported running tools auto-detach through the same shared registry after 600 seconds.
- [x] While a turn is running, a pending runtime-mailbox `steer` (any checkpoint except `when_waiting`) detaches every
      supported running tool, so the steer reaches the next tool-result checkpoint instead of waiting for the tool
      (`packages/coding-agent/test/runtime-mailbox.test.ts`: `backgrounds a running detachable tool when a steer is pending`).
- [x] Auto-detach moves the tool out of the foreground only; explicit tool timeout settings continue to kill/fail the underlying work.
- [x] Detached bash commands create a background job, write later output to an absolute log file reference, and support cancellation through `close_agent`.
- [x] If a Bash payload exits during detach registration and activation succeeds, the detached job must complete
      with the payload's exit status and complete output, subject to existing output limits. If foreground
      completion was already observed before detach preparation, do not register a background job.
- [x] Detached Pyrun evaluations create a background job, complete independently, expose final output through an absolute log file reference, persist the submitted source as a permission-locked `script.py` file reference for the full running and terminal lifecycle, and record elapsed time in the agent result's `durationMs` field.
- [x] The live-agent TUI view renders the detached Pyrun script and output log without fabricating a child transcript.
- [x] Detached Pyrun completion and failure notifications include the recorded duration as `Duration: Nms`.
- [x] Before a subagent completes, fails, or acknowledges cancellation, it selects only active direct children whose
      `parentId` is the subagent, `agentType` is `"background"`, `worker.adapter` is `"runtime"`, and `detached` is
      `true`, then cancels each directly owned detached Bash/Pyrun job and waits for terminal settlement. Cleanup
      cancellation persists across supervisor restart and is silent: terminal lifecycle/outbox evidence remains, but
      terminal-notification projections, runtime-mailbox terminal transport, and `detached_tool_call_completion`
      transcript entries are omitted. Main-session detached jobs and direct `close_agent` calls on detached jobs
      retain normal notifications.
- [x] Linux detached Pyrun cancellation terminates the durable wrapper, nested Pyrun runner, and descendants in
      their inherited process group so child processes cannot survive as orphans.
- [x] A foreground runner-owned Bash call must include the final bytes written before process completion, subject to existing output limits. A valid completion marker written as the runner exits must still be honored: drain remaining output before reporting the recorded status. Report a missing result only if the runner has exited without a valid marker, a runner error, or a cancellation (`bash-tool-detach.test.ts`).
- [x] Unfinished foreground Bash recovery with a matching persisted live detached runner waits for that runner and reuses its output instead of launching a duplicate (`packages/coding-agent/test/bash-tool-detach.test.ts`, `packages/coding-agent/test/suite/headless-pi.test.ts`).
- [x] Unfinished foreground Bash recovery permits one replacement execution only when the matching persisted job is terminal `failed` with `lost_runtime`; completed, aborted, ordinary failed, and cancelling jobs replay their persisted terminal result without rerun.
- [x] Unfinished foreground Pyrun recovery replays complete terminal result/error records; a dead runner without one returns explicit `lost_runtime`, preserves `launch.json`, `script.py`, and `output.log`, and never reruns submitted code. Incomplete trailing JSONL is ignored; malformed complete JSONL fails explicitly.
- [x] Before detachment, a durable Pyrun wrapper `.runner-error` sidecar promptly terminalizes the foreground tool call as failed only after already-present artifact bytes are drained so canonical success/error records take precedence; nonempty sidecar text is surfaced, empty sidecars produce an explicit diagnostic, only the exact still-live runner process identity is terminated, and child-agent tool activity reaches normal terminal settlement.
- [x] Detachable tools may prepare durable application-owned execution metadata before the assistant tool call is persisted. Pyrun stores its `agentId` there, reuses it during interrupted replay, opens only `detached-jobs/<session>/<agentId>/launch.json`, validates the manifest identity and tool-call correlation, and never scans historical job manifests. The provider tool-call ID remains separate for immediate call/result correlation.
- [x] Normal full-access detached Pyrun preserves the parent process environment without serializing inherited variables into `launch.json`; `inheritEnv: false` remains isolated to explicit `runnerOptions.env`.
- [x] Detached Bash and Pyrun allocation exclusively reserves each artifact directory; retained collisions advance allocation to a new ID without deleting or reusing retained evidence.
- [x] `wait_agent({})` consumes every pending terminal notification already waiting before querying detached
      tool jobs active at invocation for a terminal agent row. Persisted coordination is detected by the waiter's
      three-second polling loop and returns with all currently pending deliverable runtime-mailbox and shared-channel
      inputs consumed, preserving sender/body formatting; mailbox rows become `delivered` and the shared-channel
      cursor advances so each distinct message is visible exactly once. Failed jobs expose their failure message and
      direct `fileRefs`.
- [x] Tool-specific detach support must be opt-in; tools without a registered detach handle are not detached.
- [x] Detaching activates the background job synchronously and releases the tool call's abort listener, so aborting the call afterwards (including restart teardown) does not cancel the job.
- [x] A Bash or Pyrun runner launched from a systemd user service (such as `pi-server.service`, `KillMode=control-group`) starts in its own `systemd-run --user --scope`, so stopping or restarting the service does not kill running jobs. Outside a user service, runners start directly (`detached-runner-service-scope.test.ts`).
- [x] An RPC worker ended by a signal (a `pi server` stop or restart sends SIGTERM to every worker) detaches its running Bash and Pyrun calls before shutdown, as a restart does, so they keep running and report to the reopened session instead of being cancelled (`server-sigterm-keeps-pyrun.test.ts`).
- [x] Aborting a running foreground Bash command stops the shell and its process group, not just the supervising runner. Foreground teardown does not cancel a Bash job that has already detached (`bash-tool-detach.test.ts`, `suite/headless-pi.test.ts`).
- [x] Only jobs explicitly detached from their waiting tool call emit a terminal supervisor mailbox
      notification, recorded through a fenced `detached` lifecycle mark. Silent subagent terminal cleanup
      is the sole exception: its persisted cancellation policy suppresses notification projection without
      suppressing terminal state or the outbox row. Attended runner-owned jobs deliver results in-band through
      the waiting tool call without a mailbox wakeup; terminal outbox rows and lifecycle events remain unconditional.
- [x] Terminal detached-job artifact directories are pruned at Pi startup and after terminal outbox delivery.
- [x] A job directory with neither a foreground completion marker nor an agent row (a foreground call that was aborted or whose runner was killed) is pruned 24 hours after its last write; a recent one is kept, because it may be a foreground call in progress (`detached-job-foreground-cleanup.test.ts`).
- [x] Cleanup removes artifacts at least 24 hours old, then removes the oldest terminal artifacts until
      retained terminal artifacts are at most 2 GiB. Each removed directory's terminal agent row is deleted with it;
      an expired row whose output directory is already gone is deleted alone.
- [x] Job directories of Bash and Pyrun calls that completed in the foreground (marked `foreground-completed`, with
      no agent row) take the same age and size retention, dated by the marker. Cleanup scans the agent directory and
      each directory under `<agentDir>/sessions`.
- [x] Linux `/proc`-backed cleanup preserves nonterminal jobs and terminal directories referenced by a live
      executable, current working directory, or open file descriptor before atomic quarantine; quarantine removes
      the canonical job path before the final reference scan and restores referenced directories.

## How it works

- See [Bash detach handoff](../wiki/systems/tool-backgrounding.md#detaching-work) for how the parent and runner coordinate completion.
- See [multi-agent](multi-agent.md) for background job storage and lifecycle tracking.
- The shared detach registry owns the auto-detach timer so the behavior is available to API and interactive execution paths whenever the session exposes a registry.
- `wait_agent({})` snapshots active background jobs and consumes every pending terminal notification already
  waiting, then queries current agent rows until the first snapshot member is terminal. Persisted coordination input
  is detected by the waiter's three-second polling loop and returns with all currently pending deliverable
  runtime-mailbox and shared-channel inputs consumed, preserving sender/body formatting, marking mailbox rows
  `delivered`, and advancing the shared-channel cursor. Each distinct coordination message is visible exactly once.
  A transient steering `wake_up` is separate from persisted coordination and does not use SIGUSR2 or mailbox
  transport. Pyrun uses the same wait operation.

## Implementation inventory

- `packages/coding-agent/src/core/detached-job-cleanup.ts` — Linux `/proc`-backed terminal artifact cleanup.
- `packages/coding-agent/src/core/detached-job-retention.ts` — age and size retention selection.
- `packages/coding-agent/src/core/agent-session-runtime.ts` — runs cleanup during initial runtime startup.
- `packages/coding-agent/src/core/lifecycle-coordinator.ts` — reruns cleanup after dead detached runtimes become terminal.
- `packages/coding-agent/src/core/terminal-outbox-delivery.ts` — runs cleanup after terminal completion delivery.
- `packages/agent-core/src/agent-loop.ts` and `packages/agent-core/src/types.ts` — prepare and carry durable tool execution metadata through assistant tool calls and execution.
- `packages/coding-agent/src/core/extensions/types.ts` and `packages/coding-agent/src/core/tools/tool-definition-wrapper.ts` — expose pre-persistence execution preparation and pass the prepared agent identity into tools.
- `packages/coding-agent/src/core/tool-detach-registry.ts` — shared in-flight tool detach registry.
- `packages/coding-agent/src/core/agent-session.ts` — owns the session detach registry and exposes it to base tools and extensions.
- `packages/coding-agent/src/core/tools/bash.ts` — registers bash commands as detachable and tracks detached subprocesses.
- `packages/coding-agent/extensions/pyrun/src/index.ts` and `detached-evaluation.ts` — register Pyrun evaluations as detachable, persist submitted source, and track detached evaluations. Pyrun command guidance treats both `run.*` and default `cli.*.run()` as forwarding, exit-code-only execution; `.capture().run()` explicitly returns a `CommandResult`.
- `packages/coding-agent/extensions/pyrun/src/runner.ts` and `detached-runner.ts` — terminate the nested Pyrun process tree while retaining the durable wrapper's process group.
- `packages/coding-agent/src/modes/interactive/interactive-mode.ts` — binds the background action to the active session registry and renders live script/output artifacts.

## Tests asserting this spec

- `packages/coding-agent/test/bash-tool-detach.test.ts`
  - Pending regression coverage: write final bytes immediately before process exit and verify that the foreground result includes them.
  - Pending regression proof: verify complete detached output and the payload's exit status when the payload exits
    during registration and activation succeeds; verify that foreground completion observed before preparation
    leaves no background job.
- `packages/agent-core/test/agent-loop.test.ts` — prepared agent identity persistence and execution propagation.
- `packages/coding-agent/test/tool-definition-wrapper.test.ts` — extension preparation and execution-context propagation.
- `packages/coding-agent/test/suite/headless-pi.test.ts` — foreground Bash/Pyrun calls survive `/restart` as background jobs; interrupted Pyrun replay uses the original agent identity, ignores an unrelated historical manifest, and settles a child after a foreground wrapper fails following progress.
- `packages/coding-agent/test/pyrun-extension.test.ts` — detached Pyrun script/output persistence, foreground wrapper-sidecar settlement (nonempty/empty diagnostics, restored sidecars, and canonical result/error precedence), completion/failure regressions, elapsed `durationMs`, and duration-bearing lifecycle notifications.
- `packages/coding-agent/test/interactive-mode-status.test.ts` — live detached Pyrun script/output rendering without a transcript.
- `packages/coding-agent/test/runtime-mailbox.test.ts` — explicit runtime mailbox delivery plus
  completion-notification wakeups and simultaneous/late waiter queries.
- `packages/coding-agent/test/multi-agent-extension.test.ts` — silent failure-path cleanup for detached Bash/Pyrun jobs.
- `packages/coding-agent/test/suite/agent-cancellation-reconciliation.test.ts` — real-process completion, cancellation, and restart cleanup.
- `packages/coding-agent/test/detached-pyrun-runner.test.ts` — Linux nested-runner and descendant termination.
- `packages/coding-agent/test/detached-job-cleanup.test.ts`
- `packages/coding-agent/test/detached-job-retention.test.ts`

## Known gaps (current cycle)

- [ ] Add an interactive smoke test that verifies the `Ctrl+B` key path in a real TUI session.

## Out of scope

- Detaching arbitrary extension tools without explicit detach support.
