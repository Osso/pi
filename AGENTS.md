# Development Rules

## Conversational Style

- Keep answers short and concise
- No emojis in commits, issues, PR comments, or code
- No fluff or cheerful filler text (e.g., "Thanks @user" not "Thanks so much @user!")
- Technical prose only, be direct
- When the user asks a question, answer it first before making edits or running implementation commands.
- When responding to user feedback or an analysis, explicitly say whether you agree or disagree before saying what you changed.

## Code Quality

- Documentation-update sub-agents default to fresh context. Select inherit only when conversation history is necessary for the task.
- Read files in full before wide-ranging changes, before editing files you have not fully inspected, and when asked to investigate or audit. Do not rely on search snippets for broad changes.
- No `any` unless absolutely necessary.
- Inline single-line helpers that have only one call site.
- Check node_modules for external API types; don't guess.
- **No inline imports** (`await import()`, `import("pkg").Type`, dynamic type imports). Top-level imports only.
- Never remove or downgrade code to fix type errors from outdated deps; upgrade the dep instead.
- Use only erasable TypeScript syntax (Node strip-only mode) in code checked by the root config (`packages/*/src`, `packages/*/test`, `packages/coding-agent/examples`): no parameter properties, `enum`, `namespace`/`module`, `import =`, `export =`, or other constructs needing JS emit. Use explicit fields with constructor assignments.
- Always ask before removing functionality or code that appears intentional.
- Do not preserve backward compatibility unless the user asks for it.
- Never hardcode key checks (e.g. `matchesKey(keyData, "ctrl+x")`). Add defaults to `DEFAULT_EDITOR_KEYBINDINGS` or `DEFAULT_APP_KEYBINDINGS` so they stay configurable.
- Never modify `packages/ai/src/models.generated.ts` directly; update `packages/ai/scripts/generate-models.ts` instead, then regenerate. Including the resulting `models.generated.ts` diff is always OK, even if regeneration includes unrelated upstream model metadata changes.
- For private extensions that need exhaustive expected error handling around Node/platform APIs, using Effect internally is acceptable, especially `@effect/platform` wrappers that convert native failures into typed `PlatformError`s. Keep public `pi` extension boundaries plain TypeScript types, not Effect-specific APIs, unless explicitly requested.
- Prefer building new behavior as an extension. If core support is needed, add or use hooks in the core instead of embedding one-off feature logic there.
- Readability gate for canonical first-party maintained extensions: when a change affects any listed directory under `packages/coding-agent/extensions/`, run the `ts-readability` audit on every TypeScript/JavaScript/QML source file in each affected listed extension, not only changed files. New or worsened violations block completion, including the 750-line file threshold. Unchanged baseline violations outside the scoped diff do not block completion when remediating them would materially increase upstream merge conflicts; record them separately. Exclude examples, tests, generated/dist, vendored, and private/external extensions. The post-removal canonical directory list is:
  - `packages/coding-agent/extensions/agent-viewer`
  - `packages/coding-agent/extensions/agents-core`
  - `packages/coding-agent/extensions/agents-mailbox`
  - `packages/coding-agent/extensions/approval-controls`
  - `packages/coding-agent/extensions/bwrap`
  - `packages/coding-agent/extensions/claude-bash-hook`
  - `packages/coding-agent/extensions/claude-memory-enrich`
  - `packages/coding-agent/extensions/claude-memory-session-end`
  - `packages/coding-agent/extensions/codex-usage`
  - `packages/coding-agent/extensions/codex-web-search`
  - `packages/coding-agent/extensions/debug`
  - `packages/coding-agent/extensions/default-footer`
  - `packages/coding-agent/extensions/docs-tree-context`
  - `packages/coding-agent/extensions/effort`
  - `packages/coding-agent/extensions/goal`
  - `packages/coding-agent/extensions/loop`
  - `packages/coding-agent/extensions/pyrun`
  - `packages/coding-agent/extensions/run-plan`
  - `packages/coding-agent/extensions/safe`
  - `packages/coding-agent/extensions/self-restart`
  - `packages/coding-agent/extensions/session-archive`
  - `packages/coding-agent/extensions/session-autoname`
  - `packages/coding-agent/extensions/session-id`

## Commands

- After code changes (not docs): `npm run check` (full output, no tail). Fix all errors, warnings, and infos before committing.
- Do not rerun the same command only to recover logs or output hidden by a display cap. Use the saved tool result, full `CommandResult`, `run.last()`, `run.history()`, or an explicit log artifact instead.
- After modifying code, run relevant tests for the touched behavior before committing. Prefer targeted tests first, then broader safe suites when the change spans multiple areas.
- Builds and tests are allowed when needed to validate code changes or refresh generated/local build artifacts used by tests. Use the narrowest build that proves the change unless a broader build is required.
- Never run the full vitest suite directly: it includes e2e tests that activate when endpoint/auth env vars are present. For all non-e2e tests, run `./test.sh` from the repo root. For targeted coding-agent tests, run `npm run test:coding-agent -- test/specific.test.ts` from the repo root.
- If you create or modify a test file, run it and iterate on test or implementation until it passes.
- For `packages/coding-agent/test/suite/`, use `test/suite/harness.ts` + the faux provider. No real provider APIs, keys, or paid tokens.
- For real-process session, RPC, restart, and detached-tool integration tests, use the headless Pi fixture in `packages/coding-agent/test/suite/headless-pi.ts`.
- A behavioral change to session replacement, agent spawn/recovery, persisted runtime state, or lifecycle-listener registration requires a real-process test where the supervisor restarts while a child is live and the changed path executes. Assert only affected invariants: transcript/session identity, preserved assignment, single listener ownership, completion routing, or no generic recovery fallback. An existing test counts if rerun against the change. Unit tests alone are insufficient. Pure refactors require an explicit exemption rationale.
- Put issue-specific regressions under `packages/coding-agent/test/suite/regressions/` named `<issue-number>-<short-slug>.test.ts`.
- For ad-hoc scripts, `write` them to a temp file (e.g. `/tmp`), run, edit if needed, remove when done. Don't embed multi-line scripts in `bash` commands.

## Pi Control CLI

Pi session restarts are always safe. Never request safe-point acknowledgments or wait for goals, foreground operations, or agents before restarting; restart machinery preserves work and output.

Restart mechanics (`restart_self`, `/restart`, `pi control restart`, SIGHUP; `AgentSessionRuntime.restartUnlocked`):

- Same PID: `execve` of `process.execPath` with the original argv, reopening the same session file. Installed `pi` thus picks up a newly deployed binary; `pi-dev` reloads canonical source.
- Running Bash and Pyrun calls are detached first into separate durable runner processes. They keep running across the restart and report through background-job completion notifications; their tool call gets the job reference.
- Child agents run in-process. Restart aborts their current turn without recording a terminal result; the restarted parent resumes them from the control DB with the same transcript.
- Other unfinished calls in the batch get an interrupted result and are never rerun. The session then continues automatically from a typed `self_restart` notice.
- The resident `pi supervisor` process is separate and is not restarted with sessions.

Prefer the control CLI for the SQLite control channel. Do not type into tmux panes to steer a running Pi unless explicitly asked.

From a repo checkout, use `./pi-test.sh control ...`; installed builds use `pi control ...`.

- Send a prompt and restart the running Pi process: `./pi-test.sh control send --pid <pid> "finish the current work"`
- Read the latest assistant reply: `./pi-test.sh control last`
- Print the control DB path: `./pi-test.sh control path`

Find a running Pi PID with `ps -eo pid,ppid,stat,cmd | rg 'packages/coding-agent/src/cli.ts|/pi( |$)'`.

Session display names are also backed by the control DB. Use `/name <name>` to name the current session and `/unname` to clear it. In the restore picker, named sessions appear first; rename a selected session to an empty value to unname it from that list.

## Dependency and Install Security

- Treat npm dep and lockfile changes as reviewed code. Direct external deps stay pinned to exact versions.
- Hydrate/update locally with `npm install --ignore-scripts`; clean/CI-style with `npm ci --ignore-scripts`. Don't run lifecycle scripts unless the user asks.
- If dep metadata changes, refresh `package-lock.json` with `npm install --package-lock-only --ignore-scripts`.
- If `packages/coding-agent/npm-shrinkwrap.json` needs regen, run `node scripts/generate-coding-agent-shrinkwrap.mjs` (verify with `--check` or `npm run check`). New deps with lifecycle scripts require review and an explicit allowlist entry in that script; never add one silently.
- Pre-commit blocks lockfile commits unless `PI_ALLOW_LOCKFILE_CHANGE=1`. Don't bypass unless the user wants the lockfile change committed.

