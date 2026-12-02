# @earendil-works/pi-orchestrator

Experimental. This package is under active development and may change or be removed without notice. Its CLI, APIs, and behavior are not yet stable.

Orchestrator package for pi.

## CLI

```bash
orchestrator --help
```

### RPC stream

`orchestrator rpc-stream <instance-id>` accepts LF-separated JSON RPC commands and `extension_ui_response` messages on stdin. A final complete JSON message is accepted at EOF without a trailing LF. A malformed final command is not forwarded. Stdin EOF does not close the response stream.

The orchestrator reads LF-separated JSON messages from worker stdout and accepts a final complete JSON message at EOF without a trailing LF. The CLI writes the server's JSONL messages to stdout and preserves UTF-8 characters even when their bytes arrive in separate socket chunks.
