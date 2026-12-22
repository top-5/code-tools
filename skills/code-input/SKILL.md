---
name: code-input
description: Send mouse and keyboard events to a VS Code or Grok Build window over CDP Input. Click a selector, move the pointer, insert text, or press a named key. Drill is read-only.
---

# Code workbench: CDP mouse and keyboard

```
scripts/code-input.mjs drill [--window id|title] [--port n]
scripts/code-input.mjs click --selector css [--port n] [--window id|title]
scripts/code-input.mjs move --x n --y n
scripts/code-input.mjs insert "text"
scripts/code-input.mjs key Enter
```

## Upstream

- Input: https://chromedevtools.github.io/devtools-protocol/tot/Input/
- Input.dispatchMouseEvent: https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-dispatchMouseEvent
- Input.insertText: https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-insertText

## Drill

```bash
node <skill>/scripts/code-input.mjs drill --port 9333 --window "Visual Studio Code"
```

The drill does not send mouse or key events.
