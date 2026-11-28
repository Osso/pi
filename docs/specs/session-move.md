# Session Move

`move_session` moves an idle pi session from one `pi server` machine to another through the hub. The session's machine checks it, streams its transcripts to the target over the hub link, and archives its own copy. The target registers the session with the same ID, name and metadata, and prepares the session's folder at the same path. The protocol is in [docs/server.md](../../packages/coding-agent/docs/server.md#moving-a-session-to-another-machine); clients such as pi-desktop send it from the session row menu.

## What it must do

### Transport

- [x] `move_session` runs on the session's machine (routed by `hostId` like other commands) and sends the files to the target through the hub, with no connection other than the hub link (`server-session-move.test.ts`: hub to spoke, and spoke to hub).
- [x] A spoke sends target frames to the hub as `link_request` link frames; the hub accepts only `move_session_receive` from a link.
- [x] Files go in 1 MiB chunks, each answered before the next, so a link never buffers more than one chunk.

### Eligibility

- [x] A session with a running turn is refused with `not_idle`, and it stays on its machine (`server-session-move.test.ts`).
- [ ] A session with running sub-agents or background jobs is refused with `not_idle`, naming them.
- [ ] A session open in a pi process that the server does not own is refused with `not_idle`.
- [x] An idle server worker is stopped, then moved (`server-session-move.test.ts`).
- [ ] A session the target already has (not archived) is refused with `already_exists`.

### Copy and registration

- [x] The session keeps its ID; the target registers it with the same name and metadata, and it opens there with its history (`server-session-move.test.ts`).
- [x] Sub-agent transcripts (compressed parts) move with it; their `parentSession` header and parent path point at the new location (`server-session-move.test.ts`).
- [x] After the target commits, the source archives its copy (not deleted); the response names `archivedOn` and `archivedPath` (`server-session-move.test.ts`).
- [x] A file name taken on the target (an archived copy from an earlier move) gets a new timestamped name, so a session can move back (`server-session-move.test.ts`).
- [x] A session moving back to a machine that archived it replaces that archived copy: its transcripts and control rows are removed, so the archived list shows the session once (`server-session-move.test.ts`).

### Large sessions

- [x] Above 50 MB on disk, the target gets a new transcript: header, an `older_history` root entry with the source host, session ID and archived path, then the current branch from the latest compaction's kept entries on; its context loads as before (`server-session-move.test.ts`, limit lowered with `PI_SERVER_MOVE_FULL_COPY_MAX_BYTES`).
- [x] A large session without a compaction is refused with `no_compaction` (`server-session-move.test.ts`).

### Folder

- [ ] A folder the target has is used as it is (`existing`; covered on a shared disk only).
- [x] A missing folder that is not a git repository is created and reported empty (`server-session-move.test.ts`).
- [x] A git folder with uncommitted changes or commits not on `origin/<branch>` is refused first with `unpublished_changes`, listing them (`server-session-move.test.ts`).
- [ ] A branch that is not pushed is refused with `unpublished_changes`.
- [x] A clean repository is cloned from `origin` to the same path on the same branch; a worktree's main repository is cloned or fetched, and the worktree is added at the same path and branch (`server-session-move.test.ts`, target root set with `PI_SERVER_MOVE_TARGET_ROOT`).

### Dry run

- [x] `dryRun: true` runs every check and returns the mode, size and folder action without changes (`server-session-move.test.ts`).

## How it works

- [docs/server.md](../../packages/coding-agent/docs/server.md#moving-a-session-to-another-machine)
- [Session archive](session-archive.md) for the archived copy on the source.

## Implementation inventory

- `packages/coding-agent/src/cli/server-move-source.ts` — `move_session`: checks, plan, worker stop, transfer, archive.
- `packages/coding-agent/src/cli/server-move-target.ts` — `move_session_receive` steps: probe, folder, receive, commit, registration.
- `packages/coding-agent/src/cli/server-move-folder.ts` — folder plan from git state on the source; clone, worktree or create on the target.
- `packages/coding-agent/src/cli/server-move-tail.ts` — compaction tail of a large session.
- `packages/coding-agent/src/cli/server-hub-requests.ts` — requests through the hub: in-process on the hub, `link_request` from a spoke.
- `packages/coding-agent/src/cli/server-daemon.ts`, `server-spoke-link.ts` — link frame routing.

## Tests asserting this spec

- `packages/coding-agent/test/suite/server-session-move.test.ts`

## Known gaps (current cycle)

- [ ] Multi-agent records (terminal sub-agent rows, mailbox) of the session stay on the source; only transcripts and session metadata move.
- [ ] Temporary files of a transfer whose source dies mid-move stay on the target as `*.move-temp-<id>`.

## Out of scope

- Moving a running session: the user decided that only idle sessions move.
- Copying uncommitted work: the move refuses instead, so nothing is lost.
