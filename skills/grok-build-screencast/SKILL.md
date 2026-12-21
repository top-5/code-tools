---
name: grok-build-screencast
description: Stream JPEG frames of the Grok Build window with Page.startScreencast, ack every frame, and keep a screenshot heartbeat for still windows. Use for a live view, a demo recording, or a low-rate viewer. Does not click or type.
---

# Grok Build: CDP screencast

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22, no dependencies.

```
scripts/grok-build-screencast.mjs drill [--seconds 1] [--port 9334]
scripts/grok-build-screencast.mjs frames --out dir [--seconds 3] [--quality 80]
     [--max-width n] [--max-height n] [--every-nth 1] [--heartbeat-ms 1000]
```

`drill` starts the screencast, acks frames, and stops. It writes nothing. `frames` writes acked JPEGs plus periodic `Page.captureScreenshot` heartbeats.

## Upstream

- Protocol overview: https://chromedevtools.github.io/devtools-protocol/
- Page.startScreencast: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast
- Page.screencastFrame: https://chromedevtools.github.io/devtools-protocol/tot/Page/#event-screencastFrame
- Page.screencastFrameAck: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-screencastFrameAck
- Page.stopScreencast: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-stopScreencast
- Page.captureScreenshot: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot

## Verified on Windows 3.35.11 (2026-12-21)

- `Page.startScreencast` on the Grok Build page produced JPEG frames. Each frame needs `Page.screencastFrameAck`.
- Idle window, JPEG q80, every frame: about 2.5 fps, ~268 KB per frame.
- JPEG q40, max 480x854, every 4th frame: one ~9 KB frame in 2.5 s. `everyNthFrame` on a still window can starve a viewer.
- `Page.startScreenRecording` is not implemented on this page or browser target.
- Measured rates, demo limits, and a low-rate viewer: [`docs/SCREENCAST.md`](../../docs/SCREENCAST.md).

## Drill

```bash
node <skill>/scripts/grok-build-screencast.mjs drill --seconds 1
```

## Limits

- Frames show whatever is on the visible window, including chat text.
- A background agent-host session has no pixels unless that chat is on screen.
- Keep CDP on localhost. A viewer port is a separate surface. See `SECURITY.md`.
