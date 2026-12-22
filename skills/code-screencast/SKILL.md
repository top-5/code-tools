---
name: code-screencast
description: Stream JPEG frames of a VS Code or Grok Build window with Page.startScreencast, ack every frame, and keep a screenshot heartbeat for still windows. Does not click or type.
---

# Code workbench: CDP screencast

```
scripts/code-screencast.mjs drill [--seconds 1] [--port n] [--window id|title]
scripts/code-screencast.mjs frames --out dir [--seconds 3] [--quality 80]
```

## Upstream

- Page.startScreencast: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast
- Page.screencastFrameAck: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-screencastFrameAck

## Limits

- Frames show whatever is on the visible window.
- Keep CDP on localhost. See `SECURITY.md`.
