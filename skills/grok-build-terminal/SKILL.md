---
name: grok-build-terminal
description: Open the in-app Grok Build terminal over CDP, type a command into the xterm, and screenshot just the terminal surface. Use when a script or another agent needs a Grok Build shell pane, a clipped terminal PNG, or to drive a command that must run inside that window's terminal.
---

# Grok Build: CDP terminal open, type, and clip screenshot

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22, no dependencies.

This drives the terminal **inside** the Grok Build window. A separate Windows Terminal or console window is a different surface.

Upstream: https://chromedevtools.github.io/devtools-protocol/tot/Input/ and
https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot

```
scripts/grok-build-terminal.mjs state [--window id|title] [--port 9334]
scripts/grok-build-terminal.mjs open [--window id|title]
scripts/grok-build-terminal.mjs screenshot --out path [--panel]
scripts/grok-build-terminal.mjs type "text" [--enter]
scripts/grok-build-terminal.mjs run "command"
scripts/grok-build-terminal.mjs drill --out path
```

## How it works (Grok Build 3.35.11, Windows, verified)

1. **Find the window.** CDP page whose URL matches `cursor-file://renderer/` and whose title is `Grok Build`.
2. **Open.** If `.xterm` is already visible, leave it. Otherwise click the visible `Terminal` button. Wait until `.xterm` appears.
3. **Type.** Click `.xterm`, then `Input.insertText`. `run` also sends Enter. Keys go to the shell, not the chat composer.
4. **Screenshot.** `Page.captureScreenshot` with a clip of `.xterm-screen`. `--panel` clips `[data-component="editor-panel"]` instead, which includes the Changes / Terminal / Files tabs.

xterm draws on canvas, so the shell prompt is in the PNG. DOM `innerText` of `.xterm` is empty.

Verified 2026-12-21 on Windows 11, Grok Build 3.35.11: clicking `Terminal` opened `pwsh.exe`. The clipped PNG showed the PowerShell prompt. `run "echo cdp-term-ok"` typed into that shell and the next clip showed `cdp-term-ok`.

## Drill

```bash
node <skill>/scripts/grok-build-terminal.mjs state
node <skill>/scripts/grok-build-terminal.mjs drill --out %TEMP%\gb-terminal-only.png
```

## Limits

- Opening the terminal splits the current Grok Build window. The chat stays on screen beside the editor panel.
- `type` / `run` send keys to the focused xterm. Do not use them to approve actions on someone's behalf.
- CDP cannot clip a terminal that lives in another OS window.
- Linux: same CDP calls; not yet drilled on a signed-in Linux window.