## Git

Multiple pi sessions may be running in this cwd at the same time, each modifying different files. Git operations that touch unstaged, staged, or untracked files outside your own changes will stomp on other sessions' work. Follow these rules:

Committing:

- Commit verified fixes immediately, one logical change at a time, unless the user explicitly asks not to commit.
- Only commit files YOU changed in THIS session.
- Stage explicit paths (`git add <path1> <path2>`); never `git add -A` / `git add .`.
- Before committing, run `git status` and verify you are only staging your files.
- `packages/ai/src/models.generated.ts` may always be included alongside your files.
- Message format: `{feat,fix,docs}[(ai,tui,agent,coding-agent)]: <commit message> (optionally multiple lines)`. Message is informative and concise.

Never run (destroys other agents' work or bypasses checks):

- `git reset --hard`, `git checkout .`, `git clean -fd`, `git stash`, `git add -A`, `git add .`, `git commit --no-verify`.

If rebase conflicts occur:

- Resolve conflicts only in files you modified.
- If a conflict is in a file you did not modify, abort and ask the user.
- Never force push.

Upstream update strategy:

- Prefer merging `origin/main` into long-running feature/spec branches. Preserve local commit history and resolve upstream drift once.
- Do not rebase or rewrite a long-running branch with many local commits unless the user explicitly asks for a clean PR branch.
- If a clean upstream PR branch is needed, create a separate branch from `origin/main` and cherry-pick or rework selected changes there.
- Before merging upstream, fetch, record divergence (`git rev-list --left-right --count origin/main...HEAD`), list overlapping files, and make a backup branch or tag.
- After merging upstream, run targeted tests for conflicted/touched systems and `npm run check` before committing the merge.
- `npm run check` runs a file-size ratchet (`scripts/check-file-size-ratchet.mjs`, baseline `scripts/file-size-baseline.json`): source files over 750 lines may not grow and new ones may not exceed 750. In an upstream merge commit, run `node scripts/check-file-size-ratchet.mjs --upstream-merge`; it raises only paths that exist in `upstream/main`. After shrinking a file, run `--tighten`. Never edit the baseline by hand to allow growth.

## Issues and PRs

This repository does not use the issue tracker or pull requests.

Do not create or update pull requests for this project. Do not file issues.

See `CONTRIBUTING.md` for the contributor gate (auto-close workflows, `lgtm`/`lgtmi`, quality bar).

When reviewing PRs:

- Do not run `gh pr checkout`, `git switch`, or otherwise move the worktree to the PR branch unless the user explicitly asks.
- Use `gh pr view`, `gh pr diff`, `gh api`, and local `git show`/`git diff` against fetched refs to inspect PR metadata, commits, and patches without changing branches.
- If you need PR file contents, fetch/read them into temporary files or use `git show <ref>:<path>` without switching branches.

When creating issues:

- Add `pkg:*` labels for affected packages (`pkg:agent`, `pkg:ai`, `pkg:coding-agent`, `pkg:tui`); use all that apply.

When posting issue/PR comments:

- Write the comment to a temp file and post with `gh issue/pr comment --body-file` (never multi-line markdown via `--body`).
- Keep comments concise, technical, in the user's tone.
- End every AI-posted comment with the AI-generated disclaimer line specified by the originating prompt (e.g. `This comment is AI-generated by `/wr``).

When closing issues via commit:

- Include `fixes #<number>` or `closes #<number>` in the message so merging auto-closes the issue. For multiple issues, repeat the keyword per issue (`closes #1, closes #2`); a shared keyword (`closes #1, #2`) only closes the first.

## Testing pi Interactive Mode with tmux

Run the TUI in a controlled terminal (from the repo root):

```bash
tmux new-session -d -s pi-test -x 80 -y 24
tmux send-keys -t pi-test "./pi-test.sh" Enter
sleep 3 && tmux capture-pane -t pi-test -p     # capture after startup
tmux send-keys -t pi-test "your prompt here" Enter
tmux send-keys -t pi-test Escape               # special keys (also C-o for ctrl+o, etc.)
tmux kill-session -t pi-test
```

## Changelog

Location: `packages/*/CHANGELOG.md` (one per package).

Sections under `## [Unreleased]`: `### Breaking Changes` (API changes requiring migration), `### Added`, `### Changed`, `### Fixed`, `### Removed`.

Rules:

- All new entries go under `## [Unreleased]`. Read the full section first and append to existing subsections; never duplicate them.
- Released version sections (e.g. `## [0.12.2]`) are immutable; never modify them.

Attribution:

- Internal (from issues): `Fixed foo bar ([#123](https://github.com/earendil-works/pi-mono/issues/123))`
- External contributions: `Added feature X ([#456](https://github.com/earendil-works/pi-mono/pull/456) by [@username](https://github.com/username))`

## Deployment

- Merge feature and fix branches into the default branch before deploying. Deploy a non-default-branch revision only when the user explicitly designates it as a special deployment.
- This TypeScript repo is archived; Pi Rust is the runtime. `deploy.sh --agent-server` ships only `osso@agent-server` and never updates `allison`.
- After deployment, enumerate eligible live Pi sessions across both targets and both server accounts once, recording launcher, PID/start identity, and executable or source revision. Force-restart every runtime still using the superseded artifact without additional confirmation; do not restart current runtimes.
- Preserve launchers: installed `pi` sessions re-exec the deployed binary, while `pi-dev` sessions re-exec from canonical source. Never migrate `pi-dev` to installed `pi`.
- After replacements, run one bounded final identity and health inventory. Do not poll repeatedly.

## Releasing

**Lockstep versioning**: all packages share one version; every release updates all together. `patch` = fixes + additions, `minor` = breaking changes. No major releases.

1. **Update CHANGELOGs**: ask the user whether they ran the `/cl` prompt on the latest commit on `main`. If not, they must run `/cl` first to audit and update each package's `[Unreleased]` section before releasing.

2. **Local smoke test**: build an unpublished release and smoke test from outside the repo (so it can't resolve workspace files):
   ```bash
   npm run release:local -- --out /tmp/pi-local-release --force
   cd /tmp

   # Node package install smoke tests
   /tmp/pi-local-release/node/pi --help
   /tmp/pi-local-release/node/pi --version
   /tmp/pi-local-release/node/pi --list-models
   /tmp/pi-local-release/node/pi -p "Say exactly: ok"
   /tmp/pi-local-release/node/pi

   # Bun binary smoke tests
   /tmp/pi-local-release/bun/pi --help
   /tmp/pi-local-release/bun/pi --version
   /tmp/pi-local-release/bun/pi --list-models
   /tmp/pi-local-release/bun/pi -p "Say exactly: ok"
   /tmp/pi-local-release/bun/pi
   ```
   Verify both Node and Bun startup, model/account listing, interactive startup, and at least one real prompt with the intended default provider. The bare commands `/tmp/pi-local-release/node/pi` and `/tmp/pi-local-release/bun/pi` start interactive mode; run each in tmux, submit a prompt, and wait for the model reply before considering the interactive smoke test passed. Failures are release blockers unless the user explicitly accepts the risk.

3. **Run the release script**:
   ```bash
   PI_ALLOW_LOCKFILE_CHANGE=1 npm_config_min_release_age=0 npm run release:patch    # fixes + additions
   PI_ALLOW_LOCKFILE_CHANGE=1 npm_config_min_release_age=0 npm run release:minor    # breaking changes
   ```
   Use `npm_config_min_release_age=0` only for the release command. The repo's normal npm age gate can otherwise block the release lockfile refresh when the current workspace package version was published recently. Review any lockfile or shrinkwrap diffs the release creates before push.

   The release script bumps all package versions, updates changelogs, regenerates release artifacts, runs `npm run check`, commits `Release vX.Y.Z`, tags `vX.Y.Z`, adds fresh `## [Unreleased]` changelog sections, commits `Add [Unreleased] section for next cycle`, then pushes `main` and the tag. Do not rerun the release script after a tag was pushed.

4. **CI publishes npm packages**: pushing the `vX.Y.Z` tag triggers `.github/workflows/build-binaries.yml`. The `publish-npm` job uses npm trusted publishing through GitHub Actions OIDC with environment `npm-publish`; no local `npm publish`, `npm whoami`, OTP, or WebAuthn flow is required.

5. **If CI publish fails**: inspect the failed `publish-npm` job. The publish helper is idempotent and skips package versions already present on npm, so rerun the tag workflow after fixing CI or transient npm issues. Do not rerun `npm run release:patch` or `npm run release:minor` for the same version.

## User Override

If the user's instructions conflict with any rule in this document, ask for explicit confirmation before overriding. Only then execute their instructions.
