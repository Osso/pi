# Sessions

Pi saves conversations as sessions so you can continue work, branch from earlier turns, and revisit previous paths.

## Session Storage

Sessions auto-save to `~/.config/pi/agent/sessions/`, organized by working directory. Each session is a JSONL file with a tree structure.

```bash
pi -c                  # Continue most recent session
pi -r                  # Browse and select from past sessions
pi --no-session        # Ephemeral mode; do not save
pi --name "my task"    # Set session display name at startup
pi --session <path|id> # Use a specific session file or partial session ID
pi --fork <path|id>    # Fork a session file or partial session ID into a new session
```

Use `/session` in interactive mode to see the current session file, session ID, message count, tokens, and cost.

For the JSONL file format and SessionManager API, see [Session Format](session-format.md).

For read-only ANSI output of the current compaction-aware history (summary and retained/current active-branch messages), without resuming or exporting the pre-compaction archive, see [terminal history export](terminal-history-export.md).

## Session Commands

| Command | Description |
|---------|-------------|
| `/resume` | Browse and select previous sessions |
| `/archive` | Archive the current persisted session and quit; accepts no arguments |
| `/delete` | After confirmation, close running child agents, delete the current session and its child agent sessions, then quit |
| `/unarchive` | Clear archive state for the current persisted session; accepts no arguments |
| `/new` | Start a new session |
| `/name <name>` | Set the current session display name |
| `/session` | Show session info |
| `/tree` | Navigate the current session tree |
| `/fork` | Create a new session from a previous user message |
| `/clone` | Duplicate the current active branch into a new session |
| `/compact [prompt]` | Summarize older context; see [Compaction](compaction.md) |
| `/export [file]` | Export session to HTML |
| `/share` | Upload as private GitHub gist with shareable HTML link |

## Resuming and Deleting Sessions

`/resume` opens an interactive session picker for the current project. `pi -r` (`--resume`) opens the same picker at startup.

If you select an indexed session in the startup picker and its transcript is still missing after any archive restoration, Pi reports `Session transcript is missing: <path>` and keeps the picker open. The entry keeps its original session ID and preview. Pi does not create a replacement session.

In the picker you can:

- search by typing
- press Tab to cycle Current Folder, All, and Archived scopes
- toggle path display with Ctrl+P
- toggle sort mode with Ctrl+S
- filter to named sessions with Ctrl+N
- rename with Ctrl+R
- archive the selected session with Ctrl+A
- delete with Ctrl+D, then confirm (child agent sessions are deleted too)

Archived sessions are hidden from the normal Current Folder and All scopes but remain resumable from Archived. The resident Architect transcript is stored outside normal project session directories and starts archived, so it is available only from the Archived scope as a non-subagent session.

`/archive` archives only the current persisted session and quits Pi. It accepts no arguments:

```text
/archive
```

`/unarchive` clears archive state only for the current persisted session. It accepts no arguments and does not resume, replace, or switch a transcript:

```text
/unarchive
```

The separate administrative CLI command archives sessions by age:

```bash
pi sessions archive --older-than 5
```

The administrative CLI excludes subagent sessions. Neither command moves or deletes session JSONL files.

When available, pi uses the `trash` CLI for deletion instead of permanently removing files.

## Naming Sessions

Use `/name <name>` to set a human-readable session name:

```text
/name Refactor auth module
```

Set the name at startup with `--name` or `-n`:

```bash
pi --name "Refactor auth module"
pi --name "CI audit" -p "Review this build failure"
```

Named sessions are easier to find in `/resume` and `pi -r`.

The default session-autoname extension lets the model name the current session itself through the `set_session_name` tool, so a session gets a short title describing your request without any extra model call. It only names persisted main sessions, never overwrites a name you set with `/name` or `--name`, and leaves a session unnamed after `/unname`. Until such a session has a name, each prompt carries a hidden reminder asking the model to call `set_session_name`, so a model that skips the instruction is asked again on the next prompt.

