# Ask questions tool

The `ask_questions` built-in tool lets the model ask choice or free-text questions during an interactive Pi session. Source lives in `packages/coding-agent/src/core/tools/ask-questions.ts`.

## What it must do

### Tool API

- [x] Expose a built-in `ask_questions` tool in the default active tool set.
- [x] Require an explicit `blocking` boolean on every call; omission is an error.
- [x] Accept 1-4 unique questions. Optional `options`, when supplied, contains 2-4 unique choices; omission opens free-text input. Reject `multiSelect: true` without options.
- [x] Support optional `header`, option `description`, option `preview`, `multiSelect`, and caller `metadata` fields.
- [x] Add an `Other` path automatically instead of requiring callers to include one.

### Supervisor answering

- [x] In a main session, when a Supervisor session is configured and the caller is not that session, post the questions as a `question` Supervisor request while the local panel opens. Posting never blocks or polls; the answer arrives in the session mailbox; see [Supervisor question answering](supervisor-service.md#question-answering).
- [x] The first answer wins: a Supervisor answer arriving while the panel is open closes it and becomes the tool result; a local user answer cancels the request and is stored with it as a `local` answer.
- [x] A later revision of the answer (from `pi questions`) arrives through the inbox as `User revised answers (request <id>):`; an answer the user gives after the request was cancelled without one arrives as `User answered after the question ended without an answer (request <id>):`. See [Supervisor question answering](supervisor-service.md#question-answering).
- [x] Mark the result source: `→ <answer> (Supervisor: <reason>)` for Supervisor answers. Persist new Supervisor answers with source `supervisor`; historical answers without a stored source remain `unknown` in the questions display.
- [x] On `escalate`, keep the local panel open; the user may answer either there or in the Supervisor UI.
- [x] One call has exactly one listed question ID in `pi server` `list_questions`. For a server (RPC) session it is the dialog `<sessionId>:<dialogId>`: review `supervisor` (hidden by clients) while the Supervisor reviews it, then `escalated` when the session's reply watcher receives the escalation and emits `extension_ui_update`; its Supervisor store record is never listed. For a TUI session it is the store record `a<id>` (review `escalated`), which the session marks `inbox: true` in the request payload at submit time. With no Supervisor the dialog has review `none`. An answered or withdrawn question leaves the list. See [server.md](../../packages/coding-agent/docs/server.md).
- [x] Nonblocking calls receive a Supervisor answer through the normal inbox, correlated by `requestId`, titled `Supervisor answered questions (request …)`.
- [x] Supervisor answers are not user evidence for goal reviews; an answer the user gave in the Supervisor session is.
- [x] A reply that arrives after a restart dropped the panel reaches the model as an ordinary inbox message.

### Scheduling and delivery

- [x] `blocking: true` awaits answers or cancellation and returns them in the tool result without a duplicate inbox message.
- [x] `blocking: false` returns a queued result immediately, allowing independent authorized work to continue. Deliver answers, partial answers on cancellation, or panel failure through the runtime inbox.
- [x] Correlate queued results and inbox messages by `requestId`, equal to the originating `toolCallId`.
- [x] Serialize panel requests for the same UI context, including mixed blocking/nonblocking requests, without replacing an unanswered panel.
- [x] Restore a pending question and its keyboard focus after an intervening extension selector/confirm, input, editor, or non-overlay custom dialog closes. Answering the restored nonblocking question must deliver its correlated inbox reply and allow later queued questions to progress.
- [x] Require a persisted session and control database for nonblocking calls; reject missing prerequisites before opening a panel.
- [x] Route submitted nonblocking results to the originating session/agent even if the active session changes.
- [x] Keep pending UI requests process-local like the existing panel; only submitted results enter the durable mailbox. Do not promise recovery of unanswered questions after restart.

### Child-agent relay

- [x] In a child agent runtime, `ask_questions` sends the questions to the direct parent through the `contact_parent` mailbox path instead of failing for lack of a TUI. The parent message names the child agent ID, the `requestId` (the child's `toolCallId`), whether the child is blocked, and each question with header, options, and multi-select/free-text form.
- [x] The parent answers with `answer_question { agentId, requestId, answers, cancelled? }`. It accepts only an active direct child of the caller and enqueues one reply correlated by child agent ID plus `requestId`, so children reusing a tool-call ID stay separate; `answers` is keyed by exact question text.
- [x] A blocking child call waits without model calls until that correlated reply arrives, then returns it as the original `ask_questions` result (`Parent answered questions:` or `Parent cancelled questions:`) with structured `answers`/`cancelled` details. The reply is accepted into the child transcript with the tool result and never redelivered as an inbox prompt.
- [x] A nonblocking child call returns a queued result immediately; the parent's reply arrives through the child's normal inbox as an `ask_questions_answer` JSON message correlated by `requestId`.
- [x] Aborting the child while it waits ends the wait; the core replaces the result with `Agent run aborted`.
- [x] Main-runtime `ask_questions` behavior is unchanged. `answer_question` is excluded from child runtimes (children cannot own children), standalone runtimes, and the multi-agent-disabled tool surface. Profiles with a `tools` allowlist always retain `ask_questions`.
- Pending child questions are process-local, like pending panels: a waiting child whose runtime restarts does not resume the wait.

### Interaction

- [x] Ask all questions in one tabbed panel: one tab per question plus a Submit tab when more than one question or a multi-select question is asked. A single single-select question has no tabs and returns on selection.
- [x] Move between question tabs with `app.questions.next` / `app.questions.previous` (default right/tab and left/shift+tab); up/down move within a question. Selecting an answer advances to the next tab.
- [x] Keep every answer while navigating; returning to an answered question shows the current answer and allows changing it before submitting.
- [x] Ask single-select questions through the interactive UI and return the selected option label.
- [x] Ask custom `Other` answers through inline text input and return the custom answer.
- [x] Support multi-select questions, toggled with Enter, and return comma-separated selected labels.
- [x] Submit only when every single-select choice question has an answer.
- [x] Require nonblank trimmed free-text answers for submission; preserve drafts and allow revision across tabs. Arrow keys edit text; Tab/Shift+Tab navigate questions.
- [x] Escape from free-text input cancels the request, retaining nonblank partial answers. Escape from Other input returns to choices.
- [x] Escape cancels and returns the answers given so far as a cancelled result.
- [x] Return an error outside interactive TUI mode instead of hanging.
- [x] Send a persistent desktop notification while waiting for answers and close it after the question flow answers or cancels.
- [x] When a question panel opens, include the display name of the session that owns its UI in the notification title; for unnamed sessions, use that session's cwd basename and short session ID. This also applies to queued panels and interactive SDK sessions without a main runtime.
  Persistent actionable notifications use a large non-zero timeout (`PERSISTENT_DESKTOP_NOTIFICATION_EXPIRE_TIME_MS`) because the live notification daemon treats `0` as too short; Pi still closes them explicitly by handle.

### Prompting and rendering

- [x] Require all user questions through `ask_questions`, never chat, including free-text questions. Specify `blocking: true` when progress depends on the answer and `false` when independent work can continue.
- [x] Render compact call/result summaries in the TUI.
- [x] Keep a pending question dialog and footer rendered through terminal focus loss, resize, and focus notifications from shared terminal clients, without waiting for focus-in. Retain normal render throttling/coalescing, consume focus sequences rather than typing them, and preserve component keyboard focus and modal restoration.
- [x] The transcript row lists each question and, once answered, `→ <answer>` (or `→ (cancelled)` for unanswered questions), and stays visible when `hideToolOutput` hides tool results.
- [x] Point plan-mode guidance at `ask_questions` instead of the legacy questionnaire example.

## How it works

- See [`docs/wiki/systems/ask-questions-tool.md`](../wiki/systems/ask-questions-tool.md) for implementation notes.

## Implementation inventory

- `packages/coding-agent/src/core/tools/ask-questions-supervisor.ts` — posts `question` Supervisor requests, takes correlated replies on the mailbox signal, and withdraws answered questions.

- `packages/coding-agent/src/core/tools/ask-questions.ts` — built-in tool schema, validation, and transcript rendering.
- `packages/coding-agent/extensions/agents-core/src/question-relay-tools.ts` — child-runtime `ask_questions` relay and parent `answer_question` tool, registered by `agents-mailbox`.
- `packages/coding-agent/src/core/tools/ask-questions-panel.ts` — tabbed question panel component.
- `packages/coding-agent/src/modes/interactive/interactive-mode.ts` — extension dialogs restore the prior editor-container contents and focus.
- `packages/coding-agent/src/modes/interactive/editor-dialog-restore.ts` — captures editor-container children and keyboard focus for restoration.
- `packages/coding-agent/src/core/keybindings.ts` — `app.questions.next` / `app.questions.previous` defaults.
- `packages/coding-agent/src/core/tools/index.ts` — built-in tool registration and default active tool list.
- `packages/coding-agent/src/index.ts` — public SDK exports.
- `packages/coding-agent/examples/extensions/plan-mode/index.ts` — plan-mode active-tool set and prompt guidance.
- `packages/coding-agent/docs/usage.md` — user-facing built-in tool list.
- `packages/coding-agent/docs/extensions.md` — extension example note for legacy questionnaire.
- `packages/coding-agent/examples/extensions/README.md` — extension example note for legacy questionnaire.

## Tests asserting this spec

- `packages/tui/test/dtach-focus.test.ts` — native detach with two attached PTY clients: pending question/options/footer after shrink and same-size resize, with focused-control and other-client-blur scenarios, plus answer delivery. `packages/tui/test/tui-focus.test.ts` additionally covers ordinary updates, forced renders, resize, fixed cells/render regions, and focus-report consumption without changing component focus.

- `packages/coding-agent/test/suite/child-ask-questions.test.ts` — child-to-parent relay through real parent/child sessions and control DB: blocking answer resumes the original tool call, nonblocking inbox delivery, children reusing one tool-call ID, abort, main-runtime delegation, and non-parent rejection.

- `packages/coding-agent/test/ask-questions-tool.test.ts` — default registration, validation, single-select, multi-select, custom answers, tab navigation and answer revision, cancellation, non-TUI failure, desktop notification lifecycle, and question/answer rendering with hidden tool output.
- `packages/coding-agent/test/plan-mode-extension.test.ts`
- `packages/coding-agent/test/ask-questions-async.test.ts` — required blocking, queued delivery, original recipient routing, serial panels, cancellation, and persistence prerequisite.
- `packages/coding-agent/test/ask-questions-panel-free-text.test.ts` — free-text input, drafts, required answers, cancellation, and mixed choice/multi-select panels.
- `packages/coding-agent/test/suite/ask-questions-blocking-pty.test.ts` — real TUI/model continuation, answer delivery, and intervening confirm restoration with correlated durable inbox replies and later queue progress.
- `packages/coding-agent/test/suite/fixtures/ask-questions-confirm-extension.ts` — extension tool opening the intervening `ctx.ui.confirm` in the PTY regression.

Acceptance at `51735c8ec`: independent verification inspected 43 passing feature tests (31 async/tool/plan-mode, 9 free-text, 3 real-PTY) and a passing `npm run check`. Confirm interruption has real-process RED/GREEN proof; input/editor/non-overlay custom restoration is source-inspected, not separately proven by the new PTY test. Prompt and persistent-rule inspection proves tool-only instructions, not guaranteed model compliance.

## Known gaps (current cycle)

- [ ] Dedicated preview-pane rendering for option `preview` content is not implemented.

## Out of scope

- HTML/Markdown preview rendering parity with Claude Code's AskUserQuestion permission component.
- Non-TUI remote/channel answer relay other than the child-to-parent relay and Supervisor answering.
- Durable pending-question storage or recovery of unanswered panels after restart.
