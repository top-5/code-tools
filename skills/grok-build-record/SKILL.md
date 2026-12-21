---
name: grok-build-record
description: Record the Grok Build window as a JPEG sequence from periodic Page.captureScreenshot, and optionally mux an MP4 with ffmpeg. Use for a demo recording when screencast frames stall on a still window.
---

# Grok Build: screenshot record sink

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22. `mp4` needs ffmpeg on PATH.

```
scripts/grok-build-record.mjs drill --out dir
scripts/grok-build-record.mjs shots --out dir [--seconds 2] [--fps 2] [--quality 40]
scripts/grok-build-record.mjs mp4 --out dir [--seconds 2] [--fps 2]
```

`drill` writes a 2 s JPEG sequence. `shots` writes `frame-NNNN.jpg`. `mp4` muxes those JPEGs and scales to even width and height for H.264.

Screencast frames plus this heartbeat: [`grok-build-screencast`](../grok-build-screencast/SKILL.md). One still: [`grok-build-screenshot`](../grok-build-screenshot/SKILL.md).

## Upstream

- Protocol overview: https://chromedevtools.github.io/devtools-protocol/
- Page.captureScreenshot: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot
- Page.startScreencast: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast

## Verified on Windows 3.35.11 (2026-12-21)

- Four 2 fps JPEG q40 screenshots muxed with ffmpeg produced a 236 KB MP4 after scaling 2561x1529 to 2560x1528.
- Odd device pixels fail H.264 unless they are scaled. This script uses `scale=trunc(iw/2)*2:trunc(ih/2)*2`.
- `Page.startScreenRecording` is not implemented, so this skill records from screenshots.

## Drill

```bash
node <skill>/scripts/grok-build-record.mjs drill --out %TEMP%\gb-record
```

## Limits

- JPEGs and the MP4 contain whatever is on screen.
- Do not record a live owner chat unless that is the intended subject.
- Keep CDP on localhost. See `SECURITY.md`.
