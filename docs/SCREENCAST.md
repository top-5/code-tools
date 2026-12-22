# Screencast, record sinks, and diagnostics

Verified on Windows 11, Grok Build 3.35.11 at `127.0.0.1:9334` and VS Code 1.151.1 at `127.0.0.1:9333`, 2026-12-21. Generic `code-screencast`, `code-record`, and `code-diagnostics` take `--port` and `--window`.

Upstream:

- Protocol: https://chromedevtools.github.io/devtools-protocol/
- Page.startScreencast: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast
- Page.screencastFrame: https://chromedevtools.github.io/devtools-protocol/tot/Page/#event-screencastFrame
- Page.captureScreenshot: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-captureScreenshot
- Performance.getMetrics: https://chromedevtools.github.io/devtools-protocol/tot/Performance/#method-getMetrics
- SystemInfo.getInfo: https://chromedevtools.github.io/devtools-protocol/tot/SystemInfo/#method-getInfo

Keep CDP on localhost. See [SECURITY.md](../SECURITY.md). A viewer port is a separate surface from the CDP port.

## How a CDP live view works

The same Chromium path is used by local live-view streamers:

1. Attach to the page WebSocket from `/json/list`.
2. Subscribe to `Page.screencastFrame`.
3. Call `Page.startScreencast` with `format: jpeg`, a quality, optional `maxWidth` / `maxHeight`, and `everyNthFrame`.
4. On each frame, ack `Page.screencastFrameAck` with that frame's `sessionId`, decode the base64 JPEG, and hand the bytes to a sink.
5. Optionally relay mouse, wheel, keys, and paste with `Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`, and `Input.insertText`.
6. Call `Page.stopScreencast` when done.

Frames are independent JPEGs. There is no H.264 track from `startScreencast`. A slow client should keep only the latest frame.

`Page.startScreenRecording` is advertised in the public protocol and is **not implemented** on this Grok Build page or browser target.

## Measured on this idle Grok Build window

Viewport about 1707 x 1019 CSS pixels. Screencast emits a frame when the compositor produces one. A still window produces few frames.

| Mode | Settings | Result over ~2 s |
|---|---|---|
| Full live view | JPEG q80, every frame | 5 frames, ~2.5 fps, ~268 KB each, ~5.3 Mbit/s |
| Low-rate | JPEG q40, max 480x854, every 4th frame | 1 frame, ~9 KB, ~29 kbit/s |
| Lower | JPEG q30, max 360x640, every 8th frame | 0 frames in 2.5 s |
| Still capture | `Page.captureScreenshot` JPEG q40 | ~166 KB, 2561 x 1529 device pixels |

`everyNthFrame` on a mostly still agent window can starve a mobile client. A low-rate viewer needs a heartbeat: `sendLastFrame: true`, or a periodic `Page.captureScreenshot`.

## Record sinks

Skills: [`code-screencast`](../skills/code-screencast/SKILL.md), [`code-record`](../skills/code-record/SKILL.md). Each is a local process that already has CDP.

| Sink | How | Use |
|---|---|---|
| JPEG folder + timestamps | Write each acked screencast frame, or each periodic screenshot | Review, diff, later mux |
| Latest-frame file | Overwrite `latest.jpg` | A poller or simple mobile page |
| WebSocket viewer | Binary JPEG frames, latest-frame-wins, JSON meta with device size | Live demo on this machine |
| MP4 | ffmpeg from the JPEG sequence; scale to even width and height for H.264 | A recorded demo |
| Agent-host text + pixels | `grok-build-agent-host` `watch` / `reply` plus the pixel sink | Trajectory text with a matching window recording |

A 2 fps screenshot sink of four frames muxed with ffmpeg produced a 236 KB MP4 after scaling 2561x1529 to 2560x1528. Odd device pixels fail H.264 unless they are scaled.

Screencast alone is a weak idle recorder: if nothing paints, no new frame arrives. For a demo recording, combine screencast with a 1–2 fps screenshot heartbeat.

## Live agent-host demos

Yes, with limits.

- Screencast records the **visible** Grok Build window. It does not follow a background session.
- `grok-build-agent-host` can send to a session id and read the reply with no window switch. That path has text, not pixels.
- To record a live demo of one chat, that chat must be on screen, or the recording is text-only from the daemon.
- Host-created sessions may have no window at all. Those demos are transcript / blob recordings.
- Do not start a demo recording of a live owner chat unless that is the intended subject. Frames contain whatever is on screen.

## Low-rate mobile client

Yes, as a viewer, not by forwarding CDP.

- A phone browser can draw JPEG frames the same way a desktop live-view canvas does.
- Use small JPEGs (`maxWidth` ~480, quality ~40) and latest-frame-wins.
- Add a heartbeat so a still window still updates.
- Bind the **viewer** on localhost by default. Do not bind `127.0.0.1:9334` or the daemon socket to LAN, and do not tunnel those ports.
- A LAN viewer is a separate decision: it would show the signed-in agent window and could accept input. That is unconstrained UI access.

## Diagnostics and extra runtime objects

Page target:

| Call | Result on 3.35.11 |
|---|---|
| `Performance.enable` / `Performance.getMetrics` | Works. Documents, frames, nodes, listeners, JS heap, layout/script durations, navigation timings |
| `Memory.getDOMCounters` | Works. 3 documents, 5823 nodes, 1539 listeners on the probe |
| `Memory.getSamplingProfile` | Works |
| `Runtime.getHeapUsage` | Works. used/total/embedder/backing sizes |
| `Runtime.getIsolateId` | Works |
| `HeapProfiler.enable` | Works. A full snapshot was not taken |
| `Log.enable`, `Audits.enable`, `Inspector.enable`, `Debugger.enable` | Work |
| `Tracing.getCategories` | Works. 303 categories |
| `Overlay.enable` | Needs `DOM.enable` first |
| `SystemInfo.getInfo` | Page target refuses it; browser target works |
| `Browser.getVersion` | Works on the browser target |
| `Browser.getWindowForTarget` | Not implemented |
| `Page.getLayoutMetrics` | Works |

Browser-target `SystemInfo.getProcessInfo` listed 12 processes: browser, renderer, GPU, NetworkService, NodeService, AudioService, VideoCaptureService. GPU strings included the local NVIDIA adapter.

Renderer globals:

- `vscode`, `monaco`, `require`, `process`, `Buffer`, `electron`, `acquireVsCodeApi`: undefined
- `window.MonacoEnvironment`: object with `getWorker`
- `window.vscodeWindowId`: number
- `window.moltenProcessMemory`: async function returning `{ residentSet, private, shared }`
- `performance.memory`: JS heap sizes
- `chrome`: object with no own enumerable keys from `getOwnPropertyNames`

On VS Code 1.151.1 the same diagnostics drill listed several `NodeService` processes and renderer extras `vscode` (object) and `vscodeWindowId` (number). `MonacoEnvironment` and `moltenProcessMemory` were undefined on that page.

`Runtime.evaluate` can read these. A heap snapshot or process command line can contain private paths and tokens; skills should not dump those.

Skill: [`code-diagnostics`](../skills/code-diagnostics/SKILL.md).
