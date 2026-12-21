---
name: grok-build-inspect
description: Read the live Grok Build window over CDP without clicking or typing. Reports composer, draft length, generating state, transcript row count, and sidebar chats. Optional Runtime.evaluate of a caller expression. Use when a script needs the current agent screen state.
---

# Grok Build: read the agent screen over CDP

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22, no dependencies.

```
scripts/grok-build-inspect.mjs state [--window id|title] [--port 9334]
scripts/grok-build-inspect.mjs eval "document.title"
scripts/grok-build-inspect.mjs drill
```

`state` and `drill` never click, type, or send. They print draft **length**, not draft text.

## Upstream

- Protocol overview: https://chromedevtools.github.io/devtools-protocol/
- Runtime.evaluate: https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#method-evaluate
- Live schema on a patched app: `http://127.0.0.1:9334/json/protocol`

## How it works (Grok Build 3.35.11, Windows)

1. Pick the CDP page titled `Grok Build` (`cursor-file://renderer/`).
2. `Runtime.evaluate` reads the composer `.ui-prompt-input-editor__input[contenteditable="true"]`, toolbar `[data-component="prompt-input-toolbar-right"]`, `Send message` / `Stop generation`, transcript rows, and sidebar `a[data-perf-id="glass-sidebar-agent-row"]`.

## Drill

```bash
node <skill>/scripts/grok-build-inspect.mjs drill
```

## Limits

- `eval` runs arbitrary JavaScript in the renderer. Treat it as full window access.
- Linux: same CDP calls; not yet drilled on a signed-in Linux window.
