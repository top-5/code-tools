# Code-family CDP surfaces

Verified on Windows 11, Grok Build 3.35.11 at `127.0.0.1:9334` and VS Code 1.151.1 at `127.0.0.1:9333`, 2026-12-21.

VS Code `/json/list` includes workbench pages plus webview iframes and workers. Grok Build listed two page targets. Generic `code-*` skills target workbench pages (`workbench.html` or `cursor-file://renderer/`).

Upstream protocol: https://chromedevtools.github.io/devtools-protocol/

Live catalog: `http://127.0.0.1:9334/json/protocol`

Keep CDP on localhost. See [SECURITY.md](../SECURITY.md).

## What the page target implements

`/json/protocol` listed 57 domains. The Grok Build page `Schema.getDomains` listed 35, including `Runtime`, `Debugger`, `Network`, `Fetch`, `Input`, and `Page`.

Working on that page:

- `Runtime.evaluate`, `Runtime.addBinding`, `Runtime.bindingCalled`, `Runtime.compileScript` after `Runtime.enable`
- `Debugger.enable`
- `Page.captureScreenshot`, `Page.addScriptToEvaluateOnNewDocument`, `Page.startScreencast` / `Page.screencastFrame` / `Page.stopScreencast`
- `Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`, `Input.insertText`
- `Network.enable`, request/response events, `Network.getResponseBody` for renderer HTTP

Advertised and not implemented:

- `Extensions.getExtensions`, `Extensions.loadUnpacked` on the page and browser targets
- Browser-target `Network.enable`

`/json/list` showed two `page` targets only. `chrome.runtime` is undefined in the renderer. VS Code / Grok Build plugins are not Chromium extensions.

## Chromium extensions from a zip

Chrome's CDP method is `Extensions.loadUnpacked`, and it takes an **unpacked directory**, not a zip. A zip would have to be extracted first. On this Grok Build build those methods are missing, so neither zip nor unpacked Chromium extensions can be loaded over CDP.

## Runtime hooks

`Runtime.addBinding` works. A page call to the binding name fires `Runtime.bindingCalled` on the CDP socket. `Page.addScriptToEvaluateOnNewDocument` returns an identifier and can be removed. These hooks stay in the renderer until removed or the document reloads.

Skill: [`code-runtime`](../skills/code-runtime/SKILL.md)

## Network and LLM trajectories

Page Network records renderer HTTP. A probe image load was captured, including response body bytes.

The renderer resource timeline did not contain LLM API hosts. Idle Network listen captured no requests. Model traffic is not on this page target.

For trajectory **text**, use the agent host skill: session jsonl, `AttachSession`, `GetSessionBlobs`, `reply`.

Raw LLM request/response recording would need a process or target this CDP port does not currently list.

Skill: [`code-network`](../skills/code-network/SKILL.md)

## Chromium utility processes

`SystemInfo.getProcessInfo` on the browser target lists process **types**. On Windows 3.35.11 those included:

| Type | Role |
|---|---|
| `browser` | Main Electron process |
| `renderer` | Grok Build window |
| `GPU` | Compositor |
| `network.mojom.NetworkService` | Chromium HTTP / sockets for renderer and some Electron `net` traffic |
| `node.mojom.NodeService` | Electron utility Node hosts (extension hosts and related Node utilities) |
| `audio.mojom.AudioService` | Audio |
| `video_capture.mojom.VideoCaptureService` | Camera / capture devices |

`/json/list` still showed only the two page targets. None of those utility processes is a CDP target. Grok Build NodeService processes had no `--inspect` port.

### NodeService

NodeService is Electron's `utilityProcess` Node host (`node.mojom.NodeService`). The app already runs extension hosts and related Node utilities there. One Grok Build NodeService spawned `cursor-agent-worker` `node.exe` children.

CDP cannot start, attach to, or evaluate inside those NodeService processes. What can run there is whatever the app already hosts. Arbitrary Node is not injectable over this CDP port.

