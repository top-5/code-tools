---
name: grok-build-diagnostics
description: Read Grok Build CDP diagnostics: Performance metrics, DOM counters, JS heap, tracing category count, Chromium process types, GPU strings, and renderer extras. Does not take a heap snapshot or print command lines.
---

# Grok Build: CDP diagnostics

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22, no dependencies.

```
scripts/grok-build-diagnostics.mjs [--port 9334]
scripts/grok-build-diagnostics.mjs drill
```

Read-only. Prints metrics, process **types**, and whether renderer globals exist. It does not dump a heap snapshot, process command lines, or tokens.

## Upstream

- Protocol overview: https://chromedevtools.github.io/devtools-protocol/
- Performance.getMetrics: https://chromedevtools.github.io/devtools-protocol/tot/Performance/#method-getMetrics
- Memory.getDOMCounters: https://chromedevtools.github.io/devtools-protocol/tot/Memory/#method-getDOMCounters
- Runtime.getHeapUsage: https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#method-getHeapUsage
- SystemInfo.getProcessInfo: https://chromedevtools.github.io/devtools-protocol/tot/SystemInfo/#method-getProcessInfo
- SystemInfo.getInfo: https://chromedevtools.github.io/devtools-protocol/tot/SystemInfo/#method-getInfo
- Tracing.getCategories: https://chromedevtools.github.io/devtools-protocol/tot/Tracing/#method-getCategories

## Verified on Windows 3.35.11 (2026-12-21)

Page target: `Performance.getMetrics`, `Memory.getDOMCounters`, `Runtime.getHeapUsage`, `Runtime.getIsolateId`, `HeapProfiler.enable`, `Log` / `Audits` / `Inspector` / `Debugger`, `Tracing.getCategories` (303), `Page.getLayoutMetrics`.

Browser target: `SystemInfo.getInfo`, `SystemInfo.getProcessInfo`. Process types included browser, renderer, GPU, `network.mojom.NetworkService`, `node.mojom.NodeService`, `audio.mojom.AudioService`, `video_capture.mojom.VideoCaptureService`.

`SystemInfo.getInfo` is refused on the page target. `Browser.getWindowForTarget` is not implemented. `Overlay.enable` needs `DOM.enable` first.

Renderer extras: `MonacoEnvironment.getWorker`, `vscodeWindowId`, async `moltenProcessMemory()`, `performance.memory`. `vscode`, `monaco`, `require`, `process`, and `electron` are undefined in the renderer.

Process roles and why they do not expose LLM HTTP: [`docs/CDP-SURFACES.md`](../../docs/CDP-SURFACES.md).

## Drill

```bash
node <skill>/scripts/grok-build-diagnostics.mjs drill
```

## Limits

- A heap snapshot or process command line can contain private paths and tokens. This skill does not collect those.
- Keep CDP on localhost. See `SECURITY.md`.
