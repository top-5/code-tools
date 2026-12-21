---
name: grok-build-input
description: Send mouse and keyboard events to a Grok Build window over CDP Input. Click a selector, move the pointer, insert text, or press a named key. Drill is read-only. Use when a script must drive the live UI the same way grok-build-send and grok-build-terminal already do.
---

# Grok Build: CDP mouse and keyboard

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22, no dependencies.

```
scripts/grok-build-input.mjs drill [--window id|title] [--port 9334]
scripts/grok-build-input.mjs click --selector css
scripts/grok-build-input.mjs move --x n --y n
scripts/grok-build-input.mjs insert "text"
scripts/grok-build-input.mjs type "text"
scripts/grok-build-input.mjs key Enter
```

`drill` only checks that the page target advertises the `Input` domain. It does not move the mouse or press keys.

`click` / `insert` / `type` / `key` change the live UI. `insert` and `type` go to whatever currently has focus. They do not press Send. For a guarded chat send, use `grok-build-send`. For the xterm, use `grok-build-terminal`.

## Upstream

- Protocol overview: https://chromedevtools.github.io/devtools-protocol/
- Input domain: https://chromedevtools.github.io/devtools-protocol/tot/Input/
- Input.dispatchMouseEvent: https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-dispatchMouseEvent
- Input.dispatchKeyEvent: https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-dispatchKeyEvent
- Input.insertText: https://chromedevtools.github.io/devtools-protocol/tot/Input/#method-insertText

## How it works (Grok Build 3.35.11, Windows)

CDP `Input` events do not need window focus.

1. `click` finds the selector, scrolls it into view, then `mouseMoved` / `mousePressed` / `mouseReleased` at the center.
2. `insert` / `type` call `Input.insertText`. Setting `textContent` from script does not reach the ProseMirror composer; real input does.
3. `key` sends `keyDown` then `keyUp` for Enter, Escape, Tab, Backspace, and arrows.

Verified 2026-12-21: the Grok Build page schema includes `Input`. Existing send and terminal skills already use these same methods on this window.

## Drill

```bash
node <skill>/scripts/grok-build-input.mjs drill
```

## Limits

- A click or key can approve, send, stop, or switch chats. Do not use this skill to approve actions on someone's behalf.
- Coordinates are CSS pixels in the renderer viewport.