The agent host daemon is a separate `resources/helpers/node.exe` running `daemon.cjs`. It is not a NodeService child of the browser process, and it has no inspect port.

### NetworkService

NetworkService is Chromium's out-of-process HTTP stack. It can hold TLS connections to the same API hosts the daemon uses. That does **not** give CDP access to the process that drives the LLM:

- There is no NetworkService CDP target.
- Page `Network` only sees renderer HTTP. A listen during a generating turn captured 0 requests.
- Browser-target `Network.enable` is not implemented.
- The daemon's own Node `undici` sockets never enter NetworkService.

Seeing a TCP peer on NetworkService is not a request log.

### VideoCaptureService

VideoCaptureService is Chromium's camera / capture-device utility. The page schema has no `VideoCapture` domain. It is not a window recorder.

Window pixels come from `Page.startScreencast` or `Page.captureScreenshot`. A camera feed would need a page `getUserMedia` path and a granted device; this CDP port does not expose that service.

## Where the LLM caller lives

The background LLM caller is the agent host daemon (`daemon.cjs`), not the renderer.

- Default API base: `https://api2.cursor.sh` (`CURSOR_API_BASE_URL` overrides).
- Transport: Node `undici`, plus an agent websocket path `/agent/v1/run`.
- Services include `agent.v1.AgentService` (`Run`), `aiserver.v1.AiService` (`StreamUnifiedChatWithTools`), and `aiserver.v1.InferenceService` (`RunInference`).
- The `cursor-agent-host` extension hosts orchestration in the AgentExec extension host. The daemon owns sessions and inference transport.
- `agent.v1.AgentHostNetworkService` (`OpenAgentHostNetworkRelay` / `CarryAgentHostNetworkCall`) is a remote-window hop. Local windows ignore `cursorAgentHost.remoteInferenceRoute`.

On this machine the daemon held HTTPS connections to addresses that resolve as `api2.cursor.sh` and `api3.cursor.sh`. One NodeService and NetworkService also held some of those API addresses. Page Network still saw none of that traffic.

Trajectory **text** is already available from `grok-build-agent-host` (`reply`, session jsonl, `GetSessionBlobs`). Capturing every raw LLM HTTP request would need a surface this CDP port does not list: the daemon process, a Node inspect port, or a host-side log.

## Screencast

`Page.startScreencast` on the Grok Build page produced JPEG frames. Each frame needs `Page.screencastFrameAck`. This is the same CDP path used by local live-view streamers: start screencast, ack frames, relay `Input.dispatch*`.

Measured rates, record sinks, agent-host demo limits, low-rate mobile viewing, and diagnostics: [SCREENCAST.md](SCREENCAST.md).

Skills: [`code-screencast`](../skills/code-screencast/SKILL.md), [`code-record`](../skills/code-record/SKILL.md), [`code-diagnostics`](../skills/code-diagnostics/SKILL.md). Any streamer must stay on localhost. `Page.startScreenRecording` is not implemented on this build.

Upstream: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-startScreencast

## Remoting plan

Two different remotes exist in nearby tools:

1. Playwright protocol WebSocket (`chromium.connect` to a Playwright server). That endpoint is not Chrome `/json/version` and is not `connectOverCDP`.
2. Chrome CDP (`chromium.connectOverCDP('http://127.0.0.1:9334')`), which attaches to this patched app.

A Grok Build remoting skill would be a **localhost** helper:

- discover `/json/version` and the Grok Build page
- optional `Page.startScreencast` for pixels
- `Input.dispatch*` for mouse and keys
- `grok-build-agent-host` for session send/reply without switching the window

Do not bind 9334 or the daemon socket off localhost, and do not put a tunnel in front of them. Playwright remoting that listens on `0.0.0.0` is a different product and is not a template for exposing this app's CDP port.

Local attach with Playwright `connectOverCDP` is possible once CDP is on. It is still unconstrained window control.