## Branching with `/tree`

Sessions are stored as trees. Every entry has an `id` and `parentId`, and the current position is the active leaf. `/tree` lets you jump to any previous point and continue from there without creating a new file.

<p align="center"><img src="images/tree-view.png" alt="Tree View" width="600"></p>

Example shape:

```text
├─ user: "Hello, can you help..."
│  └─ assistant: "Of course! I can..."
│     ├─ user: "Let's try approach A..."
│     │  └─ assistant: "For approach A..."
│     │     └─ user: "That worked..."  ← active
│     └─ user: "Actually, approach B..."
│        └─ assistant: "For approach B..."
```

### Tree Controls

| Key | Action |
|-----|--------|
| ↑/↓ | Navigate visible entries |
| ←/→ | Page up/down |
| Ctrl+←/Ctrl+→ or Alt+←/Alt+→ | Fold/unfold or jump between branch segments |
| Shift+L | Set or clear a label on the selected entry |
| Shift+T | Toggle label timestamps |
| Enter | Select entry |
| Escape/Ctrl+C | Cancel |
| Ctrl+O | Cycle filter mode |

Filter modes are: default, no-tools, user-only, labeled-only, and all. Configure the default with `treeFilterMode` in [Settings](settings.md).

On the active branch after compaction, user-only mode is compaction-aware: it shows the generated summary first, followed by retained and later user prompts in canonical context order. Compacted-away prompts are omitted. Default and other filters show the loaded tree, and trees before compaction are unchanged. After a compacted session is reopened, the loaded tree is only its active slice from the latest compaction, so compacted-away prompts and branches that leave before it are not shown ([session format](session-format.md)).

### Selection Behavior

Selecting a user or custom message:

1. Moves the leaf to the selected message's parent.
2. Places the selected message text in the editor.
3. Lets you edit and resubmit, creating a new branch.

Selecting a compaction summary:

1. Loads the complete persisted plaintext summary into the normal message editor, even when it is the current leaf.
2. For an OpenAI-native entry, materializes plaintext through one call using the active model only when its provider/API exactly matches the saved native checkpoint; no fallback provider or model is selected.
3. Does not persist during materialization. Escape or materialization failure leaves the entry unchanged.
4. Lets you submit non-command text to update only that persisted summary. Saving a native entry atomically removes its provider-native checkpoint and native details, preserves identity, tree position, leaf, and token/duration metadata, rebuilds active context and transcript from the edited plaintext, and survives reopening.

Selecting an assistant, tool, or other non-user entry:

1. Moves the leaf to that entry.
2. Leaves the editor empty.
3. Lets you continue from that point.

Selecting the root user message resets the leaf to an empty conversation and places the original prompt in the editor.

## `/tree`, `/fork`, and `/clone`

| Feature | `/tree` | `/fork` | `/clone` |
|---------|---------|---------|----------|
| Output | Same session file | New session file | New session file |
| View | Full tree | User-message selector | Current active branch |
| Typical use | Explore alternatives in place | Start a new session from an earlier prompt | Duplicate current work before continuing |
| Summary | Optional branch summary | None | None |

Use `/tree` when you want to keep alternatives together. Use `/fork` or `/clone` when you want a separate session file.

## Branch Summaries

When `/tree` switches away from one branch to another, pi can summarize the abandoned branch and attach that summary at the new position. This preserves important context from the path you left without replaying the whole branch.

When prompted, choose one of:

1. no summary
2. summarize with the default prompt
3. summarize with custom focus instructions

See [Compaction](compaction.md) for branch summarization internals and extension hooks.

## Session Format

Session files are JSONL and contain message entries, model changes, thinking-level changes, labels, compactions, branch summaries, and extension entries.

For parsers, extensions, SDK usage, and the full SessionManager API, see [Session Format](session-format.md).
