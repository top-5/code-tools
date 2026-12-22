# Examples

```bash
node examples/cdp/run.mjs
node examples/vscode-cdp/run.mjs
node examples/code-timeline-recovery/run.mjs
node examples/send/run.mjs
node examples/agent-host/run.mjs
node examples/terminal/run.mjs
node examples/inspect/run.mjs
node examples/code-screenshot/run.mjs --port 9334
node examples/code-input/run.mjs --port 9334
node examples/code-inventory/run.mjs --port 9334
node examples/code-runtime/run.mjs --port 9334
node examples/code-network/run.mjs --port 9334
node examples/code-screencast/run.mjs --port 9334
node examples/code-record/run.mjs --port 9334
node examples/code-diagnostics/run.mjs --port 9334
node examples/view-image/run.mjs --url http://127.0.0.1:8002/v1
```

Pass `--port` and `--window` when VS Code and Grok Build are both up.

`examples/agent-host/run.mjs --demo` creates a scratch session, sends a one-word ping, and prints the reply.
