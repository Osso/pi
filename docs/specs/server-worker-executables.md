# Per-session server worker executables

Module boundary: core subsystem (`pi server`). A server can own workers from different executables without changing its client protocol.

## What it must do

- [x] At daemon startup, read `server.workerExecutables` from global settings only. An absent setting means no overrides. Reject a non-object, null, or array with `server.workerExecutables must be an object`. Reject a value other than an absolute path string with `server.workerExecutables[<JSON-quoted key>] must be an absolute executable path`. Do not check the filesystem at startup.
- [x] Match exact, opaque saved session IDs on validated resume requests and on restore. Do not accept an executable from the client or project. New and unmapped sessions use the server's existing executable and launch prefix.
- [x] Start a configured executable directly with only the RPC arguments. Use `pi-rpc` as its `argv[0]` so liveness checks recognize native workers independent of the filename. Keep the existing worker identity check. Reject an executable format error without interpreting the file as shell commands. Never retry with the default worker if a configured worker fails.

## How it works

- [Server settings and configuration example](../../packages/coding-agent/docs/server.md#worker-executables)

## Implementation inventory

Within `packages/coding-agent/src/`, `core/server-settings.ts` defines and validates the map; `cli/server-daemon.ts` loads it. `cli/server-command.ts` resolves the saved session and checks the reported ID. `cli/server-worker.ts` selects the executable. `cli/server-launch.ts` launches it. On POSIX Node, a child calls `process.execve` with the mapped path to avoid the implicit shell retry in some Node versions.

## Tests asserting this spec

- `packages/coding-agent/test/server-worker-launch.test.ts`: map validation, literal keys and paths, the default source and compiled launch prefixes, and the command line and liveness of an alternate-name native worker on Linux.
- `packages/coding-agent/test/suite/server-worker-executable.test.ts`: real daemon startup, mixed workers, restore, identity checks, project and client isolation, and launch failure (including a shebangless text file).

## Known gaps (current cycle)

None.

## Out of scope

Installing a worker executable or verifying its provider and tool compatibility is separate from server launch selection.
