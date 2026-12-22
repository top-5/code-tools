---
name: code-runtime
description: Use CDP Runtime and Debugger hooks on a VS Code or Grok Build renderer. Evaluate expressions, install a temporary Runtime.addBinding callback, compile a script, enable Debugger, and register then remove Page.addScriptToEvaluateOnNewDocument.
---

# Code workbench: Runtime hooks

```
scripts/code-runtime.mjs drill [--window id|title] [--port n]
scripts/code-runtime.mjs eval "document.title" [--port n] [--window id|title]
```

## Upstream

- Runtime: https://chromedevtools.github.io/devtools-protocol/tot/Runtime/
- Runtime.addBinding: https://chromedevtools.github.io/devtools-protocol/tot/Runtime/#method-addBinding
- Page.addScriptToEvaluateOnNewDocument: https://chromedevtools.github.io/devtools-protocol/tot/Page/#method-addScriptToEvaluateOnNewDocument

## Drill

```bash
node <skill>/scripts/code-runtime.mjs drill --port 9333 --window "Visual Studio Code"
```
