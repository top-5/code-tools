# Agent host examples

Talks to the local daemon socket. No CDP and no window switch.

```bash
node examples/agent-host/run.mjs
node examples/agent-host/run.mjs --demo
node examples/agent-host/run.mjs --session <sessionId> --text "your message"
```

Default run is the read-only drill. `--demo` creates a scratch session, asks for a one-word reply, and prints it.
`send` / `ask` queue if the session is busy. Pass `--force` only when interrupting that scratch turn is intended.
