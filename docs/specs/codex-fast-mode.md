# Codex fast mode

Module boundary: first-party extension module.

Codex fast mode provides a main-thread-owned runtime `/fast` authority that selects priority or ultrafast processing for OpenAI Codex model calls. Spawned and attached child runtimes dynamically read the same authority for later Codex requests. Runtime details belong in [`docs/wiki/systems/codex-fast-mode.md`](../wiki/systems/codex-fast-mode.md).

## What it must do

### Command behavior

- [x] Register `/fast` as a first-party extension command rather than a core built-in command.
- [x] Let bare `/fast` (including whitespace-only arguments) report `Fast mode: off`, `Fast mode: on`, or `Fast mode: ultra` from the shared authority, without changing it, session history, footer status, or provider requests. Consume the command from the editor. `/fast on` selects `priority`, `/fast ultra` selects `ultrafast`, and `/fast off` disables it.
- [x] Reject enabling fast mode unless the current provider is `openai-codex`, `openai-codex-gc`, or `openai-codex-team`, or a custom (non-built-in) provider whose current model uses the `openai-responses` API, such as a CLIProxyAPI relay that forwards `service_tier` to Codex.
- [x] Allow only the current main/orchestrator runtime to mutate the shared authority; spawned and attached
  child `/fast` queries are read-only and explicit changes warn and leave it unchanged. Explicit runtime child identity is authoritative;
  historical `is_subagent` transcript provenance alone does not classify a runtime opened as main.
- [x] Show `fast` or `fast ultra` in footer status for the selected tier while enabled on a supported provider, hide it after switching away, and restore it after switching back without changing the selected tier.
- [x] In a switched-child view, evaluate shared fast-mode authority against the displayed child's provider, not the main model: show the selected tier for a supported Codex child even with an Opus main; hide it for unsupported or unknown selected models without using the main model as a substitute. Returning to main restores main-model status. Viewing a child must not change `/fast` control or request semantics.

### Request behavior

- [x] Read the shared authority for each provider request so main-thread `/fast on` and `/fast off` changes affect later Codex requests in spawned and attached child runtimes.
- [x] Add the selected `service_tier` (`"priority"` or `"ultrafast"`) to Codex provider request payloads while fast mode is enabled.
- [x] Leave provider request payloads unchanged while fast mode is disabled or the active provider is unsupported.
- [x] Warn and leave a non-object Codex provider payload unchanged for that request while preserving fast mode for the next valid request until explicit `/fast off`.

### Configuration and lifetime

- [x] Accept `defaultCodexFastMode` in merged global/project settings with exactly `"off"`, `"priority"`, and `"ultrafast"` values; omitted or `"off"` means disabled.
- [x] Use the merged `defaultCodexFastMode` only as a fallback when the session branch has no valid persisted `codex-fast-mode` entry; a persisted explicit off or tier always wins.
- [x] Do not persist the configured default merely by opening a session.
- [x] Persist each accepted main-thread `/fast` change as a non-LLM `codex-fast-mode` custom session entry, including explicit off.
- [x] Restore the latest valid fast-mode entry when the main runtime opens the same session; child session startup must not overwrite the shared authority.
- [x] Preserve the selected tier and session identity across process `/restart`, including before the first assistant response when pending session entries are flushed before handoff.

## How it works

- [`docs/wiki/systems/codex-fast-mode.md`](../wiki/systems/codex-fast-mode.md)

## Implementation inventory

- `packages/coding-agent/extensions/codex-fast/src/index.ts` — handles `/fast`, persists and restores session state, prevents child mutation, and reads shared authority for footer status and Codex request payload mutation.
- `packages/coding-agent/src/main.ts` — creates one authority per main runtime and passes it to spawned and attached child extension runtimes.
- `packages/coding-agent/src/core/footer-data-provider.ts` — resolves extension status callbacks against the current displayed-session override on read.
- `packages/coding-agent/src/core/settings-manager.ts` — defines the `defaultCodexFastMode` settings value in the merged global/project settings type.
- `packages/coding-agent/src/core/agent-session-runtime.ts` — flushes pending session entries before process restart handoff.

## Tests asserting this spec

- `packages/coding-agent/test/codex-fast-extension.test.ts` — command, configuration fallback, persisted-state precedence, provider, payload, footer, child-authority, and runtime-recreation behavior.
- `packages/coding-agent/test/suite/regressions/codex-fast-restart.test.ts` — real-process configured-default activation after `/restart`, persisted-state preservation before the first assistant response, and live-child recovery.
- `packages/coding-agent/test/suite/agent-session-runtime.test.ts` — runtime restart flush behavior.
- `packages/coding-agent/test/cli-runtime-inventory.test.ts` — first-party extension registration.

## Known gaps (current cycle)

None.

## Out of scope

- Global fast-mode state shared across unrelated sessions.
- Applying service tiers to non-Codex providers.
- One-shot fast mode, generic service-tier controls, or pricing configuration.
