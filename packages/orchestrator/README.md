# @earendil-works/pi-orchestrator

Experimental. This package is under active development and may change or be removed without notice. Its CLI, APIs, and behavior are not yet stable.

Orchestrator package for pi.

## CLI

```bash
orchestrator --help
```

### RPC stream

`orchestrator rpc-stream <instance-id>` accepts JSONL RPC commands and `extension_ui_response` messages on stdin. It writes the server's JSONL messages to stdout and preserves UTF-8 characters even when their bytes arrive in separate socket chunks.
