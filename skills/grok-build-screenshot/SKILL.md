---
name: grok-build-screenshot
description: Capture a PNG of the Grok Build window over CDP, or clip one CSS selector. Use when a review, drill, or another agent needs pixels of the live window without OS screenshot tools.
---

# Grok Build: CDP window screenshot

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22, no dependencies.

```
scripts/grok-build-screenshot.mjs --out path [--selector css] [--window id|title] [--port 9334]
scripts/grok-build-screenshot.mjs drill --out path
```

Does not click or type. `--selector` clips `Page.captureScreenshot` to that element's box. For the in-app terminal alone, use `grok-build-terminal`.

## Upstream

- Protocol overview: https://chromedevtools.github.io/devtools-protocol/
- Page.captureScreenshot: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot
- Live schema: `http://127.0.0.1:9334/json/protocol`

## Drill

```bash
node <skill>/scripts/grok-build-screenshot.mjs drill --out %TEMP%\gb-window.png
```

## Limits

- The PNG can include chat text, file names, and other on-screen private content.
- CDP screenshots the renderer surface. A second OS window is a different target.
- Periodic screenshots: [`grok-build-record`](../grok-build-record/SKILL.md). Live JPEG frames: [`grok-build-screencast`](../grok-build-screencast/SKILL.md).
