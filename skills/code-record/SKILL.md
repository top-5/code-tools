---
name: code-record
description: Record a VS Code or Grok Build window as a JPEG sequence from periodic Page.captureScreenshot, and optionally mux an MP4 with ffmpeg.
---

# Code workbench: screenshot record sink

```
scripts/code-record.mjs drill --out dir [--port n] [--window id|title]
scripts/code-record.mjs shots --out dir [--seconds 2] [--fps 2] [--quality 40]
scripts/code-record.mjs mp4 --out dir [--seconds 2] [--fps 2]
```

`mp4` needs ffmpeg. Odd device pixels are scaled to even width and height.

## Upstream

- Page.captureScreenshot: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot
