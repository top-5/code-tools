---
name: grok-build-runtime
description: Use CDP Runtime and Debugger hooks on the Grok Build renderer. Evaluate expressions, install a temporary Runtime.addBinding callback, compile a script, enable Debugger, and register then remove Page.addScriptToEvaluateOnNewDocument. Use when a script needs a page-to-CDP callback or a document-start hook.
---

# Grok Build: Runtime hooks

Prerequisite: CDP is on (`grok-build-cdp` skill; `verify` passes). Node >= 22, no dependencies.

```
scripts/grok-build-runtime.mjs drill [--window id|title] [--port 9334]
scripts/grok-build-runtime.mjs eval "document.title"
```

`drill` enables Runtime and Debugger, adds a binding named `gbRuntimeSkillProbe`, calls it from the page, waits for `Runtime.bindingCalled`, then removes the binding. It also adds and immediately removes a `Page.addScriptToEvaluateOnNewDocument` source. It does not click, type, or reload the window.

## Upstream

- Protocol overview: https://chromedevtools.github.io/devtools-protocol/
- Runtime: https://chromedevtools.github.io/devtools-protocol/tot/Runtime/
- Runtime.addBinding: https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#method-addBinding
- Runtime.compileScript: https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#method-compileScript
- Debugger.enable: https://chromedevtools.github.io/devtools-protocol/tot/Debugger/#method-enable
- Page.addScriptToEvaluateOnNewDocument: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-addScriptToEvaluateOnNewDocument

## Verified on Windows 3.35.11 (2026-12-21)

| Call | Result |
|---|---|
| `Runtime.enable` | ok |
| `Runtime.evaluate` `document.title` | `Grok Build` |
| `Runtime.addBinding` | ok; page call produced `Runtime.bindingCalled` with payload `hook-ok` |
| `Runtime.getProperties` | ok |
| `Runtime.compileScript` | needs `Runtime.enable` first; otherwise `Runtime agent is not enabled` |
| `Debugger.enable` | ok, returns `debuggerId` |
| `Page.addScriptToEvaluateOnNewDocument` | ok, returns identifier; skill removes it |

`Runtime.evaluate` already works for inspect/send without a long-lived hook. Bindings are the path when page script must notify the CDP client.

## Drill

```bash
node <skill>/scripts/grok-build-runtime.mjs drill
```

## Limits

- A binding or new-document script stays in the renderer until removed or the document reloads. The drill removes what it adds.
- `eval` is full renderer JavaScript.
- Chromium extensions are a different surface. See inventory: `Extensions.*` is advertised and not implemented on this build.
