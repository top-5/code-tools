---
name: code-screenshot
description: Capture a PNG of a VS Code, Grok Build, or other Code-family workbench over CDP, or clip one CSS selector. Use when a review or another agent needs pixels of the live window.
---

# Code workbench: CDP screenshot

Prerequisite: CDP is on. VS Code usually `9333` (`vscode-cdp`). Grok Build usually `9334` (`grok-build-cdp`). Node >= 22.

```
scripts/code-screenshot.mjs --out path [--selector css] [--window id|title] [--port n]
scripts/code-screenshot.mjs drill --out path [--port n] [--window id|title]
```

If `--port` is omitted, the script uses 9334 or 9333 when only one is up. Several VS Code windows need `--window`.

## Upstream

- Protocol: https://chromedevtools.github.io/devtools-protocol/
- Page.captureScreenshot: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot

## Drill

```bash
node <skill>/scripts/code-screenshot.mjs drill --out %TEMP%\code-window.png --port 9333 --window "Visual Studio Code"
```

## Limits

- The PNG can include chat text, file names, and other on-screen private content.
- Periodic screenshots: [`code-record`](../code-record/SKILL.md). Live JPEG frames: [`code-screencast`](../code-screencast/SKILL.md).
